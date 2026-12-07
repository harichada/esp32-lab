"""Lessons/comparison are opt-in; the removed quiz flag is ignored."""
import os
import sys
import unittest
from pathlib import Path

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
for name in ('SIM_MISSIONS', 'SIM_LESSONS', 'SIM_QUIZ', 'SIM_COMPARE'):
    os.environ.pop(name, None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import server

WEB = Path(__file__).resolve().parents[1]
PAGE = (WEB / 'index.html').read_bytes()
FLAGS = (
    ('SIM_LESSONS', 'lessons', b'<meta name="lessons" content="1">', server.lessons_enabled),
    ('SIM_COMPARE', 'compare', b'<meta name="compare" content="1">', server.compare_enabled),
)


class LearnFlagTests(unittest.TestCase):
    def tearDown(self):
        for name, _meta, _tag, _fn in FLAGS:
            os.environ.pop(name, None)
        os.environ.pop('SIM_MISSIONS', None)
        os.environ.pop('SIM_QUIZ', None)

    def test_removed_quiz_flag_is_ignored(self):
        os.environ['SIM_QUIZ'] = '1'
        body, plain = server.lab_page()
        self.assertTrue(plain)
        self.assertEqual(body, PAGE)
        self.assertNotIn(b'<meta name="quiz"', body)

    def test_default_is_off_and_the_file_is_unchanged(self):
        for _name, _meta, tag, fn in FLAGS:
            self.assertFalse(fn())
            self.assertFalse(fn({}))
        body, plain = server.lab_page()
        self.assertTrue(plain)
        self.assertEqual(body, PAGE)
        for _name, _meta, tag, _fn in FLAGS:
            self.assertNotIn(tag, body)

    def test_each_flag_injects_only_its_tag(self):
        for name, _meta, tag, fn in FLAGS:
            for value in ('1', 'true', 'yes', 'on', 'TRUE'):
                os.environ[name] = value
                self.assertTrue(fn(), name + '=' + value)
                body, plain = server.lab_page()
                self.assertFalse(plain, name)
                self.assertEqual(body.count(tag), 1, name + '=' + value)
                self.assertIn(b'<head>\n' + tag, body)
                for _other, _m, other, _f in FLAGS:
                    if other != tag:
                        self.assertNotIn(other, body)
                self.assertNotIn(b'<meta name="missions"', body)
            os.environ.pop(name, None)

    def test_other_values_leave_the_file(self):
        for name, _meta, tag, fn in FLAGS:
            for value in ('', '0', 'false', 'no', 'off', '2'):
                os.environ[name] = value
                self.assertFalse(fn(), name + '=' + value)
                body, plain = server.lab_page()
                self.assertTrue(plain, value)
                self.assertEqual(body, PAGE)
                self.assertNotIn(tag, body)
            os.environ.pop(name, None)


if __name__ == '__main__':
    unittest.main()
