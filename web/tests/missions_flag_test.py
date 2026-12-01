"""SIM_MISSIONS defaults off and leaves index.html unchanged. 1, true, yes, or on injects one meta tag."""
import os
import sys
import unittest
from pathlib import Path

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
os.environ.pop('SIM_MISSIONS', None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import server

WEB = Path(__file__).resolve().parents[1]
PAGE = (WEB / 'index.html').read_bytes()
ON = b'<meta name="missions" content="1">'


class MissionsFlagTests(unittest.TestCase):
    def tearDown(self):
        os.environ.pop('SIM_MISSIONS', None)

    def test_default_is_off_and_the_file_is_unchanged(self):
        self.assertFalse(server.missions_enabled())
        self.assertFalse(server.missions_enabled({}))
        body, plain = server.lab_page()
        self.assertTrue(plain)
        self.assertEqual(body, PAGE)
        self.assertNotIn(b'<meta name="missions"', body)

    def test_on_injects_one_tag(self):
        for value in ('1', 'true', 'yes', 'on', 'TRUE'):
            os.environ['SIM_MISSIONS'] = value
            self.assertTrue(server.missions_enabled(), value)
            body, plain = server.lab_page()
            self.assertFalse(plain, value)
            self.assertEqual(body.count(ON), 1, value)
            self.assertIn(b'<head>\n' + ON, body)

    def test_other_values_leave_the_file(self):
        for value in ('', '0', 'false', 'no', 'off', '2'):
            os.environ['SIM_MISSIONS'] = value
            self.assertFalse(server.missions_enabled(), value)
            body, plain = server.lab_page()
            self.assertTrue(plain, value)
            self.assertEqual(body, PAGE)
            self.assertNotIn(b'<meta name="missions"', body)


if __name__ == '__main__':
    unittest.main()
