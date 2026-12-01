"""SIM_PICO defaults on and leaves index.html unchanged. 0, false, no, or off injects one off meta tag."""
import os
import sys
import unittest
from pathlib import Path

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
os.environ.pop('SIM_PICO', None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import server

WEB = Path(__file__).resolve().parents[1]
PAGE = (WEB / 'index.html').read_bytes()
OFF = b'<meta name="pico" content="0">'


class PicoFlagTests(unittest.TestCase):
    def tearDown(self):
        os.environ.pop('SIM_PICO', None)

    def test_default_is_on_and_the_file_is_unchanged(self):
        self.assertTrue(server.pico_enabled())
        self.assertTrue(server.pico_enabled({}))
        body, plain = server.lab_page()
        self.assertTrue(plain)
        self.assertEqual(body, PAGE)
        self.assertNotIn(b'<meta name="pico"', body)

    def test_kill_switch_injects_one_off_tag(self):
        for value in ('0', 'false', 'no', 'off', 'FALSE'):
            os.environ['SIM_PICO'] = value
            self.assertFalse(server.pico_enabled(), value)
            body, plain = server.lab_page()
            self.assertFalse(plain, value)
            self.assertEqual(body.count(OFF), 1, value)
            self.assertIn(b'<head>\n' + OFF, body)
            self.assertNotIn(b'name="pico" content="1"', body)

    def test_on_values_leave_the_file(self):
        for value in ('', '1', 'true', 'TRUE', 'yes', 'on', '2'):
            os.environ['SIM_PICO'] = value
            self.assertTrue(server.pico_enabled(), value)
            body, plain = server.lab_page()
            self.assertTrue(plain, value)
            self.assertEqual(body, PAGE)
            self.assertNotIn(b'<meta name="pico"', body)


if __name__ == '__main__':
    unittest.main()
