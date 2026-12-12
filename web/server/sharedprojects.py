"""Anonymous shared projects (?p= links) when DATABASE_URL points at PostgreSQL.

The file store in server.py stays in place for local dev: one JSON file per id
under SIM_PROJECT_DIR, at most MAX_PROJECTS of them, and the list is the newest
of those. This table keeps the same rules. A new id past the cap is refused.
An id that is already stored can still be replaced. Nothing is deleted to make
room. The check and the write share the write lock (BEGIN IMMEDIATE) so two
nodes cannot both pass the cap.
"""
from __future__ import annotations

import json
import re
import sqlite3
import time

import db

MAX_PROJECTS = 500
# The same ceiling server.py applies to the raw PUT body.
MAX_BODY = 200 * 1024
ID_RE = re.compile(r'[A-Za-z0-9_-]{1,40}')


def enabled() -> bool:
    return db.configured()


def valid_project(obj) -> bool:
    return isinstance(obj, dict) and isinstance(obj.get('parts'), list)


def listing() -> list:
    conn = _conn()
    try:
        rows = conn.execute(
            'SELECT id, body, updated_ms FROM shared_projects '
            'ORDER BY updated_ms DESC, id DESC LIMIT ?',
            (MAX_PROJECTS,),
        ).fetchall()
    finally:
        conn.close()
    out = []
    for row in rows:
        try:
            parsed = json.loads(row['body'])
            name = parsed.get('name', row['id']) if isinstance(parsed, dict) else row['id']
        except (TypeError, ValueError):
            continue
        out.append({'id': row['id'], 'name': name, 'updated': int(row['updated_ms'])})
    return out


def fetch(pid: str):
    if not ID_RE.fullmatch(pid or ''):
        return None
    conn = _conn()
    try:
        row = conn.execute('SELECT body FROM shared_projects WHERE id = ?', (pid,)).fetchone()
    finally:
        conn.close()
    if row is None:
        return None
    try:
        parsed = json.loads(row['body'])
    except (TypeError, ValueError):
        return None
    if not isinstance(parsed, dict):
        return None
    return parsed


def save(pid: str, obj: dict, *, now_ms: int | None = None) -> bool:
    """Store one project. False when a new id would pass the cap."""
    if not ID_RE.fullmatch(pid or '') or not valid_project(obj):
        raise sqlite3.OperationalError('not a project')
    body = json.dumps(obj)
    name = obj.get('name', pid)
    if not isinstance(name, str):
        name = pid
    stamp = int(time.time() * 1000) if now_ms is None else int(now_ms)
    conn = _conn()
    try:
        conn.execute('BEGIN IMMEDIATE')
        try:
            existing = conn.execute('SELECT 1 AS n FROM shared_projects WHERE id = ?', (pid,)).fetchone()
            if existing is None:
                count = conn.execute('SELECT COUNT(*) AS n FROM shared_projects').fetchone()['n']
                if int(count) >= MAX_PROJECTS:
                    conn.execute('ROLLBACK')
                    return False
            conn.execute(
                'INSERT INTO shared_projects (id, name, body, updated_ms) VALUES (?,?,?,?) '
                'ON CONFLICT(id) DO UPDATE SET name = excluded.name, body = excluded.body, '
                'updated_ms = excluded.updated_ms',
                (pid, name, body, stamp),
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
    return True


def remove(pid: str) -> None:
    if not ID_RE.fullmatch(pid or ''):
        return
    conn = _conn()
    try:
        conn.execute('DELETE FROM shared_projects WHERE id = ?', (pid,))
    finally:
        conn.close()


def _conn():
    db.ensure_schema()
    return db.checkout()
