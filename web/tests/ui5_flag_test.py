"""Blueprint Paper defaults off. SIM_UI5 on adds one meta tag. Sub-flags only ride along with it."""
import os
import sys
import unittest
from pathlib import Path

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
for _name in (
    'SIM_UI5', 'SIM_UI5_3D', 'SIM_UI5_LEARN', 'SIM_UI5_LIB', 'SIM_UI5_PREFLIGHT',
    'SIM_UI5_VERIFY', 'SIM_UI5_PROGRESS', 'SIM_UI5_EXPORT', 'SIM_CLEAN_PATHS',
):
    os.environ.pop(_name, None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import server

WEB = Path(__file__).resolve().parents[1]
PAGE = (WEB / 'index.html').read_bytes()
META = b'<meta name="ui5" content="1">'
SUBS = (
    ('SIM_UI5_3D', b'<meta name="ui5-3d" content="1">'),
    ('SIM_UI5_LEARN', b'<meta name="ui5-learn" content="1">'),
    ('SIM_UI5_LIB', b'<meta name="ui5-lib" content="1">'),
    ('SIM_UI5_PREFLIGHT', b'<meta name="ui5-preflight" content="1">'),
    ('SIM_UI5_VERIFY', b'<meta name="ui5-verify" content="1">'),
    ('SIM_UI5_PROGRESS', b'<meta name="ui5-progress" content="1">'),
    ('SIM_UI5_EXPORT', b'<meta name="ui5-export" content="1">'),
)


class Ui5FlagTests(unittest.TestCase):
    def tearDown(self):
        for name, _meta in (('SIM_UI5', b''),) + SUBS:
            os.environ.pop(name, None)
        os.environ.pop('SIM_CLEAN_PATHS', None)

    def test_default_is_the_file(self):
        self.assertFalse(server._ui5_on())
        body, plain = server.lab_page()
        self.assertTrue(plain)
        self.assertEqual(body, PAGE)
        self.assertNotIn(META, body)

    def test_off_values_leave_the_file(self):
        for value in ('', '0', 'false', 'no', 'off', '5'):
            os.environ['SIM_UI5'] = value
            body, plain = server.lab_page()
            self.assertTrue(plain, value)
            self.assertEqual(body, PAGE)
            self.assertNotIn(META, body)

    def test_on_values_inject_one_meta(self):
        for value in ('1', 'true', 'TRUE', 'yes', 'on'):
            os.environ['SIM_UI5'] = value
            body, plain = server.lab_page()
            self.assertFalse(plain, value)
            self.assertEqual(body.count(META), 1)
            self.assertIn(b'<head>\n' + META, body)
            for _name, meta in SUBS:
                self.assertNotIn(meta, body)

    def test_sub_flags_stay_off_without_ui5(self):
        os.environ.pop('SIM_UI5', None)
        for name, meta in SUBS:
            os.environ[name] = '1'
        body, plain = server.lab_page()
        self.assertTrue(plain)
        self.assertEqual(body, PAGE)
        for _name, meta in SUBS:
            self.assertNotIn(meta, body)

    def test_sub_flags_inject_only_while_ui5_is_on(self):
        os.environ['SIM_UI5'] = '1'
        os.environ['SIM_UI5_3D'] = '1'
        os.environ['SIM_UI5_EXPORT'] = 'yes'
        os.environ['SIM_UI5_LEARN'] = '0'
        body, plain = server.lab_page()
        self.assertFalse(plain)
        self.assertEqual(body.count(META), 1)
        self.assertIn(b'<meta name="ui5-3d" content="1">', body)
        self.assertIn(b'<meta name="ui5-export" content="1">', body)
        self.assertNotIn(b'<meta name="ui5-learn"', body)
        self.assertNotIn(b'<meta name="ui5-lib"', body)


if __name__ == '__main__':
    unittest.main()
