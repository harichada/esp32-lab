"""Copy an existing SQLite install into DATABASE_URL.

Reads <projects>/accounts/auth.sqlite (or AUTH_DB), <projects>/admin/features.json,
and the anonymous project files <projects>/*.json. Writes them into the PostgreSQL
tables the app uses when DATABASE_URL is set. Running it again updates the same
rows (ON CONFLICT) instead of inserting duplicates.

    python3 migrate_to_postgres.py --dry-run
    python3 migrate_to_postgres.py

--dry-run prints the counts and copies no rows. It does open the database
to read those counts. A real run creates any missing tables, then prints the
source counts, the destination counts before, how many rows were upserted,
and the destination counts after. The URL is never printed.

From another directory, set PYTHONPATH to this directory, or run the file by
its path: the directory that contains db.py is added to the import path.
"""
from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
import urllib.parse
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import auth  # noqa: E402
import db  # noqa: E402
import features  # noqa: E402
import sharedprojects  # noqa: E402

TABLES = (
    'users', 'sessions', 'owned_projects', 'imports',
    'email_codes', 'email_limits', 'features', 'shared_projects',
)
_SEQUENCE = (('users', 'id'), ('owned_projects', 'rowid'))


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='Copy auth.sqlite, features.json, and shared project files into DATABASE_URL.')
    parser.add_argument('--dry-run', action='store_true', help='Print counts and copy nothing')
    parser.add_argument('--database-url', default=None, help='Defaults to DATABASE_URL')
    parser.add_argument('--projects-dir', default=None, help='Defaults to SIM_PROJECT_DIR')
    parser.add_argument('--auth-db', default=None, help='Defaults to AUTH_DB, then <projects>/accounts/auth.sqlite')
    args = parser.parse_args(argv)
    env = dict(os.environ)
    if args.database_url is not None:
        env['DATABASE_URL'] = args.database_url
    if args.projects_dir is not None:
        env['SIM_PROJECT_DIR'] = args.projects_dir
    if args.auth_db is not None:
        env['AUTH_DB'] = args.auth_db
    url = str(env.get('DATABASE_URL', '') or '').strip()
    if not url:
        print('DATABASE_URL is not set', flush=True)
        return 2
    if not (url.startswith('postgresql://') or url.startswith('postgres://')):
        print('DATABASE_URL must be a postgresql URL', flush=True)
        return 2
    try:
        source = _load_source(env)
        db.configure(env)
        if not args.dry_run:
            db.ensure_schema()
        conn = db.checkout()
        try:
            before, missing = _dest_counts(conn)
            _print_counts('source', source['counts'])
            _print_counts('dest', before)
            if missing:
                print('dest_schema absent', flush=True)
            skipped = source['skipped']
            print('skipped shared_projects invalid=%d over_cap=%d' % (skipped['invalid'], skipped['over_cap']), flush=True)
            if args.dry_run:
                _print_counts('would', source['counts'])
                _print_counts('after', before)
                print('dry-run: no rows written', flush=True)
                return 0
            conn.execute('BEGIN IMMEDIATE')
            try:
                _write(conn, source)
                for table, column in _SEQUENCE:
                    _bump_sequence(conn, table, column)
                conn.execute('COMMIT')
            except Exception:
                if conn.in_transaction:
                    try:
                        conn.execute('ROLLBACK')
                    except sqlite3.Error:
                        pass
                raise
            after, _missing = _dest_counts(conn)
        finally:
            conn.close()
    except sqlite3.Error as exc:
        print('migration failed: %s' % exc, flush=True)
        return 1
    except OSError as exc:
        print('migration failed: %s' % type(exc).__name__, flush=True)
        return 1
    _print_counts('wrote', source['counts'])
    _print_counts('after', after)
    return 0


def _print_counts(label: str, counts: dict) -> None:
    print(label + ' ' + ' '.join('%s=%s' % (name, int(counts.get(name, 0))) for name in TABLES), flush=True)


def _load_source(env: dict) -> dict:
    projects = auth.projects_dir(env)
    auth_path = Path(auth.account_db_path(env))
    counts = {name: 0 for name in TABLES}
    rows = {name: [] for name in TABLES if name not in ('features', 'shared_projects')}
    if auth_path.is_file():
        uri = 'file:%s?mode=ro' % urllib.parse.quote(auth_path.resolve().as_posix(), safe='/')
        try:
            conn = sqlite3.connect(uri, uri=True)
        except sqlite3.Error:
            conn = sqlite3.connect(str(auth_path))
        try:
            conn.row_factory = sqlite3.Row
            present = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
            rows['users'] = _select(conn, present, 'users', 'id, provider, provider_user_id, email, display_name, created')
            rows['sessions'] = _select(conn, present, 'sessions', 'id, user_id, csrf, expires, pending, created')
            if 'owned_projects' in present:
                cols = [info[1] for info in conn.execute('PRAGMA table_info(owned_projects)')]
                archived = 'archived' if 'archived' in cols else 'NULL AS archived'
                rows['owned_projects'] = list(conn.execute(
                    'SELECT rowid AS rid, user_id, project_id, name, body, body_hash, updated, %s FROM owned_projects' % archived
                ))
            rows['imports'] = _select(conn, present, 'imports', 'user_id, local_id, body_hash, project_id')
            rows['email_codes'] = _select(conn, present, 'email_codes', 'token_hash, session_id, email, code_hash, next, expires, attempts')
            rows['email_limits'] = _select(conn, present, 'email_limits', 'key, started, last_sent, count')
        finally:
            conn.close()
    for name, found in rows.items():
        counts[name] = len(found)
    document = _features_document(env)
    counts['features'] = 1 if document is not None else 0
    shared, invalid, over = _shared_rows(projects)
    counts['shared_projects'] = len(shared)
    return {
        'counts': counts,
        'rows': rows,
        'features': document,
        'shared': shared,
        'skipped': {'invalid': invalid, 'over_cap': over},
    }


def _select(conn, present: set, table: str, columns: str) -> list:
    if table not in present:
        return []
    return list(conn.execute('SELECT %s FROM %s' % (columns, table)))


def _features_document(env: dict):
    path = features.store_path(env)
    if not path.is_file():
        return None
    try:
        raw = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, UnicodeError, ValueError):
        print('skipped features.json unreadable', flush=True)
        return None
    state = features._clean_state(raw)
    return json.dumps(state, separators=(',', ':'), sort_keys=True), int(path.stat().st_mtime)


def _shared_rows(root: Path):
    valid = []
    invalid = 0
    if not root.is_dir():
        return [], 0, 0
    for path in root.glob('*.json'):
        if not path.is_file() or not sharedprojects.ID_RE.fullmatch(path.stem):
            invalid += 1
            continue
        try:
            raw = path.read_text(encoding='utf-8')
            if len(raw.encode('utf-8')) > sharedprojects.MAX_BODY:
                invalid += 1
                continue
            obj = json.loads(raw)
        except (OSError, UnicodeError, ValueError):
            invalid += 1
            continue
        if not sharedprojects.valid_project(obj):
            invalid += 1
            continue
        name = obj.get('name', path.stem)
        if not isinstance(name, str):
            name = path.stem
        valid.append((path.stat().st_mtime, path.stem, name, raw))
    valid.sort(key=lambda item: (-item[0], item[1]))
    kept = valid[:sharedprojects.MAX_PROJECTS]
    return kept, invalid, len(valid) - len(kept)


def _dest_counts(conn):
    counts = {}
    missing = False
    for table in TABLES:
        try:
            row = conn.execute('SELECT COUNT(*) AS n FROM ' + table).fetchone()
            counts[table] = int(row['n'])
        except sqlite3.Error:
            counts[table] = 0
            missing = True
    return counts, missing


def _write(conn, source: dict) -> None:
    for row in source['rows']['users']:
        conn.execute(
            'INSERT INTO users (id, provider, provider_user_id, email, display_name, created) '
            'VALUES (?,?,?,?,?,?) ON CONFLICT (id) DO UPDATE SET '
            'provider = excluded.provider, provider_user_id = excluded.provider_user_id, '
            'email = excluded.email, display_name = excluded.display_name, created = excluded.created',
            (row['id'], row['provider'], row['provider_user_id'], row['email'], row['display_name'], row['created']),
        )
    for row in source['rows']['sessions']:
        conn.execute(
            'INSERT INTO sessions (id, user_id, csrf, expires, pending, created) '
            'VALUES (?,?,?,?,?,?) ON CONFLICT (id) DO UPDATE SET '
            'user_id = excluded.user_id, csrf = excluded.csrf, expires = excluded.expires, '
            'pending = excluded.pending, created = excluded.created',
            (row['id'], row['user_id'], row['csrf'], row['expires'], row['pending'], row['created']),
        )
    for row in source['rows']['owned_projects']:
        conn.execute(
            'INSERT INTO owned_projects (rowid, user_id, project_id, name, body, body_hash, updated, archived) '
            'VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (user_id, project_id) DO UPDATE SET '
            'rowid = excluded.rowid, name = excluded.name, body = excluded.body, '
            'body_hash = excluded.body_hash, updated = excluded.updated, archived = excluded.archived',
            (row['rid'], row['user_id'], row['project_id'], row['name'], row['body'], row['body_hash'], row['updated'], row['archived']),
        )
    for row in source['rows']['imports']:
        conn.execute(
            'INSERT INTO imports (user_id, local_id, body_hash, project_id) VALUES (?,?,?,?) '
            'ON CONFLICT (user_id, local_id, body_hash) DO UPDATE SET project_id = excluded.project_id',
            (row['user_id'], row['local_id'], row['body_hash'], row['project_id']),
        )
    for row in source['rows']['email_codes']:
        conn.execute(
            'INSERT INTO email_codes (token_hash, session_id, email, code_hash, next, expires, attempts) '
            'VALUES (?,?,?,?,?,?,?) ON CONFLICT (token_hash) DO UPDATE SET '
            'session_id = excluded.session_id, email = excluded.email, code_hash = excluded.code_hash, '
            'next = excluded.next, expires = excluded.expires, attempts = excluded.attempts',
            (row['token_hash'], row['session_id'], row['email'], row['code_hash'], row['next'], row['expires'], row['attempts']),
        )
    for row in source['rows']['email_limits']:
        conn.execute(
            'INSERT INTO email_limits (key, started, last_sent, count) VALUES (?,?,?,?) '
            'ON CONFLICT (key) DO UPDATE SET started = excluded.started, last_sent = excluded.last_sent, '
            'count = excluded.count',
            (row['key'], row['started'], row['last_sent'], row['count']),
        )
    if source['features'] is not None:
        document, updated = source['features']
        conn.execute(
            'INSERT INTO features (id, document, updated_at) VALUES (1, ?, ?) '
            'ON CONFLICT (id) DO UPDATE SET document = excluded.document, updated_at = excluded.updated_at',
            (document, updated),
        )
    for mtime, pid, name, raw in source['shared']:
        conn.execute(
            'INSERT INTO shared_projects (id, name, body, updated_ms) VALUES (?,?,?,?) '
            'ON CONFLICT (id) DO UPDATE SET name = excluded.name, body = excluded.body, '
            'updated_ms = excluded.updated_ms',
            (pid, name, raw, int(mtime * 1000)),
        )


def _bump_sequence(conn, table: str, column: str) -> None:
    if (table, column) not in _SEQUENCE:
        raise sqlite3.OperationalError('bad sequence')
    row = conn.execute('SELECT MAX(%s) AS n FROM %s' % (column, table)).fetchone()
    if row is None or row['n'] is None:
        return
    found = conn.execute('SELECT pg_get_serial_sequence(?, ?) AS seq', (table, column)).fetchone()
    if not found or not found['seq']:
        return
    conn.execute('SELECT setval(?::regclass, ?)', (found['seq'], int(row['n'])))


if __name__ == '__main__':
    sys.exit(main())
