"""SQLite stays the default. PostgreSQL runs when a server is reachable.

CI has no database, so the PostgreSQL cases skip when the socket is absent.
Set TEST_DATABASE_URL to point somewhere else. The URL is not printed.
"""
import contextlib
import hashlib
import io
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))

import accountprojects
import auth
import db
import features
import migrate_to_postgres as migrate
import sharedprojects


def _reset_features():
    features._cache.update(path=None, stamp=None, state=None, backend=None, loaded_at=0.0)


def _ident(tag):
    return {
        'provider': 'email',
        'provider_user_id': 'user-' + tag,
        'email': tag + '@example.com',
        'display_name': tag,
    }


def _item(pid, name='Lamp'):
    return {
        'id': pid,
        'name': name,
        'proj': {'id': pid, 'name': name, 'parts': [{'type': 'esp32'}], 'wires': []},
    }


def _postgres_url():
    explicit = str(os.environ.get('TEST_DATABASE_URL', '') or '').strip()
    if explicit:
        return explicit
    if not os.path.exists('/var/run/postgresql/.s.PGSQL.5432'):
        return ''
    url = 'postgresql:///osb_test'
    try:
        import psycopg
        conn = psycopg.connect(url, connect_timeout=3, autocommit=True)
        try:
            conn.execute('SELECT 1')
        finally:
            conn.close()
    except Exception:
        return ''
    return url


class SqlAndSqliteTests(unittest.TestCase):
    def tearDown(self):
        _reset_features()
        sharedprojects.MAX_PROJECTS = 500
        os.environ.pop('DATABASE_URL', None)
        os.environ.pop('SIM_PUBLIC_PROJECTS', None)
        auth.apply_env()

    def test_adapt_sql_keeps_sqlite_text_usable(self):
        adapted = db.adapt_sql(
            'INSERT OR IGNORE INTO imports (user_id, local_id, body_hash, project_id) VALUES (?,?,?,?)'
        )
        self.assertNotIn('OR IGNORE', adapted.upper())
        self.assertIn('ON CONFLICT DO NOTHING', adapted)
        self.assertEqual(adapted.count('%s'), 4)
        totals = db.adapt_sql(
            'SELECT COALESCE(SUM(archived IS NULL), 0) AS live, COALESCE(SUM(archived > ?), 0) AS kept '
            'FROM owned_projects WHERE user_id = ?'
        )
        self.assertIn('SUM((archived IS NULL)::int)', totals)
        self.assertIn('SUM((archived > %s)::int)', totals)
        self.assertIn('user_id = %s', totals)
        self.assertEqual(db.adapt_sql("SELECT '%'"), "SELECT '%%'")
        self.assertEqual(db.adapt_sql("SELECT '?'"), "SELECT '?'")

    def test_unset_url_keeps_sqlite_files(self):
        root = tempfile.mkdtemp(prefix='sqlite-default-')
        self.addCleanup(shutil.rmtree, root, True)
        auth.apply_env({'AUTH_ENABLED': '0', 'SIM_PROJECT_DIR': root, 'DATABASE_URL': ''})
        self.assertFalse(db.configured())
        created = auth.finish_login(None, _ident('local'))
        self.assertIsNotNone(created)
        self.assertTrue((Path(root) / 'accounts' / 'auth.sqlite').is_file())
        env = {'SIM_PROJECT_DIR': root}
        self.assertEqual(features.set_feature('home', True, 'tester', env)[0], True)
        self.assertTrue((Path(root) / 'admin' / 'features.json').is_file())
        self.assertTrue(features.is_on('home', env))
        self.assertFalse(db.configured())

    def test_migration_rejects_a_missing_or_non_postgres_url(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            missing = migrate.main(['--database-url', ''])
            other = migrate.main(['--database-url', 'sqlite:///tmp/auth.sqlite'])
        self.assertEqual(missing, 2)
        self.assertEqual(other, 2)
        self.assertNotIn('postgresql://', out.getvalue())

    def test_missing_archived_column_is_null(self):
        root = tempfile.mkdtemp(prefix='migrate-src-')
        self.addCleanup(shutil.rmtree, root, True)
        path = Path(root) / 'accounts' / 'auth.sqlite'
        path.parent.mkdir(parents=True)
        conn = sqlite3.connect(path)
        try:
            conn.execute(
                'CREATE TABLE owned_projects ('
                'user_id INTEGER NOT NULL, project_id TEXT NOT NULL, name TEXT NOT NULL, '
                'body TEXT NOT NULL, body_hash TEXT NOT NULL, updated INTEGER NOT NULL, '
                'PRIMARY KEY (user_id, project_id))'
            )
            conn.execute(
                'INSERT INTO owned_projects (user_id, project_id, name, body, body_hash, updated) '
                'VALUES (1, ?, ?, ?, ?, 1)',
                ('lamp', 'Lamp', '{}', 'hash'),
            )
            conn.commit()
        finally:
            conn.close()
        loaded = migrate._load_source({'SIM_PROJECT_DIR': root})
        self.assertEqual(loaded['counts']['owned_projects'], 1)
        self.assertIsNone(loaded['rows']['owned_projects'][0]['archived'])


class PostgresTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url = _postgres_url()
        if not cls.url:
            raise unittest.SkipTest('PostgreSQL is not available')
        cls.tmp = tempfile.mkdtemp(prefix='pg-auth-')
        cls.env = {
            'AUTH_ENABLED': '0',
            'DATABASE_URL': cls.url,
            'SIM_PROJECT_DIR': cls.tmp,
        }
        auth.apply_env(cls.env)
        if not db.pool_open():
            raise unittest.SkipTest('PostgreSQL is not available')

    @classmethod
    def tearDownClass(cls):
        _reset_features()
        sharedprojects.MAX_PROJECTS = 500
        os.environ.pop('DATABASE_URL', None)
        os.environ.pop('SIM_PUBLIC_PROJECTS', None)
        auth.apply_env()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        auth.apply_env(self.env)
        _reset_features()
        sharedprojects.MAX_PROJECTS = 500
        self._truncate()

    def tearDown(self):
        sharedprojects.MAX_PROJECTS = 500
        os.environ.pop('DATABASE_URL', None)
        os.environ.pop('SIM_PUBLIC_PROJECTS', None)
        _reset_features()

    def _truncate(self):
        conn = db.checkout()
        try:
            conn.execute(
                'TRUNCATE users, sessions, owned_projects, imports, email_codes, email_limits, '
                'features, shared_projects RESTART IDENTITY'
            )
        finally:
            conn.close()

    def _run(self, args):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = migrate.main(args)
        return code, buf.getvalue()

    def test_schema_is_idempotent(self):
        db.ensure_schema()
        db.ensure_schema()
        conn = db.checkout()
        try:
            accountprojects.migrate(conn)
            cols = [row[1] for row in conn.execute('PRAGMA table_info(owned_projects)')]
        finally:
            conn.close()
        self.assertIn('archived', cols)

    def test_accounts_sessions_and_projects_round_trip(self):
        created = auth.finish_login(None, _ident('ada'))
        self.assertIsNotNone(created)
        sid, _life = created
        view = auth.session_view(sid)
        self.assertTrue(view['signed_in'])
        csrf = view['csrf']
        self.assertTrue(csrf)
        first = auth.import_projects(sid, csrf, [_item('p1'), _item('p2', 'Second')])
        self.assertEqual(first['imported'], 2)
        listed = auth.list_projects(sid)
        self.assertEqual([item['id'] for item in listed['projects']], ['p2', 'p1'])
        again = auth.import_projects(sid, csrf, [_item('p1'), _item('p2', 'Second')])
        self.assertEqual(again['imported'], 0)
        self.assertEqual(again['unchanged'], 2)
        loaded = auth.get_project(sid, 'p1')
        self.assertEqual(loaded['proj']['parts'][0]['type'], 'esp32')
        changed = auth.change_projects(sid, csrf, 'archive', ['p1'])
        self.assertEqual(changed['archived'], ['p1'])
        self.assertEqual(int(changed['live_total']), 1)
        self.assertEqual(int(changed['archived_total']), 1)
        live = auth.list_projects(sid)
        self.assertEqual([item['id'] for item in live['projects']], ['p2'])
        archived = auth.list_projects(sid, archived=True)
        self.assertEqual([item['id'] for item in archived['projects']], ['p1'])
        copied = auth.change_projects(sid, csrf, 'copy', ['p2'])
        self.assertEqual(len(copied['copied']), 1)

    def test_email_codes_lock_the_attempt_and_the_resend(self):
        prepared = auth._prepare_email_code('person@example.com', '/', None, '203.0.113.10')
        self.assertIn('code', prepared)
        limited = auth._prepare_email_code('person@example.com', '/', prepared['sid'], '203.0.113.10')
        self.assertEqual(limited['error'], 'rate')
        wrong = '000000' if prepared['code'] != '000000' else '000001'
        bad = auth._verify_email_code(prepared['sid'], prepared['csrf'], prepared['token'], wrong)
        self.assertEqual(bad['error'], 'code_invalid')
        self.assertEqual(bad['attempts_left'], 4)
        good = auth._verify_email_code(prepared['sid'], prepared['csrf'], prepared['token'], prepared['code'])
        self.assertIn('sid', good)
        self.assertTrue(auth.session_view(good['sid'])['signed_in'])

    def test_concurrent_login_of_one_account_inserts_one_user(self):
        ident = _ident('shared')
        found = []
        lock = threading.Lock()

        def work():
            result = auth.finish_login(None, ident)
            with lock:
                found.append(result)

        threads = [threading.Thread(target=work) for _ in range(4)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(10)
            self.assertFalse(thread.is_alive())
        self.assertEqual(len(found), 4)
        self.assertTrue(all(item and item[0] for item in found))
        conn = db.checkout()
        try:
            count = conn.execute('SELECT COUNT(*) AS n FROM users').fetchone()['n']
        finally:
            conn.close()
        self.assertEqual(int(count), 1)

    def test_begin_immediate_blocks_another_connection(self):
        first = db.checkout()
        entered = threading.Event()
        done = {}

        def other():
            conn = None
            try:
                conn = db.checkout()
                done['before'] = time.monotonic()
                entered.set()
                conn.execute('BEGIN IMMEDIATE')
                done['after'] = time.monotonic()
                conn.execute('ROLLBACK')
            except Exception as exc:
                done['error'] = type(exc).__name__
                entered.set()
            finally:
                if conn is not None:
                    conn.close()

        thread = threading.Thread(target=other)
        try:
            first.execute('BEGIN IMMEDIATE')
            thread.start()
            self.assertTrue(entered.wait(5))
            time.sleep(0.4)
            release = time.monotonic()
            first.execute('COMMIT')
            thread.join(5)
            self.assertFalse(thread.is_alive())
            self.assertNotIn('error', done)
            self.assertLess(done['before'], release)
            self.assertGreater(done['after'], release - 0.02)
        finally:
            if first.in_transaction:
                try:
                    first.execute('ROLLBACK')
                except sqlite3.Error:
                    pass
            first.close()
            thread.join(8)

    def test_feature_toggles_cross_the_cache_ttl(self):
        self.assertTrue(features.set_feature('home', True, 'ada')[0])
        self.assertTrue(features.is_on('home'))
        conn = db.checkout()
        try:
            document = json.dumps({'overrides': {'home': False}, 'log': []})
            conn.execute('UPDATE features SET document = ? WHERE id = 1', (document,))
        finally:
            conn.close()
        self.assertTrue(features.is_on('home'))
        features._cache['loaded_at'] = time.monotonic() - 6
        self.assertFalse(features.is_on('home'))
        self.assertTrue(features.is_on('help'))
        self.assertTrue(features.set_feature('help', False, 'ada')[0])
        self.assertFalse(features.is_on('help'))

    def test_shared_projects_keep_the_file_cap(self):
        self.assertEqual(sharedprojects.MAX_PROJECTS, 500)
        sharedprojects.MAX_PROJECTS = 2
        try:
            self.assertTrue(sharedprojects.save('a', {'name': 'A', 'parts': []}, now_ms=1000))
            self.assertTrue(sharedprojects.save('b', {'name': 'B', 'parts': []}, now_ms=2000))
            self.assertFalse(sharedprojects.save('c', {'name': 'C', 'parts': []}, now_ms=3000))
            self.assertTrue(sharedprojects.save('a', {'name': 'A2', 'parts': []}, now_ms=2500))
            self.assertEqual(sharedprojects.fetch('a')['name'], 'A2')
            self.assertEqual([item['id'] for item in sharedprojects.listing()], ['a', 'b'])
            sharedprojects.remove('b')
            self.assertTrue(sharedprojects.save('c', {'name': 'C', 'parts': []}, now_ms=3000))
            self.assertEqual([item['id'] for item in sharedprojects.listing()], ['c', 'a'])
            with self.assertRaises(sqlite3.OperationalError):
                sharedprojects.save('bad', {'name': 'no parts'})
            self.assertIsNone(sharedprojects.fetch('bad'))
            sharedprojects.remove('a')
            sharedprojects.remove('c')
            self.assertTrue(sharedprojects.save('m', {'name': 'M', 'parts': []}, now_ms=4000))
            self.assertTrue(sharedprojects.save('z', {'name': 'Z', 'parts': []}, now_ms=4000))
            self.assertEqual([item['id'] for item in sharedprojects.listing()], ['z', 'm'])
        finally:
            sharedprojects.MAX_PROJECTS = 500

    def test_shared_project_routes_do_not_write_files(self):
        saved = {}
        keys = ('DATABASE_URL', 'SIM_PUBLIC_PROJECTS', 'AUTH_ENABLED', 'SIM_PREWARM', 'SIM_NETSTACK_WARM')
        for key in keys:
            saved[key] = os.environ.get(key)
        os.environ['DATABASE_URL'] = self.url
        os.environ['SIM_PUBLIC_PROJECTS'] = '1'
        os.environ['AUTH_ENABLED'] = '0'
        os.environ['SIM_PREWARM'] = '0'
        os.environ['SIM_NETSTACK_WARM'] = '0'
        folder = tempfile.mkdtemp(prefix='proj-route-')
        try:
            import server
            from starlette.testclient import TestClient
            auth.apply_env()
            previous = server.PROJ_DIR
            server.PROJ_DIR = Path(folder)
            try:
                with TestClient(server.app) as client:
                    put = client.put('/api/projects/lamp', json={'name': 'Lamp', 'parts': [], 'wires': []})
                    self.assertEqual(put.status_code, 200, put.text)
                    self.assertEqual(put.json()['id'], 'lamp')
                    got = client.get('/api/projects/lamp')
                    self.assertEqual(got.status_code, 200)
                    self.assertEqual(got.json()['name'], 'Lamp')
                    listed = client.get('/api/projects')
                    self.assertEqual([item['id'] for item in listed.json()], ['lamp'])
                    deleted = client.delete('/api/projects/lamp')
                    self.assertEqual(deleted.status_code, 200)
                    self.assertEqual(client.get('/api/projects/lamp').status_code, 404)
                self.assertEqual(list(Path(folder).glob('*.json')), [])
            finally:
                server.PROJ_DIR = previous
        finally:
            for key, value in saved.items():
                if value is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = value
            auth.apply_env(self.env)
            shutil.rmtree(folder, ignore_errors=True)

    def test_migration_is_idempotent_and_bumps_sequences(self):
        root = tempfile.mkdtemp(prefix='migrate-pg-')
        self.addCleanup(shutil.rmtree, root, True)
        sharedprojects.MAX_PROJECTS = 1
        try:
            self._build_source(root)
            args = ['--database-url', self.url, '--projects-dir', root]
            code, text = self._run(args + ['--dry-run'])
            self.assertEqual(code, 0, text)
            self.assertIn('dry-run: no rows written', text)
            self.assertNotIn(self.url, text)
            self.assertEqual(self._count('users'), 0)
            code, text = self._run(args)
            self.assertEqual(code, 0, text)
            source = (
                'source users=1 sessions=1 owned_projects=1 imports=1 '
                'email_codes=1 email_limits=1 features=1 shared_projects=1'
            )
            self.assertIn(source, text)
            self.assertIn('skipped shared_projects invalid=1 over_cap=1', text)
            self.assertIn('wrote ' + source.split(' ', 1)[1], text)
            self.assertIn('after ' + source.split(' ', 1)[1], text)
            _reset_features()
            self.assertTrue(features.is_on('home'))
            conn = db.checkout()
            try:
                body = conn.execute("SELECT body FROM shared_projects WHERE id = 'newer'").fetchone()
                lamp = conn.execute("SELECT id FROM shared_projects WHERE id = 'lamp'").fetchone()
                secret = conn.execute("SELECT id FROM shared_projects WHERE id = 'secret'").fetchone()
            finally:
                conn.close()
            self.assertEqual(body['body'], self.newer_raw)
            self.assertIsNone(lamp)
            self.assertIsNone(secret)
            self._set_email('new@example.com')
            code, text = self._run(args + ['--dry-run'])
            self.assertEqual(code, 0, text)
            self.assertIn('dry-run: no rows written', text)
            self.assertEqual(self._email(3), 'old@example.com')
            code, text = self._run(args)
            self.assertEqual(code, 0, text)
            self.assertEqual(self._email(3), 'new@example.com')
            self.assertEqual(self._count('users'), 1)
            self.assertIn('after users=1 ', text)
            created = auth.finish_login(None, _ident('after'))
            self.assertIsNotNone(created)
            sid, _life = created
            conn = db.checkout()
            try:
                user = conn.execute(
                    "SELECT id FROM users WHERE provider_user_id = 'user-after'"
                ).fetchone()
            finally:
                conn.close()
            self.assertGreater(int(user['id']), 3)
            csrf = auth.session_view(sid)['csrf']
            imported = auth.import_projects(sid, csrf, [_item('extra')])
            self.assertEqual(imported['imported'], 1)
            conn = db.checkout()
            try:
                row = conn.execute(
                    "SELECT rowid FROM owned_projects WHERE project_id = 'extra'"
                ).fetchone()
            finally:
                conn.close()
            self.assertGreater(int(row['rowid']), 9)
        finally:
            sharedprojects.MAX_PROJECTS = 500

    def test_dry_run_does_not_create_a_missing_schema(self):
        self._recreate_database('osb_dry')
        root = tempfile.mkdtemp(prefix='migrate-dry-')
        self.addCleanup(shutil.rmtree, root, True)
        try:
            code, text = self._run([
                '--dry-run', '--database-url', 'postgresql:///osb_dry', '--projects-dir', root,
            ])
            self.assertEqual(code, 0, text)
            self.assertIn('dest_schema absent', text)
            self.assertIn('dry-run: no rows written', text)
            self.assertNotIn('osb_dry', text)
            import psycopg
            conn = psycopg.connect('postgresql:///osb_dry', autocommit=True, connect_timeout=5)
            try:
                found = conn.execute("SELECT to_regclass('public.users')").fetchone()
            finally:
                conn.close()
            self.assertIsNone(found[0])
        finally:
            auth.apply_env(self.env)

    def test_failure_does_not_print_the_url(self):
        secret = 'secret-token'
        url = 'postgresql://user:%s@127.0.0.1:1/no_such_db' % secret
        try:
            code, text = self._run(['--database-url', url, '--projects-dir', self.tmp])
            self.assertEqual(code, 1, text)
            self.assertNotIn(secret, text)
            self.assertNotIn(url, text)
            self.assertIn('migration failed:', text)
        finally:
            auth.apply_env(self.env)

    def _build_source(self, root):
        path = Path(root) / 'accounts' / 'auth.sqlite'
        self.source_db = path
        path.parent.mkdir(parents=True)
        conn = sqlite3.connect(path)
        try:
            conn.executescript(
                '''
                CREATE TABLE users (
                    id INTEGER PRIMARY KEY, provider TEXT NOT NULL, provider_user_id TEXT NOT NULL,
                    email TEXT NOT NULL, display_name TEXT NOT NULL, created INTEGER NOT NULL
                );
                CREATE TABLE sessions (
                    id TEXT PRIMARY KEY, user_id INTEGER, csrf TEXT NOT NULL,
                    expires INTEGER NOT NULL, pending TEXT, created INTEGER NOT NULL
                );
                CREATE TABLE owned_projects (
                    user_id INTEGER NOT NULL, project_id TEXT NOT NULL, name TEXT NOT NULL,
                    body TEXT NOT NULL, body_hash TEXT NOT NULL, updated INTEGER NOT NULL,
                    archived INTEGER, PRIMARY KEY (user_id, project_id)
                );
                CREATE TABLE imports (
                    user_id INTEGER NOT NULL, local_id TEXT NOT NULL, body_hash TEXT NOT NULL,
                    project_id TEXT NOT NULL, PRIMARY KEY (user_id, local_id, body_hash)
                );
                CREATE TABLE email_codes (
                    token_hash TEXT PRIMARY KEY, session_id TEXT NOT NULL, email TEXT NOT NULL,
                    code_hash TEXT NOT NULL, next TEXT NOT NULL, expires INTEGER NOT NULL,
                    attempts INTEGER NOT NULL
                );
                CREATE TABLE email_limits (
                    key TEXT PRIMARY KEY, started INTEGER NOT NULL, last_sent INTEGER NOT NULL,
                    count INTEGER NOT NULL
                );
                '''
            )
            body = '{"id":"lamp","name":"Lamp","parts":[],"wires":[]}'
            digest = hashlib.sha256(body.encode('utf-8')).hexdigest()
            conn.execute(
                'INSERT INTO users (id, provider, provider_user_id, email, display_name, created) '
                'VALUES (3, ?, ?, ?, ?, 10)',
                ('email', 'user-3', 'old@example.com', 'Old'),
            )
            conn.execute(
                'INSERT INTO sessions (id, user_id, csrf, expires, pending, created) '
                'VALUES (?, 3, ?, ?, NULL, 10)',
                ('sess-1', 'csrf-1', 2_000_000_000),
            )
            conn.execute(
                'INSERT INTO owned_projects (rowid, user_id, project_id, name, body, body_hash, updated, archived) '
                'VALUES (9, 3, ?, ?, ?, ?, 10, NULL)',
                ('lamp', 'Lamp', body, digest),
            )
            conn.execute(
                'INSERT INTO imports (user_id, local_id, body_hash, project_id) VALUES (3, ?, ?, ?)',
                ('lamp', digest, 'lamp'),
            )
            conn.execute(
                'INSERT INTO email_codes (token_hash, session_id, email, code_hash, next, expires, attempts) '
                'VALUES (?, ?, ?, ?, ?, ?, 0)',
                ('th', 'sess-1', 'old@example.com', 'ch', '/', 2_000_000_000),
            )
            conn.execute(
                'INSERT INTO email_limits (key, started, last_sent, count) VALUES (?, 10, 10, 1)',
                ('address:abc',),
            )
            conn.commit()
        finally:
            conn.close()
        feature = features.store_path({'SIM_PROJECT_DIR': root})
        feature.parent.mkdir(parents=True)
        feature.write_text(json.dumps({
            'overrides': {'home': True, 'bogus': 1},
            'log': [{'at': 1, 'by': 'ada', 'key': 'home', 'value': True}],
        }))
        self.newer_raw = '{"name":"Newer","parts":[],"wires":[]}\n'
        newer = Path(root) / 'newer.json'
        lamp = Path(root) / 'lamp.json'
        nope = Path(root) / 'nope.json'
        newer.write_text(self.newer_raw)
        lamp.write_text('{"name":"Lamp","parts":[]}\n')
        nope.write_text('{"name":"nope"}\n')
        secret = Path(root) / 'accounts' / 'secret.json'
        secret.write_text('{"name":"Secret","parts":[]}\n')
        os.utime(lamp, (1_700_000_000, 1_700_000_000))
        os.utime(newer, (1_700_000_100, 1_700_000_100))

    def _count(self, table):
        conn = db.checkout()
        try:
            return int(conn.execute('SELECT COUNT(*) AS n FROM ' + table).fetchone()['n'])
        finally:
            conn.close()

    def _email(self, user_id):
        conn = db.checkout()
        try:
            return conn.execute('SELECT email FROM users WHERE id = ?', (user_id,)).fetchone()['email']
        finally:
            conn.close()

    def _set_email(self, email):
        conn = sqlite3.connect(self.source_db)
        try:
            conn.execute('UPDATE users SET email = ? WHERE id = 3', (email,))
            conn.commit()
        finally:
            conn.close()

    def _recreate_database(self, name):
        if name not in {'osb_dry'}:
            raise AssertionError('unexpected database')
        import psycopg
        admin = psycopg.connect('postgresql:///postgres', autocommit=True, connect_timeout=5)
        try:
            admin.execute('DROP DATABASE IF EXISTS ' + name)
            admin.execute('CREATE DATABASE ' + name)
        finally:
            admin.close()
