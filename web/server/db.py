"""Optional PostgreSQL store. SQLite stays the default when DATABASE_URL is unset.

A postgresql URL (Postgres 16) makes accounts, feature flags, and anonymous
shared projects live in one database so every app server behind a load
balancer sees the same rows. The pool is opened from auth.apply_env. Nothing
here reads the URL into a log line: connection strings carry passwords.

SQLite's BEGIN IMMEDIATE takes the only write lock in the file. The matching
step here is a transaction-scoped advisory lock, so login finish, email
codes, imports, and the shared-project cap cannot interleave across nodes.
"""
from __future__ import annotations

import re
import sqlite3
import threading
import time

WRITE_LOCK = 4194301
SCHEMA_LOCK = 4194302
POOL_MAX = 10
RETRY_S = 5.0

_OR_IGNORE = re.compile(r'(?is)^insert\s+or\s+ignore\s+into\b')
_USER_INSERT = re.compile(
    r'(?is)^insert\s+into\s+users\s*\(\s*provider\s*,\s*provider_user_id\s*,'
    r'\s*email\s*,\s*display_name\s*,\s*created\s*\)\s*values\s*\('
)
_PRAGMA = re.compile(r'(?is)^pragma\s+table_info\(([A-Za-z_][A-Za-z0-9_]*)\)\s*$')

_url = ''
_pool = None
_schema_ready = False
_failed_at = 0.0
_reported = False
_config_lock = threading.Lock()
_schema_lock = threading.Lock()


class Error(sqlite3.Error):
    """Raised for PostgreSQL failures. Callers that already catch sqlite3.Error handle it."""


class Row:
    """A result row addressed by column name or by position, as sqlite3.Row is."""

    def __init__(self, columns, values):
        self._columns = list(columns)
        self._values = tuple(values)
        self._map = {name: value for name, value in zip(self._columns, self._values)}

    def __getitem__(self, key):
        if isinstance(key, int):
            return self._values[key]
        return self._map[key]

    def keys(self):
        return list(self._columns)

    def __iter__(self):
        return iter(self._columns)

    def __len__(self):
        return len(self._values)


class _ListCursor:
    def __init__(self, rows):
        self._rows = list(rows)
        self.lastrowid = None
        self.rowcount = len(self._rows)

    def fetchone(self):
        if not self._rows:
            return None
        return self._rows.pop(0)

    def fetchall(self):
        rows, self._rows = self._rows, []
        return rows

    def __iter__(self):
        return iter(self.fetchall())


class Cursor:
    def __init__(self, raw, lastrowid=None):
        self._raw = raw
        self.lastrowid = lastrowid
        self.rowcount = raw.rowcount

    def _wrap(self, record):
        names = [col.name for col in self._raw.description]
        return Row(names, record)

    def fetchone(self):
        record = self._raw.fetchone()
        if record is None:
            return None
        return self._wrap(record)

    def fetchall(self):
        return [self._wrap(record) for record in self._raw.fetchall()]

    def __iter__(self):
        return iter(self.fetchall())


def adapt_sql(sql: str) -> str:
    """SQLite text the rest of the server already uses, as PostgreSQL text.

    Placeholders become %s. INSERT OR IGNORE becomes ON CONFLICT DO NOTHING.
    The boolean sums in account totals become integers, which is what SQLite
    was already adding up.
    """
    text = sql.strip()
    if _OR_IGNORE.match(text):
        text = _OR_IGNORE.sub('INSERT INTO', text, count=1)
        if 'ON CONFLICT' not in text.upper():
            text = text.rstrip().rstrip(';') + ' ON CONFLICT DO NOTHING'
    text = text.replace('SUM(archived IS NULL)', 'SUM((archived IS NULL)::int)')
    text = text.replace('SUM(archived > ?)', 'SUM((archived > ?)::int)')
    return _placeholders(text)


def _placeholders(sql: str) -> str:
    out = []
    i, n = 0, len(sql)
    in_quote = False
    while i < n:
        ch = sql[i]
        if in_quote:
            if ch == "'":
                if i + 1 < n and sql[i + 1] == "'":
                    out.append("''")
                    i += 2
                    continue
                in_quote = False
                out.append(ch)
            elif ch == '%':
                # psycopg treats % as a placeholder even inside a quoted literal.
                out.append('%%')
            else:
                out.append(ch)
            i += 1
            continue
        if ch == "'":
            in_quote = True
            out.append(ch)
        elif ch == '?':
            out.append('%s')
        elif ch == '%':
            out.append('%%')
        else:
            out.append(ch)
        i += 1
    return ''.join(out)


def _wrap_exc(exc):
    if isinstance(exc, sqlite3.Error):
        raise exc
    sqlstate = getattr(exc, 'sqlstate', None) or ''
    name = type(exc).__name__
    if sqlstate == '42701':
        raise sqlite3.OperationalError('duplicate column') from exc
    if sqlstate == '23505':
        raise sqlite3.IntegrityError('unique violation') from exc
    if name in {'OperationalError', 'InterfaceError', 'ConnectionTimeout', 'CannotConnectNow'} or sqlstate.startswith('08') or sqlstate in {'57P01', '53300', '40001', '40P01', '55P03', '57014'}:
        raise sqlite3.OperationalError(sqlstate or 'postgres unavailable') from exc
    raise sqlite3.DatabaseError(sqlstate or name) from exc


def _clean_url(value) -> str:
    return str(value or '').strip()


def _postgres_url(url: str) -> bool:
    return url.startswith('postgresql://') or url.startswith('postgres://')


def _warn(message: str) -> None:
    global _reported
    with _config_lock:
        if _reported:
            return
        _reported = True
    print(message, flush=True)


def pool_open() -> bool:
    return _pool is not None


def configured() -> bool:
    """True when DATABASE_URL is set. A URL that cannot be opened is still configured:
    callers must not fall back to a private SQLite file other nodes cannot see."""
    return bool(_url)


def current_url() -> str:
    return _url


def is_pooled(conn) -> bool:
    return isinstance(conn, PgConnection)


class Pool:
    """A small thread-safe pool. Each checkout is used by one thread at a time."""

    def __init__(self, url: str):
        self._url = url
        self._max = POOL_MAX
        self._size = 0
        self._idle = []
        self._closed = False
        self._cond = threading.Condition()
        first = self._connect()
        with self._cond:
            self._idle.append(first)
            self._size = 1

    def _connect(self):
        try:
            import psycopg
        except ImportError as exc:
            raise sqlite3.OperationalError('psycopg is not installed') from exc
        try:
            return psycopg.connect(
                self._url,
                autocommit=True,
                connect_timeout=5,
                prepare_threshold=None,
                application_name='opensourcebox',
                options='-c statement_timeout=30000 -c lock_timeout=15000 -c idle_in_transaction_session_timeout=15000',
            )
        except Exception as exc:
            raise sqlite3.OperationalError('postgres unavailable') from exc

    def _ok(self, conn) -> bool:
        try:
            from psycopg.pq import TransactionStatus
            if conn.info.transaction_status != TransactionStatus.IDLE:
                conn.rollback()
            conn.execute('SELECT 1')
            return True
        except Exception:
            return False

    def acquire(self, timeout: float = 10):
        deadline = time.monotonic() + timeout
        while True:
            spawn = False
            raw = None
            with self._cond:
                if self._closed:
                    raise sqlite3.OperationalError('connection pool closed')
                while not self._idle and self._size >= self._max and not self._closed:
                    remain = deadline - time.monotonic()
                    if remain <= 0:
                        raise sqlite3.OperationalError('connection pool exhausted')
                    self._cond.wait(remain)
                if self._closed:
                    raise sqlite3.OperationalError('connection pool closed')
                if self._idle:
                    raw = self._idle.pop()
                else:
                    self._size += 1
                    spawn = True
            if spawn:
                try:
                    return self._connect()
                except BaseException:
                    with self._cond:
                        self._size = max(0, self._size - 1)
                        self._cond.notify()
                    raise
            if self._ok(raw):
                return raw
            self.release(raw, broken=True)

    def release(self, conn, broken: bool = False) -> None:
        close_it = broken
        with self._cond:
            if broken or self._closed:
                self._size = max(0, self._size - 1)
                close_it = True
                self._cond.notify()
            else:
                self._idle.append(conn)
                self._cond.notify()
                return
        if close_it:
            try:
                conn.close()
            except Exception:
                pass

    def close(self) -> None:
        with self._cond:
            self._closed = True
            idle, self._idle = self._idle, []
            self._size = 0
            self._cond.notify_all()
        for conn in idle:
            try:
                conn.close()
            except Exception:
                pass


class PgConnection:
    """The subset of sqlite3.Connection the account code uses, over one pooled connection."""

    pooled = True

    def __init__(self, raw, pool: Pool):
        self._raw = raw
        self._pool = pool
        self._tx = False
        self._closed = False

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        if not self._tx:
            return False
        try:
            if exc_type is None:
                self._commit()
            else:
                self._rollback()
        finally:
            self._tx = False
        return False

    @property
    def in_transaction(self) -> bool:
        return self._tx

    def _commit(self) -> None:
        try:
            self._raw.commit()
        except Exception as exc:
            _wrap_exc(exc)

    def _rollback(self) -> None:
        try:
            self._raw.rollback()
        except Exception as exc:
            _wrap_exc(exc)

    def execute(self, sql, params=()):
        if self._closed:
            raise sqlite3.OperationalError('connection closed')
        text = str(sql).strip()
        upper = ' '.join(text.split()).upper()
        if upper in {'BEGIN', 'BEGIN IMMEDIATE', 'COMMIT', 'ROLLBACK', 'END'}:
            return self._tx_control(upper)
        pragma = _PRAGMA.match(text)
        if pragma:
            return self._table_info(pragma.group(1))
        adapted = adapt_sql(text)
        returning = bool(_USER_INSERT.match(text))
        if returning:
            adapted = adapted.rstrip().rstrip(';') + ' RETURNING id'
        try:
            args = tuple(params) if params else None
            raw = self._raw.execute(adapted, args)
        except Exception as exc:
            _wrap_exc(exc)
        lastrowid = None
        if returning:
            record = raw.fetchone()
            lastrowid = record[0] if record else None
        return Cursor(raw, lastrowid)

    def _tx_control(self, upper: str):
        try:
            if upper in {'BEGIN', 'BEGIN IMMEDIATE'}:
                if self._tx:
                    raise sqlite3.OperationalError('transaction already open')
                self._raw.execute('BEGIN')
                self._tx = True
                if upper == 'BEGIN IMMEDIATE':
                    # Held until commit or rollback. Other nodes' write sections wait here.
                    locked = self._raw.execute('SELECT pg_advisory_xact_lock(%s)', (WRITE_LOCK,))
                    locked.fetchone()
                return _ListCursor([])
            if upper in {'COMMIT', 'END'}:
                if self._tx:
                    self._commit()
                    self._tx = False
                return _ListCursor([])
            if self._tx:
                self._rollback()
                self._tx = False
            return _ListCursor([])
        except Exception as exc:
            _wrap_exc(exc)

    def _table_info(self, table: str):
        if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', table):
            raise sqlite3.OperationalError('bad pragma')
        try:
            raw = self._raw.execute(
                'SELECT column_name, data_type, is_nullable, column_default '
                'FROM information_schema.columns '
                "WHERE table_schema = 'public' AND table_name = %s "
                'ORDER BY ordinal_position',
                (table,),
            )
            found = raw.fetchall()
        except Exception as exc:
            _wrap_exc(exc)
        rows = []
        for index, (name, data_type, nullable, default) in enumerate(found):
            rows.append(Row(
                ('cid', 'name', 'type', 'notnull', 'dflt_value', 'pk'),
                (index, name, data_type, 0 if nullable == 'YES' else 1, default, 0),
            ))
        return _ListCursor(rows)

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        broken = False
        try:
            from psycopg.pq import TransactionStatus
            if self._raw.info.transaction_status != TransactionStatus.IDLE:
                self._raw.rollback()
        except Exception:
            broken = True
        self._tx = False
        self._pool.release(self._raw, broken)


def checkout():
    """One pooled connection. The caller closes it, which puts it back."""
    if not _url:
        raise sqlite3.OperationalError('DATABASE_URL is not set')
    if _pool is None:
        configure({'DATABASE_URL': _url})
    pool = _pool
    if pool is None:
        raise sqlite3.OperationalError('postgres unavailable')
    return PgConnection(pool.acquire(), pool)


def configure(env=None) -> None:
    """Open the pool when DATABASE_URL is a postgresql URL, or close it when unset.

    env is the same mapping auth.apply_env received. A test dict that omits
    DATABASE_URL selects SQLite even if the process environment has a URL.
    """
    global _url, _pool, _schema_ready, _failed_at, _reported
    source = env if env is not None else __import__('os').environ
    url = _clean_url(source.get('DATABASE_URL'))
    with _config_lock:
        if url == _url and not url:
            return
        if url == _url and _pool is not None and _schema_ready:
            return
        if url == _url and _pool is None and _failed_at and time.monotonic() - _failed_at < RETRY_S:
            return
        old = _pool
        _pool = None
        if url != _url:
            _url = url
            _schema_ready = False
            _reported = False
            _failed_at = 0.0
    if old is not None:
        old.close()
    if not url:
        return
    if not _postgres_url(url):
        _warn('db DATABASE_URL is not a postgresql URL; the shared store is unavailable')
        return
    try:
        pool = Pool(url)
    except Exception:
        _warn('db postgres pool unavailable')
        with _config_lock:
            if _url == url:
                _failed_at = time.monotonic()
        return
    with _config_lock:
        if _url != url:
            pool.close()
            return
        _pool = pool
        _failed_at = 0.0


def ensure_schema() -> None:
    """Create tables. Safe to call on every startup and from more than one node."""
    global _schema_ready
    if _schema_ready:
        return
    if _pool is None:
        raise sqlite3.OperationalError('postgres unavailable')
    with _schema_lock:
        if _schema_ready:
            return
        conn = checkout()
        try:
            _migrate(conn)
            _schema_ready = True
        finally:
            conn.close()


def _migrate(conn: PgConnection) -> None:
    conn.execute('SELECT pg_advisory_lock(?)', (SCHEMA_LOCK,)).fetchone()
    try:
        conn.execute(
            'CREATE TABLE IF NOT EXISTS schema_migrations ('
            'version INTEGER PRIMARY KEY, applied_at BIGINT NOT NULL)'
        )
        have = {int(row['version']) for row in conn.execute('SELECT version FROM schema_migrations')}
        for version, statements in MIGRATIONS:
            if version in have:
                continue
            for statement in statements:
                conn.execute(statement)
            conn.execute(
                'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?) '
                'ON CONFLICT (version) DO NOTHING',
                (version, int(time.time())),
            )
    finally:
        conn.execute('SELECT pg_advisory_unlock(?)', (SCHEMA_LOCK,)).fetchone()


# Version 1 is the whole store. Later versions append statements; they do not edit these.
MIGRATIONS = (
    (1, (
        'CREATE TABLE IF NOT EXISTS users ('
        'id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, '
        'provider TEXT NOT NULL, provider_user_id TEXT NOT NULL, '
        "email TEXT NOT NULL DEFAULT '', display_name TEXT NOT NULL DEFAULT '', "
        'created BIGINT NOT NULL, UNIQUE (provider, provider_user_id))',

        'CREATE TABLE IF NOT EXISTS sessions ('
        'id TEXT PRIMARY KEY, user_id BIGINT, csrf TEXT NOT NULL, '
        'expires BIGINT NOT NULL, pending TEXT, created BIGINT NOT NULL)',

        'CREATE TABLE IF NOT EXISTS owned_projects ('
        'rowid BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE, '
        'user_id BIGINT NOT NULL, project_id TEXT NOT NULL, name TEXT NOT NULL, '
        'body TEXT NOT NULL, body_hash TEXT NOT NULL, updated BIGINT NOT NULL, '
        'archived BIGINT, PRIMARY KEY (user_id, project_id))',

        'CREATE TABLE IF NOT EXISTS imports ('
        'user_id BIGINT NOT NULL, local_id TEXT NOT NULL, body_hash TEXT NOT NULL, '
        'project_id TEXT NOT NULL, PRIMARY KEY (user_id, local_id, body_hash))',

        'CREATE TABLE IF NOT EXISTS email_codes ('
        'token_hash TEXT PRIMARY KEY, session_id TEXT NOT NULL, email TEXT NOT NULL, '
        'code_hash TEXT NOT NULL, next TEXT NOT NULL, expires BIGINT NOT NULL, '
        'attempts INTEGER NOT NULL)',

        'CREATE TABLE IF NOT EXISTS email_limits ('
        'key TEXT PRIMARY KEY, started BIGINT NOT NULL, last_sent BIGINT NOT NULL, '
        'count INTEGER NOT NULL)',

        'CREATE TABLE IF NOT EXISTS features ('
        'id SMALLINT PRIMARY KEY, document TEXT NOT NULL, updated_at BIGINT NOT NULL)',

        'CREATE TABLE IF NOT EXISTS shared_projects ('
        'id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT \'\', body TEXT NOT NULL, '
        'updated_ms BIGINT NOT NULL)',

        'CREATE INDEX IF NOT EXISTS shared_projects_updated '
        'ON shared_projects (updated_ms DESC, id DESC)',
    )),
)
