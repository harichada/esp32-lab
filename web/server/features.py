"""Feature switches: one list of features, the admin's saved choices, and who counts as an admin.

Each feature has a default. For the older features the default is the environment variable that
has always controlled it (``SIM_UI6``, ``SIM_MISSIONS``, ...), so a server with no saved choices
behaves exactly as before. An admin's choice overrides the default until it is reset.

Saved choices live in ``<SIM_PROJECT_DIR>/admin/features.json`` (directory 0700, file 0600), on the
data volume, so they survive a deploy. The file is re-read when it changes; no restart is needed.
When DATABASE_URL is a postgresql URL, the same document is one row in the ``features``
table instead. Each process keeps that row for about five seconds, so a change made on
one app server shows up on the others without a restart.

Admins are the signed-in accounts whose verified email is listed in ``SIM_ADMIN_EMAILS``
(comma separated). With the list empty there are no admins and the admin page is a 404.
"""
from __future__ import annotations

import json
import math
import os
import sqlite3
import tempfile
import threading
import time
from pathlib import Path
from typing import Callable, Mapping, NamedTuple

import db

_ON = {'1', 'true', 'yes', 'on'}
_OFF = {'0', 'false', 'no', 'off'}
LOG_KEEP = 200
ADMIN_DIR = 'admin'
FILE_NAME = 'features.json'
FEATURES_TTL_S = 5.0


def _env_is_1(name: str) -> Callable[[Mapping[str, str]], bool]:
    """Default for the sign-in flags, which auth.py reads as on only for the exact value 1."""
    return lambda env: str(env.get(name, '0')).strip() == '1'


def _env_on(name: str) -> Callable[[Mapping[str, str]], bool]:
    """Default for a flag that is off unless its variable is an explicit on value."""
    return lambda env: str(env.get(name, '0')).strip().lower() in _ON


def _env_not_off(name: str) -> Callable[[Mapping[str, str]], bool]:
    """Default for a flag that is on unless its variable is an explicit off value."""
    return lambda env: str(env.get(name, '') or '').strip().lower() not in _OFF


def _always(value: bool) -> Callable[[Mapping[str, str]], bool]:
    return lambda env: value


class Feature(NamedTuple):
    key: str
    group: str
    label: str
    desc: str
    default: Callable[[Mapping[str, str]], bool]
    env: str = ''        # the environment variable this switch stands in for, if any
    client: bool = False  # sent to the lab page in the "features" meta tag
    hud: bool = False     # the Glass HUD always offers it, so only an admin's explicit "off" is sent to the page


REGISTRY: tuple[Feature, ...] = (
    Feature('ui6', 'Looks', 'Glass HUD', 'The Glass HUD look is what visitors get by default.', _env_on('SIM_UI6'), 'SIM_UI6'),
    Feature('ui4', 'Looks', 'Studio Dark preview', 'Lets visitors switch to the Studio Dark preview look.', _env_on('SIM_UI4'), 'SIM_UI4'),
    Feature('home', 'Looks', 'Home page', 'Visitors land on the Open Source Box home page (Glass HUD and classic) and reach the editor from it.', _always(False), client=True),
    Feature('exbrowser', 'Looks', 'Examples browser',
            'The Examples button and the start screen open the full Examples dialog (previews, search, levels) '
            'in place of the small list and the start-screen cards. Glass HUD and classic.', _always(False), client=True),
    Feature('projbrowser', 'Looks', 'Projects screen',
            'The Projects button opens a full screen of project tiles with circuit pictures, and Delete moves a project '
            'to an archive (kept 30 days) in place of removing it. Every look.', _always(False), client=True),
    Feature('uitoggle', 'Looks', '"Try new UI" link', 'The link that switches between the looks of the site.', _always(True), client=True),
    Feature('missions', 'Learning', 'Missions', 'Guided builds in the Workbench.', _env_on('SIM_MISSIONS'), 'SIM_MISSIONS', hud=True),
    Feature('lessons', 'Learning', 'Lessons (Learn)', 'The Learn mode and lesson notes.', _env_on('SIM_LESSONS'), 'SIM_LESSONS', hud=True),
    Feature('quiz', 'Learning', 'Quiz', 'The find-the-part quiz.', _env_on('SIM_QUIZ'), 'SIM_QUIZ', hud=True),
    Feature('assemble', 'Learning', 'Assemble & solder', 'The solder-the-kit exercise inside the Quiz tab.', _always(False), client=True),
    Feature('compare', 'Learning', 'Compare', 'The side-by-side board comparison.', _env_on('SIM_COMPARE'), 'SIM_COMPARE', hud=True),
    Feature('pico', 'Boards', 'Raspberry Pi Pico', 'The Pico board, its examples and missions.', _env_not_off('SIM_PICO'), 'SIM_PICO'),
    Feature('scope', 'Workbench', 'Scope and Logic', 'The oscilloscope, logic analyzer, probes and telemetry strip.', _always(True), client=True),
    Feature('net', 'Workbench', 'Network and Devices', 'The Network log and the virtual Devices panel.', _always(True), client=True),
    Feature('bom', 'Workbench', 'Parts list', 'The bill of materials tab.', _always(True), client=True),
    Feature('amazon', 'Workbench', 'Buy on Amazon links', 'The shopping links in the Parts list.', _always(True), client=True),
    Feature('view3d', 'Workbench', '3D view', 'The 3D view of the circuit.', _always(True), client=True),
    Feature('schematic', 'Workbench', 'Schematic view', 'The automatic schematic view.', _always(True), client=True),
    Feature('ex_beginner', 'Examples', 'Beginner examples', 'Examples in the Beginner group.', _always(True), client=True),
    Feature('ex_intermediate', 'Examples', 'Intermediate examples', 'Examples in the Intermediate group.', _always(True), client=True),
    Feature('ex_advanced', 'Examples', 'Advanced examples', 'Examples in the Advanced group.', _always(True), client=True),
    Feature('ex_bench', 'Examples', 'No-code bench circuits', 'Battery and bench circuits that run without code.', _always(True), client=True),
    Feature('auth_google', 'Sign-in', 'Google sign-in', 'Continue with Google.', _env_is_1('AUTH_GOOGLE'), 'AUTH_GOOGLE'),
    Feature('auth_github', 'Sign-in', 'GitHub sign-in', 'Continue with GitHub.', _env_is_1('AUTH_GITHUB'), 'AUTH_GITHUB'),
    Feature('auth_email', 'Sign-in', 'Email code sign-in', 'Sign in with a six-digit code sent by email.', _env_is_1('AUTH_EMAIL'), 'AUTH_EMAIL'),
    Feature('help', 'Other', 'Help links', 'The Help button and links to the help pages.', _always(True), client=True),
    Feature('sponsor', 'Other', 'Support and social links',
            'The Support button and the YouTube, X, Reddit, Hackster and contact links in the footer.',
            _env_on('SPONSOR_UI'), 'SPONSOR_UI', client=True),
    Feature('supportcta', 'Other', 'Support call to action',
            'The Support button in the top bar, the Support entry in the menus, and a note shown once after a first run.',
            _env_not_off('SUPPORT_CTA'), 'SUPPORT_CTA', client=True),
    Feature('schedit', 'Other', 'Schematic editing',
            'Move and turn parts in the schematic view and keep the arrangement with the project (Re-tidy puts it back).',
            _env_on('SCHEMATIC_EDIT'), 'SCHEMATIC_EDIT', client=True),
    Feature('statusstrip', 'Other', 'Status strip', 'The status strip under the header.', _env_on('STATUS_STRIP_ENABLED'), 'STATUS_STRIP_ENABLED'),
    Feature('compilehints', 'Other', 'Compile hints', 'Plain-language hints for build errors.', _env_on('COMPILE_HINTS_ENABLED'), 'COMPILE_HINTS_ENABLED'),
    Feature('public_projects', 'Other', 'Public projects', 'The shared server copy of projects for visitors who are not signed in.', _env_on('SIM_PUBLIC_PROJECTS'), 'SIM_PUBLIC_PROJECTS'),
)
BY_KEY: dict[str, Feature] = {f.key: f for f in REGISTRY}
PROVIDER_KEYS: dict[str, str] = {'google': 'auth_google', 'github': 'auth_github', 'email': 'auth_email'}

_lock = threading.Lock()
_write_lock = threading.Lock()   # held across read-change-save, so two admins cannot drop each other's change
_cache: dict = {'path': None, 'stamp': None, 'state': None, 'backend': None, 'loaded_at': 0.0}


def _log(msg: str) -> None:
    print('features ' + msg, flush=True)


def store_path(env: Mapping[str, str] | None = None) -> Path:
    env = os.environ if env is None else env
    base = str(env.get('SIM_PROJECT_DIR', '') or os.environ.get('SIM_PROJECT_DIR', '') or '').strip()
    root = Path(base) if base else Path.home() / '.esp32lab' / 'projects'
    return root / ADMIN_DIR / FILE_NAME


def _clean_state(raw: object) -> dict:
    """Only known keys with true/false values, and well-formed log rows, survive a read."""
    overrides: dict[str, bool] = {}
    log: list[dict] = []
    if isinstance(raw, dict):
        saved = raw.get('overrides')
        if isinstance(saved, dict):
            overrides = {k: v for k, v in saved.items() if k in BY_KEY and isinstance(v, bool)}
        rows = raw.get('log')
        if isinstance(rows, list):
            for row in rows[-LOG_KEEP:]:
                if (isinstance(row, dict) and isinstance(row.get('key'), str) and isinstance(row.get('by'), str)
                        and isinstance(row.get('at'), (int, float)) and not isinstance(row.get('at'), bool) and math.isfinite(row['at']) and (row.get('value') is None or isinstance(row.get('value'), bool))):
                    log.append({'at': int(row['at']), 'by': row['by'][:200], 'key': row['key'][:60], 'value': row.get('value')})
    return {'overrides': overrides, 'log': log}


def _wants_postgres(env: Mapping[str, str] | None) -> bool:
    """The shared table, or the json file.

    A mapping that does not set DATABASE_URL keeps the file, which is what the
    tests pass in. With no mapping, the process follows whatever apply_env configured.
    """
    if env is None:
        return db.configured()
    url = str(env.get('DATABASE_URL', '') or '').strip()
    if not url:
        return False
    if url != db.current_url() or not db.configured():
        db.configure(env)
    return db.configured()


def _load(env: Mapping[str, str] | None = None) -> dict:
    """The saved state, re-read only when the file's time or size changes. A broken file counts as empty."""
    if _wants_postgres(env):
        return _load_db()
    path = store_path(env)
    try:
        st = path.stat()
        stamp = (st.st_mtime_ns, st.st_size, st.st_ino)
    except OSError:
        stamp = None
    with _lock:
        if _cache['path'] == str(path) and _cache['stamp'] == stamp and _cache['state'] is not None:
            return _cache['state']
        state = {'overrides': {}, 'log': []}
        if stamp is not None:
            try:
                text = path.read_text(encoding='utf-8')
            except OSError as err:
                # A passing read failure must not be remembered as "no choices saved".
                _log('could not read %s (%s); keeping the last known choices' % (path.name, type(err).__name__))
                return _cache['state'] if _cache['path'] == str(path) and _cache['state'] is not None else state
            try:
                state = _clean_state(json.loads(text))
            except Exception as err:  # any malformed file counts as empty; it must never take the site down
                _log('could not read %s (%s); using defaults' % (path.name, type(err).__name__))
        _cache.update(path=str(path), stamp=stamp, state=state, backend='file')
        return state


def _load_db() -> dict:
    """The features row, reused for FEATURES_TTL_S so a toggle reaches every node quickly."""
    now = time.monotonic()
    with _lock:
        if (_cache.get('backend') == 'postgres' and _cache.get('path') == 'postgres'
                and _cache.get('state') is not None
                and now - float(_cache.get('loaded_at') or 0) < FEATURES_TTL_S):
            return _cache['state']
    try:
        state = _read_features()
    except sqlite3.Error as err:
        _log('could not read features (%s); keeping the last known choices' % type(err).__name__)
        with _lock:
            if _cache.get('backend') == 'postgres' and _cache.get('state') is not None:
                return _cache['state']
        return {'overrides': {}, 'log': []}
    with _lock:
        _cache.update(backend='postgres', path='postgres', stamp=None, state=state, loaded_at=time.monotonic())
        return state


def _read_features() -> dict:
    db.ensure_schema()
    conn = db.checkout()
    try:
        row = conn.execute('SELECT document FROM features WHERE id = 1').fetchone()
    finally:
        conn.close()
    if row is None or not row['document']:
        return {'overrides': {}, 'log': []}
    try:
        return _clean_state(json.loads(row['document']))
    except Exception as err:
        _log('could not read features (%s); using defaults' % type(err).__name__)
        return {'overrides': {}, 'log': []}


def _save(state: dict, env: Mapping[str, str] | None = None) -> None:
    path = store_path(env)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(path.parent, 0o700)
    fd, tmp = tempfile.mkstemp(prefix='.features-', dir=str(path.parent))
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as fh:
            json.dump(state, fh, separators=(',', ':'), sort_keys=True)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    with _lock:
        _cache.update(path=None, stamp=None, state=None, backend=None, loaded_at=0.0)


def defaults(env: Mapping[str, str] | None = None) -> dict[str, bool]:
    env = os.environ if env is None else env
    return {f.key: bool(f.default(env)) for f in REGISTRY}


def effective(env: Mapping[str, str] | None = None) -> dict[str, bool]:
    """Every feature's current value: the admin's choice where there is one, else the default."""
    values = defaults(env)
    overrides = _load(env)['overrides']
    return {key: overrides.get(key, value) for key, value in values.items()}


def is_on(key: str, env: Mapping[str, str] | None = None) -> bool:
    return bool(effective(env).get(key, False))


def overlay_env(env: Mapping[str, str] | None = None) -> dict[str, str]:
    """A copy of the environment with each overridden flag variable set to the admin's choice.

    The older code reads its flags from environment variables; handing it this copy makes
    it follow the switches without each reader learning about the store.
    """
    base = dict(os.environ if env is None else env)
    for key, value in _load(env)['overrides'].items():
        name = BY_KEY[key].env
        if name:
            base[name] = '1' if value else '0'
    return base


def client_meta(env: Mapping[str, str] | None = None) -> bytes:
    """Content of the lab page's "features" meta tag: key=1 or key=0 for every client-side feature."""
    values = effective(env)
    overrides = _load(env)['overrides']
    pairs = ['%s=%d' % (f.key, 1 if values[f.key] else 0) for f in REGISTRY if f.client]
    pairs += ['%s=%d' % (f.key, 1 if overrides.get(f.key, True) else 0) for f in REGISTRY if f.hud]
    return ','.join(pairs).encode('ascii')


def client_meta_if_changed(env: Mapping[str, str] | None = None) -> bytes:
    """The meta content, or b'' while every client-side feature is at the default the page assumes without a tag.

    The page knows only the defaults of a server with no environment set, so a client-side switch whose
    default comes from a variable (SPONSOR_UI) is compared with that, not with this server's default.
    """
    values, base = effective(env), defaults({})
    overrides = _load(env)['overrides']
    if all(values[f.key] == base[f.key] for f in REGISTRY if f.client) and all(overrides.get(f.key, True) for f in REGISTRY if f.hud):
        return b''
    return client_meta(env)


def provider_allowed(name: str, env: Mapping[str, str] | None = None) -> bool:
    """False only when an admin has switched this sign-in method off. Env-level settings are judged elsewhere."""
    key = PROVIDER_KEYS.get(name)
    if not key:
        return True
    return _load(env)['overrides'].get(key, True)


def admin_emails(env: Mapping[str, str] | None = None) -> frozenset[str]:
    env = os.environ if env is None else env
    raw = str(env.get('SIM_ADMIN_EMAILS', '') or '')
    return frozenset(part.strip().lower() for part in raw.split(',') if '@' in part and len(part.strip()) <= 254)


def is_admin(email: object, env: Mapping[str, str] | None = None) -> bool:
    if not isinstance(email, str) or not email.strip():
        return False
    return email.strip().lower() in admin_emails(env)


def describe(env: Mapping[str, str] | None = None) -> dict:
    """Everything the admin page shows: each feature with its value, and the recent changes."""
    state = _load(env)
    base = defaults(env)
    rows = [{
        'key': f.key, 'group': f.group, 'label': f.label, 'desc': f.desc,
        'value': state['overrides'].get(f.key, base[f.key]), 'default': base[f.key],
        'overridden': f.key in state['overrides'],
    } for f in REGISTRY]
    return {'features': rows, 'log': list(reversed(state['log']))[:30]}


def set_feature(key: object, value: object, by: str, env: Mapping[str, str] | None = None,
                providers_ready: Callable[[str], bool] | None = None) -> tuple[bool, str]:
    """Save one choice. ``value`` is True, False, or None to go back to the default.

    ``providers_ready(name)`` says whether a sign-in method is fully configured on this server.
    A change that would leave no working sign-in method is refused: the admin page needs one.
    """
    if not isinstance(key, str) or key not in BY_KEY:
        return False, 'That feature does not exist.'
    if value is not None and not isinstance(value, bool):
        return False, 'A feature is on, off, or back to its default.'
    with _write_lock:
        return _apply(key, value, by, env, providers_ready)


def _apply(key: str, value: bool | None, by: str, env: Mapping[str, str] | None,
           providers_ready: Callable[[str], bool] | None) -> tuple[bool, str]:
    if _wants_postgres(env):
        return _apply_db(key, value, by, env, providers_ready)
    state = _load(env)
    overrides = dict(state['overrides'])
    if value is None:
        overrides.pop(key, None)
    else:
        overrides[key] = value
    if key in PROVIDER_KEYS.values() and providers_ready is not None:
        base = defaults(env)
        working = [name for name, k in PROVIDER_KEYS.items() if overrides.get(k, base[k]) and providers_ready(name)]
        if not working:
            return False, 'That would leave no working sign-in method, and this page needs one. Turn another one on first.'
    entry = {'at': int(time.time()), 'by': str(by or '')[:200], 'key': key, 'value': value}
    _save({'overrides': overrides, 'log': (state['log'] + [entry])[-LOG_KEEP:]}, env)
    _log('%s set %s to %s' % (entry['by'] or 'unknown', key, 'default' if value is None else ('on' if value else 'off')))
    return True, ''


def _apply_db(key: str, value: bool | None, by: str, env: Mapping[str, str] | None,
              providers_ready: Callable[[str], bool] | None) -> tuple[bool, str]:
    """Read-change-write of the one features row, locked so two nodes keep both edits."""
    db.ensure_schema()
    conn = db.checkout()
    document = None
    try:
        conn.execute('BEGIN IMMEDIATE')
        try:
            row = conn.execute('SELECT document FROM features WHERE id = 1 FOR UPDATE').fetchone()
            if row is None or not row['document']:
                state = {'overrides': {}, 'log': []}
            else:
                try:
                    state = _clean_state(json.loads(row['document']))
                except Exception:
                    state = {'overrides': {}, 'log': []}
            overrides = dict(state['overrides'])
            if value is None:
                overrides.pop(key, None)
            else:
                overrides[key] = value
            if key in PROVIDER_KEYS.values() and providers_ready is not None:
                base = defaults(env)
                working = [name for name, flag in PROVIDER_KEYS.items() if overrides.get(flag, base[flag]) and providers_ready(name)]
                if not working:
                    conn.execute('ROLLBACK')
                    return False, 'That would leave no working sign-in method, and this page needs one. Turn another one on first.'
            entry = {'at': int(time.time()), 'by': str(by or '')[:200], 'key': key, 'value': value}
            document = {'overrides': overrides, 'log': (state['log'] + [entry])[-LOG_KEEP:]}
            encoded = json.dumps(document, separators=(',', ':'), sort_keys=True)
            conn.execute(
                'INSERT INTO features (id, document, updated_at) VALUES (1, ?, ?) '
                'ON CONFLICT (id) DO UPDATE SET document = excluded.document, updated_at = excluded.updated_at',
                (encoded, int(time.time())),
            )
            conn.execute('COMMIT')
        except Exception:
            if conn.in_transaction:
                try:
                    conn.execute('ROLLBACK')
                except sqlite3.Error:
                    pass
            raise
    finally:
        conn.close()
    with _lock:
        _cache.update(backend='postgres', path='postgres', stamp=None, state=document, loaded_at=time.monotonic())
    _log('%s set %s to %s' % (str(by or '')[:200] or 'unknown', key, 'default' if value is None else ('on' if value else 'off')))
    return True, ''
