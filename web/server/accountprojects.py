"""Account projects beyond save and open: an archive in place of delete, restore, delete for
good, copy, and a zip of several projects.

Every function takes an open database and the signed-in user's id, and touches that user's
rows only. Who the user is, the request-forgery check and rate limits are server/auth.py's
job; nothing here reads a request.

"Delete" archives: the row stays, with the time it was archived. It is kept ARCHIVE_DAYS and
the archive holds at most ARCHIVE_MAX per user. Only a project archived earlier can be pushed
out by that limit, never one archived by the same call, and never without `confirm`.
"""
import hashlib
import io
import json
import re
import secrets
import time
import sqlite3
import zipfile
from contextlib import contextmanager
from typing import Any, Iterator, Optional

ARCHIVE_DAYS = 30
ARCHIVE_MAX = 50
ACTION_BATCH = 100      # ids one request may name
BODIES_PAGE = 24        # projects with bodies in one list answer
NAME_MAX = 80
DAY_S = 86400

_ID_RE = re.compile(r'[A-Za-z0-9_-]{1,40}')
_COPY_TAIL = re.compile(r'\(copy(?: \d+)?\)$')
_UNSAFE = re.compile(r'[^A-Za-z0-9_.-]+')
_COPY_DROPS = ('example', 'readOnly', 'draftId', 'schLayout')   # as ProjectStore.duplicateMany on the page
_RESERVED = re.compile(r'^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$', re.IGNORECASE)


def migrate(conn: sqlite3.Connection) -> None:
    """Add the archive column to a database made before the archive existed."""
    cols = [row[1] for row in conn.execute('PRAGMA table_info(owned_projects)')]
    if 'archived' in cols:
        return
    try:
        conn.execute('ALTER TABLE owned_projects ADD COLUMN archived INTEGER')
    except sqlite3.OperationalError as err:
        # Another server process starting at the same moment added it first.
        if 'duplicate column' not in str(err).lower():
            raise


@contextmanager
def _all_or_nothing(conn: sqlite3.Connection) -> Iterator[None]:
    """Run the block as one change. Whatever fails, the block or the save itself, the
    connection is left outside a transaction: it is shared by every request."""
    conn.execute('BEGIN IMMEDIATE')
    try:
        yield
        conn.execute('COMMIT')
    except BaseException:
        try:
            if conn.in_transaction:
                conn.execute('ROLLBACK')
        except sqlite3.Error:
            pass    # the first error is the one worth reporting
        raise


def _at(now: Optional[float]) -> int:
    return int(time.time() if now is None else now)


def is_expired(archived: Optional[int], now: Optional[float] = None) -> bool:
    """True for a project archived ARCHIVE_DAYS ago or longer: gone for the visitor, even if
    its row has not been removed yet."""
    return archived is not None and archived <= _at(now) - ARCHIVE_DAYS * DAY_S


def clean_ids(value: Any) -> Optional[list[str]]:
    """The project ids a request names: well-formed, each once, in order. None when the list
    itself is not acceptable (not a list, or longer than ACTION_BATCH)."""
    if not isinstance(value, list) or len(value) > ACTION_BATCH:
        return None
    seen, out = set(), []
    for item in value:
        if isinstance(item, str) and _ID_RE.fullmatch(item) and item not in seen:
            seen.add(item)
            out.append(item)
    return out


def _ids(value: Any) -> list[str]:
    """As clean_ids, for callers inside the server: an over-long list is cut, not refused."""
    return clean_ids(list(value)[:ACTION_BATCH] if isinstance(value, (list, tuple)) else []) or []


def _rows(conn: sqlite3.Connection, user_id: int, ids: list[str], archived: Optional[bool],
          now: Optional[float] = None) -> list[sqlite3.Row]:
    """This user's rows among `ids`, in the order asked for: live ones (archived False),
    archived ones (True) or both (None). An expired archived row is never returned."""
    if not ids:
        return []
    marks = ','.join('?' * len(ids))
    cutoff = _at(now) - ARCHIVE_DAYS * DAY_S
    state = {False: 'archived IS NULL', True: 'archived > ?', None: '(archived IS NULL OR archived > ?)'}[archived]
    args = [user_id] + ([] if archived is False else [cutoff]) + ids
    found = conn.execute(
        'SELECT project_id, name, body FROM owned_projects WHERE user_id = ? AND %s AND project_id IN (%s)' % (state, marks),
        args,
    ).fetchall()
    by_id = {row['project_id']: row for row in found}
    return [by_id[i] for i in ids if i in by_id]


def _forget(conn: sqlite3.Connection, user_id: int, ids: list[str]) -> list[str]:
    """Remove archived rows for good; a row that is live by now is left alone. Returns the ids removed."""
    gone = []
    for pid in ids:
        done = conn.execute(
            'DELETE FROM owned_projects WHERE user_id = ? AND project_id = ? AND archived IS NOT NULL', (user_id, pid))
        if done.rowcount:
            # Saving the same project again later must store it again, not report "already saved".
            conn.execute('DELETE FROM imports WHERE user_id = ? AND project_id = ?', (user_id, pid))
            gone.append(pid)
    return gone


def purge_expired(conn: sqlite3.Connection, user_id: int, now: Optional[float] = None) -> list[str]:
    """Remove what this user archived ARCHIVE_DAYS ago or longer. Returns the ids removed."""
    old = [row['project_id'] for row in conn.execute(
        'SELECT project_id FROM owned_projects WHERE user_id = ? AND archived IS NOT NULL AND archived <= ?',
        (user_id, _at(now) - ARCHIVE_DAYS * DAY_S),
    )]
    if not old:
        return []
    with _all_or_nothing(conn):
        return _forget(conn, user_id, old)


def purge_expired_all(conn: sqlite3.Connection, now: Optional[float] = None) -> int:
    """The retention sweep: remove every account's projects archived ARCHIVE_DAYS ago or longer,
    so "kept 30 days" also holds for an account nobody opens again. Returns how many went."""
    old = conn.execute(
        'SELECT user_id, project_id FROM owned_projects WHERE archived IS NOT NULL AND archived <= ?',
        (_at(now) - ARCHIVE_DAYS * DAY_S,),
    ).fetchall()
    if not old:
        return 0
    with _all_or_nothing(conn):
        return sum(len(_forget(conn, row['user_id'], [row['project_id']])) for row in old)


def totals(conn: sqlite3.Connection, user_id: int, now: Optional[float] = None) -> dict[str, int]:
    """How many projects this user has live and in the archive (expired ones not counted)."""
    # SQLite stores these comparisons as 0 or 1. On PostgreSQL, db.adapt_sql casts them.
    row = conn.execute(
        'SELECT COALESCE(SUM(archived IS NULL), 0) AS live, COALESCE(SUM(archived > ?), 0) AS kept '
        'FROM owned_projects WHERE user_id = ?',
        (_at(now) - ARCHIVE_DAYS * DAY_S, user_id),
    ).fetchone()
    return {'live_total': row['live'], 'archived_total': row['kept']}


def _count(value: Any, default: int, low: int, high: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        return default
    return default if value < low else min(value, high)


def _body(row: sqlite3.Row) -> Optional[dict[str, Any]]:
    """The stored project as the page expects it, or None when the stored text is damaged."""
    try:
        proj = json.loads(row['body'])
    except (TypeError, ValueError):
        return None
    if not isinstance(proj, dict) or not isinstance(proj.get('parts'), list):
        return None
    proj['id'] = row['project_id']
    proj['name'] = row['name']
    return proj


def listing(conn: sqlite3.Connection, user_id: int, archived: bool = False, bodies: bool = False,
            offset: Any = 0, limit: Any = None, now: Optional[float] = None) -> dict[str, Any]:
    """This user's live projects (newest change first) or archived ones (newest archived first).

    With `bodies`, each row carries its project for a picture and the answer is one page of at
    most BODIES_PAGE. `total` is the size of the list asked for; `live_total` and
    `archived_total` are always both there. Expired archive rows are removed on the way, and
    are left out of the answer even when that removal cannot run just now.
    """
    at = _at(now)
    try:
        purge_expired(conn, user_id, at)
    except sqlite3.Error:
        pass    # a busy database must not turn the list into an error; the next list tries again
    cutoff = at - ARCHIVE_DAYS * DAY_S
    state = 'archived > ?' if archived else 'archived IS NULL'
    order = 'archived DESC, updated DESC, project_id DESC' if archived else 'updated DESC, rowid DESC'
    sql = 'SELECT project_id, name, updated, archived%s FROM owned_projects WHERE user_id = ? AND %s ORDER BY %s' % (
        ', body' if bodies else '', state, order)
    args: list[Any] = [user_id] + ([cutoff] if archived else [])
    if bodies:
        sql += ' LIMIT ? OFFSET ?'
        args += [_count(limit, BODIES_PAGE, 1, BODIES_PAGE), _count(offset, 0, 0, 10 ** 6)]
    out = []
    for row in conn.execute(sql, args):
        item = {'id': row['project_id'], 'name': row['name'], 'updated': row['updated']}
        if archived:
            left = -(-(row['archived'] + ARCHIVE_DAYS * DAY_S - at) // DAY_S)
            item['archived'] = row['archived']
            item['days_left'] = max(0, min(ARCHIVE_DAYS, left))
        if bodies:
            item['proj'] = _body(row)
        out.append(item)
    counts = totals(conn, user_id, at)
    return {'projects': out, 'total': counts['archived_total' if archived else 'live_total'], **counts}


def archive(conn: sqlite3.Connection, user_id: int, ids: Any, now: Optional[float] = None, confirm: bool = False) -> dict[str, Any]:
    """Move live projects to the archive.

    When that would push older archived projects out for good and `confirm` is not set,
    nothing changes and `would_drop` names them (oldest first). More than ARCHIVE_MAX at
    once: the first ARCHIVE_MAX are archived and the rest stay live (`skipped`).
    """
    at = _at(now)
    empty: dict[str, Any] = {'archived': [], 'dropped': [], 'skipped': [], 'would_drop': []}
    with _all_or_nothing(conn):
        picked = [row['project_id'] for row in _rows(conn, user_id, _ids(ids), archived=False)]
        taking, skipped = picked[:ARCHIVE_MAX], picked[ARCHIVE_MAX:]
        if not taking:
            return empty
        # Read before the update, so nothing this call archives can be among the ones pushed out.
        earlier = conn.execute(
            'SELECT project_id, name FROM owned_projects WHERE user_id = ? AND archived IS NOT NULL '
            'ORDER BY archived DESC, updated DESC, project_id DESC',
            (user_id,),
        ).fetchall()
        losing = list(reversed(earlier[max(0, ARCHIVE_MAX - len(taking)):]))
        if losing and not confirm:
            return dict(empty, would_drop=[{'id': row['project_id'], 'name': row['name']} for row in losing])
        for pid in taking:
            conn.execute('UPDATE owned_projects SET archived = ? WHERE user_id = ? AND project_id = ? AND archived IS NULL', (at, user_id, pid))
        dropped = _forget(conn, user_id, [row['project_id'] for row in losing])
    return {'archived': taking, 'dropped': dropped, 'skipped': skipped, 'would_drop': []}


def restore(conn: sqlite3.Connection, user_id: int, ids: Any, now: Optional[float] = None) -> list[str]:
    """Bring archived projects back. Returns the ids restored."""
    with _all_or_nothing(conn):
        back = [row['project_id'] for row in _rows(conn, user_id, _ids(ids), archived=True, now=now)]
        for pid in back:
            conn.execute('UPDATE owned_projects SET archived = NULL WHERE user_id = ? AND project_id = ?', (user_id, pid))
    return back


def purge(conn: sqlite3.Connection, user_id: int, ids: Any) -> list[str]:
    """Delete archived projects for good. A live project is never removed here."""
    with _all_or_nothing(conn):
        return _forget(conn, user_id, _ids(ids))


def _copy_name(name: str, taken: set[str]) -> str:
    stem = _COPY_TAIL.sub('', str(name or '')[:4 * NAME_MAX].rstrip())[:NAME_MAX - 12].strip() or 'Project'
    candidate, n = stem + ' (copy)', 2
    while candidate in taken:
        candidate = '%s (copy %d)' % (stem, n)
        n += 1
    return candidate


def copy(conn: sqlite3.Connection, user_id: int, ids: Any, now: Optional[float] = None,
         *, project_max: int, project_cap: int) -> dict[str, Any]:
    """Copy live projects inside the account; each copy comes back whole, ready to show.

    A copy the account has no room for (archived projects count towards `project_max`), or
    whose stored text is damaged or larger than `project_cap` once renamed, is counted in
    `rejected`.
    """
    at = _at(now)
    copied: list[dict[str, Any]] = []
    rejected = 0
    with _all_or_nothing(conn):
        rows = _rows(conn, user_id, _ids(ids), archived=False)
        taken = {row['name'] for row in conn.execute('SELECT name FROM owned_projects WHERE user_id = ?', (user_id,))}
        count = conn.execute('SELECT COUNT(*) AS n FROM owned_projects WHERE user_id = ?', (user_id,)).fetchone()['n']
        for row in rows:
            proj = _body(row)
            if proj is None or count >= project_max:
                rejected += 1
                continue
            name = _copy_name(row['name'], taken)
            new_id = 'p' + secrets.token_hex(8)
            while conn.execute('SELECT 1 FROM owned_projects WHERE user_id = ? AND project_id = ?', (user_id, new_id)).fetchone():
                new_id = 'p' + secrets.token_hex(8)
            origin = proj.get('example') or proj.get('copiedFrom') or row['project_id']
            for key in _COPY_DROPS:
                proj.pop(key, None)
            proj['id'], proj['name'], proj['copiedFrom'] = new_id, name, origin
            encoded = json.dumps(proj, separators=(',', ':'), sort_keys=True)
            if len(encoded.encode('utf-8')) > project_cap:
                rejected += 1
                continue
            conn.execute(
                'INSERT INTO owned_projects (user_id, project_id, name, body, body_hash, updated, archived) VALUES (?,?,?,?,?,?,NULL)',
                (user_id, new_id, name, encoded, hashlib.sha256(encoded.encode('utf-8')).hexdigest(), at),
            )
            taken.add(name)
            count += 1
            copied.append({'id': new_id, 'name': name, 'updated': at, 'proj': proj})
    return {'copied': copied, 'rejected': rejected}


def file_names(names: list[Any]) -> list[str]:
    """One file name per project for a download: letters, digits, dot, dash and underscore only,
    never starting with a dot or a dash, never a Windows device name, and no two alike even
    where case is ignored. The same rules as the page's ProjectsModel.fileNames (the two can
    differ only for very long names made of emoji, which the page measures differently)."""
    used, out = set(), []
    for raw in names:
        text = raw if isinstance(raw, str) else ''
        cut = _UNSAFE.sub('_', text[:4 * NAME_MAX]).lstrip('._-')[:NAME_MAX] or 'project'
        base = cut + '_' if _RESERVED.match(cut) else cut
        name, n = base, 2
        while name.lower() in used:
            name = '%s-%d' % (base, n)
            n += 1
        used.add(name.lower())
        out.append(name + '.json')
    return out


def zip_items(conn: sqlite3.Connection, user_id: int, ids: Any, now: Optional[float] = None) -> list[tuple[str, dict[str, Any]]]:
    """(name, project) for this user's projects among `ids`, live or archived, in the order
    asked for. A project whose stored text is damaged is left out."""
    rows = _rows(conn, user_id, _ids(ids), archived=None, now=now)
    return [(row['name'], proj) for row, proj in ((row, _body(row)) for row in rows) if proj is not None]


def build_zip(items: list[tuple[str, dict[str, Any]]], now: Optional[float] = None) -> Optional[bytes]:
    """A zip with one .json per project, or None when there is nothing to put in it.
    Needs no database, so the caller can run it after letting go of the connection."""
    if not items:
        return None
    stamp = time.localtime(max(0.0, time.time() if now is None else now))[:6]
    when = (max(1980, stamp[0]),) + tuple(stamp[1:])
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive_file:
        for name, (_given, proj) in zip(file_names([given for given, _proj in items]), items):
            info = zipfile.ZipInfo(name, date_time=when)
            info.compress_type = zipfile.ZIP_DEFLATED
            archive_file.writestr(info, json.dumps(proj, indent=1))
    return out.getvalue()


def zip_bytes(conn: sqlite3.Connection, user_id: int, ids: Any, now: Optional[float] = None) -> Optional[bytes]:
    """zip_items and build_zip in one step."""
    return build_zip(zip_items(conn, user_id, ids, now=now), now=now)
