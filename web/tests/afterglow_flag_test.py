"""Afterglow skin defaults off. SIM_THEME=afterglow adds one skin meta, one stylesheet and one loader to the lab page
(and the stylesheet to the help pages, notices and the 404 page). Anything else serves every page unchanged."""
import os
import re
import sys
import unittest
from pathlib import Path

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
os.environ.pop('SIM_THEME', None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import server

WEB = Path(__file__).resolve().parents[1]
PAGE = (WEB / 'index.html').read_bytes()
META = b'<meta name="skin" content="afterglow">'
CSS = b'css/afterglow/afterglow.css'
JS = b'js/afterglow/skin.js'
TB_META = b'<meta name="telemetry-bar" content="1">'
TB_CSS = b'<link rel="stylesheet" href="css/telemetry_bar.css?v=1">'
TB_JS = b'<script src="js/telemetry_bar.js?v=1" defer></script>'


class AfterglowFlagTests(unittest.TestCase):
    def tearDown(self):
        os.environ.pop('SIM_THEME', None)
        os.environ.pop('SIM_TELEMETRY_BAR', None)

    def test_page_file_has_no_skin(self):
        self.assertNotIn(b'afterglow', PAGE)
        self.assertNotIn(b'data-skin', PAGE)

    def test_default_is_the_file(self):
        self.assertEqual(server.theme_skin(), '')
        body, plain = server.lab_page()
        self.assertTrue(plain)
        self.assertEqual(body, PAGE)
        self.assertNotIn(b'afterglow', body)
        self.assertNotIn(b'data-skin', body)

    def test_off_values_leave_the_file(self):
        for value in ('', '0', 'off', 'false', 'maker', 'afterglow2', 'dark'):
            os.environ['SIM_THEME'] = value
            body, plain = server.lab_page()
            self.assertTrue(plain, value)
            self.assertEqual(body, PAGE)
            self.assertNotIn(b'afterglow', body)

    def test_on_injects_meta_css_and_loader_once(self):
        for value in ('afterglow', 'AFTERGLOW', ' Afterglow '):
            os.environ['SIM_THEME'] = value
            body, plain = server.lab_page()
            self.assertFalse(plain, value)
            self.assertEqual(body.count(META), 1)
            self.assertTrue(body.startswith(PAGE.split(b'<head>')[0] + b'<head>\n'))
            self.assertIn(META, body.split(b'</head>')[0])
            self.assertEqual(body.count(CSS), 1)
            self.assertEqual(body.count(JS), 1)
            head = body.split(b'</head>')[0]
            # the skin stylesheet is the last stylesheet in <head>, so it wins ties
            links = re.findall(rb'<link rel="stylesheet"[^>]*>', head)
            self.assertIn(CSS, links[-1])
            # the skin preloads its own face, never Inter; flag off keeps the Inter preload
            self.assertNotIn(b'Inter-var.woff2', body)
            self.assertIn(b'fonts/Inter-var.woff2', PAGE)
            # nothing else in the page changes
            stripped = body.replace(META + b'\n', b'', 1)
            # the docked telemetry bar rides along with the skin by default (SIM_TELEMETRY_BAR unset)
            self.assertEqual(body.count(TB_META), 1)
            self.assertEqual(body.count(TB_CSS), 1)
            self.assertEqual(body.count(TB_JS), 1)
            stripped = stripped.replace(TB_META + b'\n', b'', 1).replace(TB_CSS + b'\n' + TB_JS + b'\n', b'', 1)
            stripped = stripped.replace(b'href="fonts/HankenGrotesk-var.woff2"', b'href="fonts/Inter-var.woff2"')
            stripped = re.sub(rb'<link rel="stylesheet" data-skin-css="afterglow"[^>]*>\n<script src="js/afterglow/skin\.js[^"]*"><\/script>\n', b'', stripped, count=1)
            self.assertEqual(stripped, PAGE)

    def test_telemetry_bar_switch(self):
        os.environ.pop('SIM_THEME', None)
        # no theme, no switch: the page is untouched
        os.environ.pop('SIM_TELEMETRY_BAR', None)
        body, plain = server.lab_page()
        self.assertTrue(plain)
        self.assertEqual(body, PAGE)
        # an explicit on adds only the meta, the stylesheet and the script
        for value in ('1', 'true', 'ON'):
            os.environ['SIM_TELEMETRY_BAR'] = value
            body, plain = server.lab_page()
            self.assertFalse(plain, value)
            self.assertEqual(body.count(TB_META), 1)
            stripped = body.replace(TB_META + b'\n', b'', 1).replace(TB_CSS + b'\n' + TB_JS + b'\n', b'', 1)
            self.assertEqual(stripped, PAGE)
            self.assertNotIn(b'afterglow', body)
        # the skin without the bar: an explicit off keeps today's strip
        os.environ['SIM_THEME'] = 'afterglow'
        for value in ('0', 'off', 'No'):
            os.environ['SIM_TELEMETRY_BAR'] = value
            body, _ = server.lab_page()
            self.assertNotIn(b'telemetry-bar', body)
            self.assertNotIn(b'telemetry_bar', body)
            self.assertEqual(body.count(META), 1)

    def test_static_pages(self):
        help_page = (WEB / 'help' / 'index.html').read_bytes()
        self.assertEqual(server.skin_page(help_page, ''), help_page)
        on = server.skin_page(help_page, 'afterglow', '../')
        self.assertEqual(on.count(META), 1)
        self.assertIn(b'href="../css/afterglow/afterglow.css', on)
        self.assertIn(b'src="../js/afterglow/skin.js', on)

    def test_not_found_pages(self):
        self.assertNotIn('afterglow', server._NOT_FOUND_PAGE)
        self.assertIn('data-skin="afterglow"', server._NOT_FOUND_AFTERGLOW)
        for text in ('Page not found', 'Go to Open Source Box', 'href="/"'):
            self.assertIn(text, server._NOT_FOUND_AFTERGLOW)

    def test_routes(self):
        try:
            from fastapi.testclient import TestClient
        except Exception:  # pragma: no cover - httpx missing
            self.skipTest('TestClient needs httpx')
        client = TestClient(server.app)
        help_file = (WEB / 'help' / 'index.html').read_bytes()
        r = client.get('/help/index.html')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.content, help_file)
        r = client.get('/no-such-page')
        self.assertEqual(r.status_code, 404)
        self.assertNotIn(b'afterglow', r.content)
        r = client.get('/help/no-such.html')
        self.assertEqual(r.status_code, 404)
        r = client.get('/afterglow/index.html')
        self.assertEqual(r.status_code, 404)
        os.environ['SIM_THEME'] = 'afterglow'
        r = client.get('/afterglow/index.html')
        self.assertEqual(r.status_code, 200)
        self.assertIn(b'Build real circuits.', r.content)
        self.assertEqual(client.get('/afterglow/landing.css').status_code, 200)
        r = client.get('/help/index.html')
        self.assertEqual(r.status_code, 200)
        self.assertIn(META, r.content)
        r = client.get('/notices.html')
        self.assertIn(META, r.content)
        r = client.get('/no-such-page')
        self.assertEqual(r.status_code, 404)
        self.assertIn(b'data-skin="afterglow"', r.content)
        r = client.get('/')
        self.assertIn(META, r.content)


if __name__ == '__main__':
    unittest.main()
