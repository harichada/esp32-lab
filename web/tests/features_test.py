"""Feature switches: defaults follow the environment, an admin's choice overrides them without a restart,
and the admin page and its API are a 404 to everyone who is not on the admin list."""
import json
import os
import stat
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

TMP = tempfile.mkdtemp(prefix='features-test-')
os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
os.environ['SIM_PROJECT_DIR'] = TMP
os.environ['SIM_ADMIN_EMAILS'] = 'Boss@Example.com, second@example.com'
for name in ('SIM_UI6', 'SIM_MISSIONS', 'SIM_QUIZ', 'SIM_PICO', 'SIM_PUBLIC_PROJECTS', 'STATUS_STRIP_ENABLED', 'COMPILE_HINTS_ENABLED', 'SCHEMATIC_MATCH_LAYOUT'):
    os.environ.pop(name, None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import features
import server
from fastapi.testclient import TestClient

WEB = Path(__file__).resolve().parents[1]
ADMIN = {'email': 'boss@example.com', 'provider': 'google', 'csrf': 'tok-123'}
GUEST = {'email': 'visitor@example.com', 'provider': 'google', 'csrf': 'tok-999'}


def tearDownModule():
    """Leave nothing behind for test modules that run later in the same process."""
    import shutil
    reset_store()
    server.auth.set_provider_gate(None)
    for name in ('SIM_PROJECT_DIR', 'SIM_ADMIN_EMAILS'):
        os.environ.pop(name, None)
    shutil.rmtree(TMP, ignore_errors=True)


def reset_store():
    path = features.store_path()
    if path.exists():
        path.unlink()
    features._cache.update(path=None, stamp=None, state=None)


class RegistryTests(unittest.TestCase):
    def setUp(self):
        reset_store()

    def test_keys_are_unique_and_every_env_backed_feature_follows_its_variable(self):
        keys = [f.key for f in features.REGISTRY]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertFalse(features.defaults({})['ui6'])
        self.assertTrue(features.defaults({'SIM_UI6': 'on'})['ui6'])
        self.assertTrue(features.defaults({})['pico'])
        self.assertFalse(features.defaults({'SIM_PICO': 'off'})['pico'])
        self.assertFalse(features.defaults({})['assemble'])
        for key in ('help', 'scope', 'net', 'bom', 'amazon', 'view3d', 'schematic', 'ex_beginner', 'ex_bench', 'uitoggle'):
            self.assertTrue(features.defaults({})[key], key)

    def test_an_override_wins_then_reset_returns_the_default(self):
        self.assertEqual(features.set_feature('assemble', True, 'a@b.c'), (True, ''))
        self.assertTrue(features.is_on('assemble'))
        self.assertEqual(features.set_feature('assemble', None, 'a@b.c'), (True, ''))
        self.assertFalse(features.is_on('assemble'))
        log = features.describe()['log']
        self.assertEqual([(r['key'], r['value'], r['by']) for r in log], [('assemble', None, 'a@b.c'), ('assemble', True, 'a@b.c')])

    def test_bad_input_is_refused_and_nothing_is_written(self):
        self.assertFalse(features.set_feature('nope', True, 'x')[0])
        self.assertFalse(features.set_feature('help', 'yes', 'x')[0])
        self.assertFalse(features.set_feature(None, True, 'x')[0])
        self.assertFalse(features.store_path().exists())

    def test_the_file_is_private_and_a_broken_or_hostile_file_counts_as_empty(self):
        features.set_feature('help', False, 'x')
        path = features.store_path()
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(path.parent.stat().st_mode), 0o700)
        path.write_text('{not json', encoding='utf-8')
        features._cache.update(path=None, stamp=None, state=None)
        self.assertTrue(features.is_on('help'))
        path.write_text(json.dumps({'overrides': {'help': 'no', 'made_up': False, 'bom': False}, 'log': [{'key': 1}, 'x']}), encoding='utf-8')
        features._cache.update(path=None, stamp=None, state=None)
        self.assertTrue(features.is_on('help'))
        self.assertFalse(features.is_on('bom'))
        self.assertEqual(features.describe()['log'], [])
        path.write_text('{"overrides":{"bom":false},"log":[{"key":"bom","by":"x","at":Infinity,"value":false}]}', encoding='utf-8')
        features._cache.update(path=None, stamp=None, state=None)
        self.assertFalse(features.is_on('bom'))
        self.assertEqual(features.describe()['log'], [])

    def test_overlay_env_carries_the_choice_to_code_that_reads_variables(self):
        self.assertNotIn('SIM_MISSIONS', features.overlay_env({}))
        features.set_feature('missions', True, 'x')
        features.set_feature('pico', False, 'x')
        env = features.overlay_env()
        self.assertEqual((env['SIM_MISSIONS'], env['SIM_PICO']), ('1', '0'))
        self.assertTrue(server.missions_enabled())
        self.assertFalse(server.pico_enabled())
        self.assertFalse(server.missions_enabled({}))          # an explicit environment is still taken as given

    def test_the_last_working_sign_in_method_cannot_be_switched_off(self):
        env = {'AUTH_GOOGLE': '1', 'AUTH_EMAIL': '1', 'SIM_PROJECT_DIR': TMP}
        ready = lambda name: name in ('google', 'email')
        self.assertTrue(features.set_feature('auth_email', False, 'x', env, ready)[0])
        ok, why = features.set_feature('auth_google', False, 'x', env, ready)
        self.assertFalse(ok)
        self.assertIn('no working sign-in method', why)
        self.assertTrue(features.provider_allowed('google', env))
        self.assertFalse(features.provider_allowed('email', env))
        self.assertTrue(features.provider_allowed('something-else', env))

    def test_admins_come_only_from_the_list(self):
        self.assertTrue(features.is_admin('boss@example.com'))
        self.assertTrue(features.is_admin(' SECOND@example.com '))
        self.assertFalse(features.is_admin('visitor@example.com'))
        self.assertFalse(features.is_admin(''))
        self.assertFalse(features.is_admin(None))
        self.assertFalse(features.is_admin('boss@example.com', {}))
        self.assertEqual(features.admin_emails({'SIM_ADMIN_EMAILS': 'not-an-email, , a@b.c'}), frozenset({'a@b.c'}))


class LabPageTests(unittest.TestCase):
    def setUp(self):
        reset_store()

    def test_with_no_saved_choice_the_page_is_the_file(self):
        body, plain = server.lab_page()
        self.assertTrue(plain)
        self.assertNotIn(b'name="features"', body)

    def test_a_changed_client_switch_adds_one_meta_tag_with_every_client_feature(self):
        features.set_feature('assemble', True, 'x')
        body, plain = server.lab_page()
        self.assertFalse(plain)
        tag = body.split(b'<meta name="features" content="', 1)[1].split(b'"', 1)[0].decode()
        pairs = dict(p.split('=') for p in tag.split(','))
        self.assertEqual(pairs['assemble'], '1')
        self.assertEqual(sorted(pairs), sorted(f.key for f in features.REGISTRY if f.client or f.hud))
        self.assertLess(body.index(b'name="features"'), body.index(b'</head>'))

    def test_sponsor_is_off_unless_SPONSOR_UI_or_an_admin_turns_it_on(self):
        self.assertFalse(features.defaults({})['sponsor'])
        self.assertFalse(features.defaults({'SPONSOR_UI': '0'})['sponsor'])
        self.assertTrue(features.defaults({'SPONSOR_UI': '1'})['sponsor'])
        self.assertTrue(features.BY_KEY['sponsor'].client)
        self.assertEqual(features.BY_KEY['sponsor'].env, 'SPONSOR_UI')
        self.assertEqual(features.client_meta_if_changed({'SIM_PROJECT_DIR': TMP}), b'')
        self.assertEqual(features.client_meta_if_changed({'SIM_PROJECT_DIR': TMP, 'SPONSOR_UI': '0'}), b'')

    def test_SPONSOR_UI_in_the_environment_reaches_the_page(self):
        env = {'SIM_PROJECT_DIR': TMP, 'SPONSOR_UI': '1'}
        tag = features.client_meta_if_changed(env).decode()
        self.assertIn('sponsor=1', tag.split(','))
        body, plain = server.lab_page(env)
        self.assertFalse(plain)
        self.assertIn(b'sponsor=1', body.split(b'<meta name="features" content="', 1)[1].split(b'"', 1)[0])

    def test_schedit_is_off_unless_SCHEMATIC_EDIT_or_an_admin_turns_it_on(self):
        self.assertFalse(features.defaults({})['schedit'])
        self.assertFalse(features.defaults({'SCHEMATIC_EDIT': '0'})['schedit'])
        self.assertTrue(features.defaults({'SCHEMATIC_EDIT': '1'})['schedit'])
        self.assertTrue(features.BY_KEY['schedit'].client)
        self.assertEqual(features.BY_KEY['schedit'].env, 'SCHEMATIC_EDIT')
        self.assertNotIn(b'schedit=', server.lab_page()[0])
        features.set_feature('schedit', True, 'x')
        tag = server.lab_page()[0].split(b'<meta name="features" content="', 1)[1].split(b'"', 1)[0]
        self.assertIn(b'schedit=1', tag.split(b','))

    def test_supportcta_is_on_unless_SUPPORT_CTA_or_an_admin_turns_it_off(self):
        self.assertTrue(features.defaults({})['supportcta'])
        self.assertTrue(features.defaults({'SUPPORT_CTA': '1'})['supportcta'])
        self.assertFalse(features.defaults({'SUPPORT_CTA': '0'})['supportcta'])
        self.assertTrue(features.BY_KEY['supportcta'].client)
        self.assertEqual(features.BY_KEY['supportcta'].env, 'SUPPORT_CTA')
        # At its default nothing is sent, so the page is the one a browser would build by itself.
        self.assertNotIn(b'supportcta=', server.lab_page()[0])
        features.set_feature('supportcta', False, 'x')
        tag = server.lab_page()[0].split(b'<meta name="features" content="', 1)[1].split(b'"', 1)[0]
        self.assertIn(b'supportcta=0', tag.split(b','))
        features.set_feature('supportcta', True, 'x')
        self.assertNotIn(b'supportcta=0', server.lab_page()[0])

    def test_an_admin_can_switch_sponsor_on_and_off_over_the_environment(self):
        features.set_feature('sponsor', True, 'x')
        self.assertIn(b'sponsor=1', server.lab_page()[0])
        env = {'SIM_PROJECT_DIR': TMP, 'SPONSOR_UI': '1'}
        features.set_feature('sponsor', False, 'x', env)
        self.assertEqual(features.client_meta_if_changed(env), b'')
        body, plain = server.lab_page(env)
        self.assertTrue(plain)
        self.assertNotIn(b'name="features"', body)
        self.assertEqual(features.overlay_env(env)['SPONSOR_UI'], '0')
        features.set_feature('sponsor', True, 'x', env)
        self.assertEqual(features.overlay_env(env)['SPONSOR_UI'], '1')

    def test_SPONSOR_UI_in_the_process_environment_is_what_a_real_server_reads(self):
        with mock.patch.dict(os.environ, {'SPONSOR_UI': '1'}):
            self.assertTrue(features.effective()['sponsor'])
            body, plain = server.lab_page()
            self.assertFalse(plain)
            self.assertIn(b'sponsor=1', body)
            row = [r for r in features.describe()['features'] if r['key'] == 'sponsor'][0]
            self.assertTrue(row['default'])
            self.assertTrue(row['value'])
        self.assertNotIn(b'name="features"', server.lab_page()[0])

    def test_the_browser_knows_the_same_client_features_and_defaults(self):
        src = (WEB / 'js' / 'features.js').read_text(encoding='utf-8')
        off = src.split('const DEFAULT_OFF = [', 1)[1].split(']', 1)[0]
        known = src.split('const KEYS = [', 1)[1].split(']', 1)[0]
        base = features.defaults({})
        self.assertEqual(sorted(k.strip(" '") for k in off.split(',') if k.strip()), sorted(f.key for f in features.REGISTRY if f.client and not base[f.key]))
        self.assertEqual(sorted(k.strip(" '\n") for k in known.split(',') if k.strip()), sorted(f.key for f in features.REGISTRY if f.client or f.hud))

    def test_switching_a_learning_mode_off_reaches_the_glass_hud_which_otherwise_always_offers_it(self):
        features.set_feature('missions', True, 'x')
        self.assertNotIn(b'name="features"', server.lab_page()[0])
        features.set_feature('quiz', False, 'x')
        body = server.lab_page()[0]
        self.assertIn(b'quiz=0', body)
        self.assertIn(b'missions=1', body)
        self.assertIn(b'lessons=1', body)


class AdminRouteTests(unittest.TestCase):
    def setUp(self):
        reset_store()
        self.client = TestClient(server.app)

    def _as(self, ident):
        return mock.patch.multiple(server.auth, enabled=lambda: True, session_identity=lambda sid: ident, cross_site=lambda scope: False)

    def test_everything_is_a_404_when_signed_out_or_not_an_admin(self):
        for ident in (None, GUEST, {'email': '', 'provider': 'github', 'csrf': 't'}):
            with self._as(ident):
                for path in ('/admin', '/admin-assets/admin.js', '/admin-assets/admin.css', '/api/admin/features'):
                    self.assertEqual(self.client.get(path).status_code, 404, (ident, path))
                r = self.client.post('/api/admin/features', json={'key': 'help', 'value': False}, headers={'X-CSRF-Token': 'tok-999'})
                missing = self.client.post('/api/admin/nothing-here', json={})
                self.assertEqual((r.status_code, r.text), (missing.status_code, missing.text))
            self.assertEqual(self.client.get('/admin').content, self.client.get('/no-such-page').content)
            self.assertEqual(self.client.get('/api/admin/features').content, self.client.get('/api/no-such-thing').content)
        self.assertTrue(features.is_on('help'))

    def test_with_sign_in_off_there_is_no_admin_at_all(self):
        with mock.patch.multiple(server.auth, enabled=lambda: False, session_identity=lambda sid: ADMIN):
            self.assertEqual(self.client.get('/admin').status_code, 404)

    def test_an_admin_gets_the_page_its_files_and_the_list(self):
        with self._as(ADMIN):
            page = self.client.get('/admin')
            self.assertEqual(page.status_code, 200)
            self.assertIn('Feature switches', page.text)
            self.assertEqual(page.headers['cache-control'], 'no-store')
            self.assertNotIn('<script>', page.text)
            self.assertEqual(self.client.get('/admin-assets/admin.js').status_code, 200)
            self.assertEqual(self.client.get('/admin-assets/admin.css').status_code, 200)
            self.assertEqual(self.client.get('/admin-assets/index.html').status_code, 404)
            self.assertEqual(self.client.get('/admin-assets/..%2Fserver.py').status_code, 404)
            data = self.client.get('/api/admin/features').json()
        self.assertTrue(data['ok'])
        self.assertIsNone(data['error'])
        self.assertEqual(data['data']['csrf'], 'tok-123')
        self.assertEqual([f['key'] for f in data['data']['features']], [f.key for f in features.REGISTRY])

    def test_a_change_needs_the_token_and_the_same_site(self):
        with self._as(ADMIN):
            for headers in ({}, {'X-CSRF-Token': 'wrong'}, {'X-CSRF-Token': ''}):
                r = self.client.post('/api/admin/features', json={'key': 'help', 'value': False}, headers=headers)
                self.assertEqual(r.status_code, 403)
                self.assertFalse(r.json()['ok'])
        with mock.patch.multiple(server.auth, enabled=lambda: True, session_identity=lambda sid: ADMIN, cross_site=lambda scope: True):
            r = self.client.post('/api/admin/features', json={'key': 'help', 'value': False}, headers={'X-CSRF-Token': 'tok-123'})
            self.assertEqual(r.status_code, 403)
        self.assertTrue(features.is_on('help'))

    def test_an_admin_change_is_saved_logged_and_shown_on_the_lab_page(self):
        with self._as(ADMIN):
            r = self.client.post('/api/admin/features', json={'key': 'help', 'value': False}, headers={'X-CSRF-Token': 'tok-123'})
            self.assertEqual(r.status_code, 200)
            row = next(f for f in r.json()['data']['features'] if f['key'] == 'help')
            self.assertEqual((row['value'], row['default'], row['overridden']), (False, True, True))
            self.assertEqual(r.json()['data']['log'][0]['by'], 'boss@example.com')
            self.assertIn(b'help=0', server.lab_page()[0])
            for bad in ({'key': 'nope', 'value': True}, {'key': 'help', 'value': 'off'}, ['help']):
                self.assertEqual(self.client.post('/api/admin/features', json=bad, headers={'X-CSRF-Token': 'tok-123'}).status_code, 400)
            big = self.client.post('/api/admin/features', content=b'{"key":"help","value":true,"pad":"' + b'x' * 4000 + b'"}', headers={'X-CSRF-Token': 'tok-123', 'Content-Type': 'application/json'})
            self.assertEqual(big.status_code, 413)
            self.client.post('/api/admin/features', json={'key': 'help', 'value': None}, headers={'X-CSRF-Token': 'tok-123'})
        self.assertTrue(server.lab_page()[1])

    def test_the_admin_files_are_not_reachable_as_static_files(self):
        for path in ('/server/adminpage/index.html', '/server/adminpage/admin.js', '/server/features.py'):
            self.assertEqual(self.client.get(path).status_code, 404, path)


if __name__ == '__main__':
    unittest.main()
