"""Open Corner brand defaults off. SIM_BRAND=opencorner adds one meta, the icons, one stylesheet and one script to the lab page and
the Open Corner header to the Afterglow landing. ?brand=0 serves the landing's old header. Anything else serves every page unchanged."""
import os
import re
import sys
import unittest
from pathlib import Path

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
os.environ.pop('SIM_THEME', None)
os.environ.pop('SIM_BRAND', None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import server
import brand

WEB = Path(__file__).resolve().parents[1]
PAGE = (WEB / 'index.html').read_bytes()
LANDING = (WEB / 'afterglow' / 'index.html').read_bytes()
META = b'<meta name="brand" content="opencorner">'
CSS = b'css/brand.css'
JS = b'js/brand.js'


class BrandFlagTests(unittest.TestCase):
    def tearDown(self):
        os.environ.pop('SIM_BRAND', None)
        os.environ.pop('SIM_THEME', None)

    def test_page_files_carry_no_brand(self):
        self.assertNotIn(b'opencorner', PAGE)
        self.assertNotIn(b'data-brand', PAGE)
        self.assertNotIn(b'opencorner', LANDING)
        self.assertNotIn(b'obx-', LANDING)

    def test_default_is_the_file(self):
        self.assertEqual(brand.brand_name(), '')
        body, plain = server.lab_page()
        self.assertTrue(plain)
        self.assertEqual(body, PAGE)

    def test_off_values_leave_the_file(self):
        for value in ('', '0', 'off', 'false', 'lifted', 'opencorner2', 'dark'):
            os.environ['SIM_BRAND'] = value
            self.assertEqual(brand.brand_name(), '', value)
            body, plain = server.lab_page()
            self.assertTrue(plain, value)
            self.assertEqual(body, PAGE)

    def test_on_adds_meta_icons_css_and_script_once(self):
        for value in ('opencorner', 'OpenCorner', ' 1 ', 'on', 'true'):
            os.environ['SIM_BRAND'] = value
            body, plain = server.lab_page()
            self.assertFalse(plain, value)
            self.assertEqual(body.count(META), 1)
            self.assertEqual(body.count(CSS), 1)
            self.assertEqual(body.count(JS), 1)
            self.assertEqual(body.count(b'data-brand-icon'), 4)
            head = body.split(b'</head>')[0]
            self.assertTrue(head.split(b'<head>')[1].lstrip().startswith(META))
            links = re.findall(rb'<link rel="stylesheet"[^>]*>', head)
            self.assertIn(CSS, links[-1])  # last stylesheet, so it wins ties
            # nothing else in the page changes
            stripped = re.sub(rb'<head>\n<meta name="brand"[^>]*>\n(?:<link[^>]*data-brand-icon>\n?)+', b'<head>', body, count=1)
            stripped = re.sub(rb'<link rel="stylesheet" data-brand-css="opencorner"[^>]*>\n<script src="js/brand\.js[^"]*"><\/script>\n', b'', stripped, count=1)
            self.assertEqual(stripped, PAGE)

    def test_brand_with_the_skin_keeps_both(self):
        os.environ['SIM_THEME'] = 'afterglow'
        os.environ['SIM_BRAND'] = 'opencorner'
        body, _ = server.lab_page()
        self.assertEqual(body.count(b'<meta name="skin" content="afterglow">'), 1)
        self.assertEqual(body.count(META), 1)
        head = body.split(b'</head>')[0]
        links = re.findall(rb'<link rel="stylesheet"[^>]*>', head)
        self.assertIn(CSS, links[-1])
        self.assertIn(b'afterglow.css', links[-2])

    def test_skin_cache_key_moved_with_skin_js(self):
        self.assertEqual(server.SKIN_CSS_VERSION, '10')
        self.assertIn("'brand'", (WEB / 'js' / 'afterglow' / 'skin.js').read_text())

    def test_landing_header_swap(self):
        out = brand.landing_page(LANDING)
        self.assertNotEqual(out, LANDING)
        self.assertIn(b'data-brand="opencorner"', out)
        self.assertEqual(out.count(b'<header class="top obx-top">'), 1)
        self.assertNotIn(b'<header class="top">', out)
        self.assertEqual(out.count(b'class="obx-menu"'), 1)
        for href in (b'href="../#workbench" data-ag="editor"', b'href="../#signin" data-ag="signin"'):
            self.assertIn(href, out)
        for sec in (b'#views', b'#run', b'#examples', b'#boards', b'#faq'):
            self.assertIn(b'<a href="' + sec + b'">', out)
        self.assertNotIn(b'btn-p" href="../#workbench" data-ag="editor">Open the lab</a>\n</header>', out)
        self.assertIn(b'lockup-dark.svg', out)
        self.assertNotIn(b'data:image/svg+xml', out.split(b'</head>')[0])  # the old inline icon is replaced
        self.assertIn(b'../css/brand.css', out)
        # the hero buttons keep their markup (CSS restyles them)
        self.assertIn(b'class="btn btn-p" href="../#workbench"', out)
        # idempotent, and a page without the anchors comes back unchanged
        self.assertEqual(brand.landing_page(out), out)
        self.assertEqual(brand.landing_page(b'<html><head></head><body></body></html>'), b'<html><head></head><body></body></html>')

    def test_assets_exist(self):
        for name in ('favicon.svg', 'favicon-16.png', 'favicon-32.png', 'favicon-64.png', 'apple-touch-icon.png', 'lockup-dark.svg', 'mark.svg'):
            self.assertTrue((WEB / 'img' / 'brand' / name).stat().st_size > 100, name)

    def test_routes(self):
        try:
            from fastapi.testclient import TestClient
        except Exception:  # pragma: no cover - httpx missing
            self.skipTest('TestClient needs httpx')
        client = TestClient(server.app)
        os.environ['SIM_THEME'] = 'afterglow'
        r = client.get('/afterglow/index.html')
        self.assertEqual(r.content, LANDING)  # brand off: the file
        os.environ['SIM_BRAND'] = 'opencorner'
        r = client.get('/afterglow/index.html')
        self.assertEqual(r.status_code, 200)
        self.assertIn(b'obx-top', r.content)
        r = client.get('/afterglow/')
        self.assertIn(b'obx-top', r.content)
        r = client.get('/afterglow/index.html?brand=0')
        self.assertEqual(r.content, LANDING)  # ?brand=0: the old header, byte for byte
        self.assertEqual(client.get('/afterglow/landing.css').status_code, 200)
        self.assertEqual(client.get('/css/brand.css').status_code, 200)
        self.assertEqual(client.get('/img/brand/favicon.svg').status_code, 200)
        r = client.get('/')
        self.assertIn(META, r.content)
        os.environ.pop('SIM_THEME', None)
        self.assertEqual(client.get('/afterglow/index.html').status_code, 404)  # no skin, no landing


if __name__ == '__main__':
    unittest.main()
