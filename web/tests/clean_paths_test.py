"""SIM_CLEAN_PATHS defaults off. On, the lab page is the SPA fallback for clean paths."""
import os
import sys
import unittest
from pathlib import Path

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
os.environ.pop('SIM_CLEAN_PATHS', None)
os.environ.pop('SIM_BASE_PATH', None)
os.environ.pop('SIM_STAGING', None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import server
from starlette.testclient import TestClient

WEB = Path(__file__).resolve().parents[1]
PAGE = (WEB / 'index.html').read_bytes()
META = b'<meta name="cleanpaths" content="1">'


class CleanPathTests(unittest.TestCase):
    def setUp(self):
        os.environ.pop('SIM_CLEAN_PATHS', None)
        os.environ.pop('SIM_BASE_PATH', None)
        os.environ.pop('SIM_STAGING', None)
        self.client = TestClient(server.app)

    def tearDown(self):
        os.environ.pop('SIM_CLEAN_PATHS', None)
        os.environ.pop('SIM_BASE_PATH', None)
        os.environ.pop('SIM_STAGING', None)

    def test_default_leaves_the_file_and_404s(self):
        self.assertFalse(server.clean_paths_enabled())
        body, plain = server.lab_page()
        self.assertTrue(plain)
        self.assertEqual(body, PAGE)
        self.assertNotIn(META, body)
        for path in ('/lab', '/learn', '/missions', '/projects', '/parts', '/compare', '/settings', '/lab/demo', '/p/abc'):
            resp = self.client.get(path)
            self.assertEqual(resp.status_code, 404, path)
            self.assertNotIn(b'id="stage"', resp.content)

    def test_off_values_stay_off(self):
        for value in ('', '0', 'false', 'no', 'off', '5'):
            os.environ['SIM_CLEAN_PATHS'] = value
            body, plain = server.lab_page()
            self.assertTrue(plain, value)
            self.assertEqual(body, PAGE)
            self.assertEqual(self.client.get('/missions').status_code, 404, value)

    def test_on_serves_deep_links_and_leaves_api_and_auth(self):
        os.environ['SIM_CLEAN_PATHS'] = '1'
        body, plain = server.lab_page()
        self.assertFalse(plain)
        self.assertEqual(body.count(META), 1)
        self.assertIn(b'<base href="/">', body)
        for path in ('/lab', '/lab/demo', '/learn', '/learn/blink', '/missions', '/missions/esp-blink',
                     '/projects', '/parts', '/parts/led', '/compare', '/settings', '/p/share1'):
            resp = self.client.get(path)
            self.assertEqual(resp.status_code, 200, path)
            self.assertIn(b'id="stage"', resp.content)
            self.assertIn(META, resp.content)
            self.assertIn(b'<base href="/">', resp.content)
        health = self.client.get('/api/health')
        self.assertEqual(health.status_code, 200)
        self.assertIn('ok', health.json())
        session = self.client.get('/auth/session')
        self.assertNotIn(b'id="stage"', session.content)
        missing = self.client.get('/not-a-page')
        self.assertEqual(missing.status_code, 404)
        self.assertNotIn(META, missing.content)

    def test_base_path_is_the_prefix(self):
        os.environ['SIM_CLEAN_PATHS'] = 'yes'
        os.environ['SIM_BASE_PATH'] = '/staging'
        body, plain = server.lab_page()
        self.assertFalse(plain)
        self.assertIn(b'<base href="/staging/">', body)
        resp = self.client.get('/missions')
        self.assertEqual(resp.status_code, 200)
        self.assertIn(b'<base href="/staging/">', resp.content)


if __name__ == '__main__':
    unittest.main()
