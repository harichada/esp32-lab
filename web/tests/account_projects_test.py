"""Account projects: archive in place of delete, restore, delete for good, copy and zip.

The module under test works on an open database and a user id; signing in and the
request checks live in server/auth.py and are tested in auth_test.py.
"""
import io
import json
import sqlite3
import sys
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import accountprojects as ap  # noqa: E402

DAY = 86400


def fresh():
    conn = sqlite3.connect(':memory:', isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute(
        'CREATE TABLE owned_projects ('
        'user_id INTEGER NOT NULL, project_id TEXT NOT NULL, name TEXT NOT NULL, '
        'body TEXT NOT NULL, body_hash TEXT NOT NULL, updated INTEGER NOT NULL, '
        'PRIMARY KEY (user_id, project_id))'
    )
    conn.execute(
        'CREATE TABLE imports ('
        'user_id INTEGER NOT NULL, local_id TEXT NOT NULL, body_hash TEXT NOT NULL, '
        'project_id TEXT NOT NULL, PRIMARY KEY (user_id, local_id, body_hash))'
    )
    ap.migrate(conn)
    return conn


def add(conn, user, pid, name='Lamp', updated=100, parts=None):
    body = json.dumps({'name': name, 'parts': parts if parts is not None else [{'type': 'esp32'}], 'wires': []})
    conn.execute(
        'INSERT INTO owned_projects (user_id, project_id, name, body, body_hash, updated) VALUES (?,?,?,?,?,?)',
        (user, pid, name, body, 'h-' + pid, updated),
    )
    conn.execute('INSERT INTO imports (user_id, local_id, body_hash, project_id) VALUES (?,?,?,?)', (user, pid, 'h-' + pid, pid))


def ids(rows):
    return [r['id'] for r in rows]


class Migration(unittest.TestCase):
    def test_adds_the_archive_column_once_and_keeps_rows(self):
        conn = sqlite3.connect(':memory:', isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute('CREATE TABLE owned_projects (user_id INTEGER NOT NULL, project_id TEXT NOT NULL, name TEXT NOT NULL, '
                     'body TEXT NOT NULL, body_hash TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (user_id, project_id))')
        conn.execute("INSERT INTO owned_projects VALUES (1,'a','A','{}','h',5)")
        ap.migrate(conn)
        ap.migrate(conn)
        cols = [r['name'] for r in conn.execute('PRAGMA table_info(owned_projects)')]
        self.assertEqual(cols.count('archived'), 1)
        row = conn.execute('SELECT * FROM owned_projects').fetchone()
        self.assertEqual((row['project_id'], row['archived']), ('a', None))


class Listing(unittest.TestCase):
    def test_live_and_archived_lists_are_separate_and_only_this_user(self):
        conn = fresh()
        add(conn, 1, 'a', updated=10); add(conn, 1, 'b', updated=30); add(conn, 1, 'c', updated=20); add(conn, 2, 'z')
        ap.archive(conn, 1, ['c'], now=1000)
        live = ap.listing(conn, 1, now=1000)
        self.assertEqual(ids(live['projects']), ['b', 'a'])
        self.assertEqual(live['total'], 2)
        self.assertNotIn('proj', live['projects'][0])
        kept = ap.listing(conn, 1, archived=True, now=1000 + DAY)
        self.assertEqual(ids(kept['projects']), ['c'])
        self.assertEqual(kept['projects'][0]['archived'], 1000)
        self.assertEqual(kept['projects'][0]['days_left'], 29)

    def test_bodies_come_in_pages(self):
        conn = fresh()
        for n in range(5):
            add(conn, 1, 'p%d' % n, name='P%d' % n, updated=n)
        page = ap.listing(conn, 1, bodies=True, offset=1, limit=2, now=1)
        self.assertEqual(ids(page['projects']), ['p3', 'p2'])
        self.assertEqual(page['total'], 5)
        self.assertEqual(page['projects'][0]['proj']['name'], 'P3')
        self.assertEqual(page['projects'][0]['proj']['id'], 'p3')
        self.assertEqual(len(ap.listing(conn, 1, bodies=True, limit=9999, now=1)['projects']), 5)
        self.assertLessEqual(ap.BODIES_PAGE, 24)
        for bad in (-1, 'x', None, 1.5):
            self.assertEqual(ids(ap.listing(conn, 1, bodies=True, offset=bad, limit=bad, now=1)['projects'])[:1], ['p4'])

    def test_a_damaged_body_is_listed_without_a_picture(self):
        conn = fresh()
        add(conn, 1, 'a')
        conn.execute("UPDATE owned_projects SET body = 'not json' WHERE project_id = 'a'")
        row = ap.listing(conn, 1, bodies=True, now=1)['projects'][0]
        self.assertEqual(row['id'], 'a')
        self.assertIsNone(row['proj'])

    def test_listing_removes_what_has_been_archived_30_days(self):
        conn = fresh()
        add(conn, 1, 'old'); add(conn, 1, 'new'); add(conn, 2, 'other')
        ap.archive(conn, 1, ['old'], now=0)
        ap.archive(conn, 1, ['new'], now=10 * DAY)
        ap.archive(conn, 2, ['other'], now=0)
        self.assertEqual(ids(ap.listing(conn, 1, archived=True, now=30 * DAY - 1)['projects']), ['new', 'old'])
        self.assertEqual(ids(ap.listing(conn, 1, archived=True, now=30 * DAY)['projects']), ['new'])
        self.assertIsNone(conn.execute("SELECT 1 FROM imports WHERE project_id = 'old'").fetchone())
        self.assertIsNotNone(conn.execute("SELECT 1 FROM owned_projects WHERE user_id = 2 AND project_id = 'other'").fetchone(),
                             "another user's archive is cleaned when they list, not now")


class Archive(unittest.TestCase):
    def test_archive_restore_and_delete_for_good(self):
        conn = fresh()
        add(conn, 1, 'a'); add(conn, 1, 'b'); add(conn, 2, 'a')
        out = ap.archive(conn, 1, ['a', 'a', 'nope', 7, 'b'], now=50)
        self.assertEqual(out, {'archived': ['a', 'b'], 'dropped': [], 'skipped': [], 'would_drop': []})
        self.assertEqual(ap.archive(conn, 1, ['a'], now=99)['archived'], [], 'already archived keeps its date')
        self.assertEqual(ap.listing(conn, 1, archived=True, now=60)['projects'][0]['archived'], 50)
        self.assertEqual(ids(ap.listing(conn, 2, now=60)['projects']), ['a'], "another user's project with the same id is untouched")
        self.assertEqual(ap.restore(conn, 1, ['a', 'nope'], now=60), ['a'])
        self.assertEqual(ids(ap.listing(conn, 1, now=60)['projects']), ['a'])
        self.assertEqual(ap.purge(conn, 1, ['a', 'b']), ['b'], 'a live project is never deleted for good')
        self.assertEqual(ids(ap.listing(conn, 1, now=60)['projects']), ['a'])
        self.assertIsNone(conn.execute("SELECT 1 FROM imports WHERE user_id = 1 AND project_id = 'b'").fetchone())
        self.assertIsNotNone(conn.execute("SELECT 1 FROM imports WHERE user_id = 2 AND project_id = 'a'").fetchone())

    def test_a_full_archive_asks_before_it_drops_and_never_drops_what_it_just_took(self):
        conn = fresh()
        for n in range(ap.ARCHIVE_MAX + 2):
            add(conn, 1, 'p%02d' % n, name='P%02d' % n)
        first = ['p%02d' % n for n in range(ap.ARCHIVE_MAX)]
        ap.archive(conn, 1, first[:1], now=10)
        ap.archive(conn, 1, first[1:], now=5000)
        last = ['p%02d' % ap.ARCHIVE_MAX, 'p%02d' % (ap.ARCHIVE_MAX + 1)]
        asked = ap.archive(conn, 1, last, now=20)     # a clock that went backwards
        self.assertEqual(asked['archived'], [])
        self.assertEqual([d['id'] for d in asked['would_drop']], ['p00', 'p01'])
        self.assertEqual(asked['would_drop'][0]['name'], 'P00')
        self.assertEqual(len(ap.listing(conn, 1, now=20)['projects']), 2, 'nothing changed without a yes')
        done = ap.archive(conn, 1, last, now=20, confirm=True)
        self.assertEqual(done['archived'], last)
        self.assertEqual(done['dropped'], ['p00', 'p01'])
        kept = ids(ap.listing(conn, 1, archived=True, now=20)['projects'])
        self.assertEqual(len(kept), ap.ARCHIVE_MAX)
        self.assertTrue(set(last) <= set(kept))

    def test_more_than_the_limit_at_once_leaves_the_rest_live(self):
        conn = fresh()
        many = ['p%02d' % n for n in range(ap.ARCHIVE_MAX + 5)]
        for pid in many:
            add(conn, 1, pid)
        out = ap.archive(conn, 1, many, now=1, confirm=True)
        self.assertEqual(len(out['archived']), ap.ARCHIVE_MAX)
        self.assertEqual(len(out['skipped']), 5)
        self.assertEqual(out['dropped'], [])
        self.assertEqual(len(ap.listing(conn, 1, now=1)['projects']), 5)


class Copy(unittest.TestCase):
    def test_copies_get_new_ids_and_unique_names(self):
        conn = fresh()
        add(conn, 1, 'a', name='Lamp'); add(conn, 1, 'b', name='Lamp (copy)'); add(conn, 1, 'gone', name='Gone')
        ap.archive(conn, 1, ['gone'], now=1)
        out = ap.copy(conn, 1, ['a', 'b', 'gone', 'nope'], now=500, project_max=10, project_cap=100_000)
        self.assertEqual([c['name'] for c in out['copied']], ['Lamp (copy 2)', 'Lamp (copy 3)'])
        self.assertEqual(out['rejected'], 0)
        new = out['copied'][0]['id']
        self.assertRegex(new, r'^[A-Za-z0-9_-]{1,40}$')
        self.assertNotIn(new, ('a', 'b'))
        row = conn.execute('SELECT * FROM owned_projects WHERE user_id = 1 AND project_id = ?', (new,)).fetchone()
        self.assertEqual((row['name'], row['updated'], row['archived']), ('Lamp (copy 2)', 500, None))
        self.assertEqual(json.loads(row['body'])['parts'], [{'type': 'esp32'}])
        self.assertEqual(json.loads(row['body'])['name'], 'Lamp (copy 2)')

    def test_a_full_account_takes_no_more_copies(self):
        conn = fresh()
        add(conn, 1, 'a'); add(conn, 1, 'b')
        out = ap.copy(conn, 1, ['a', 'b'], now=1, project_max=3, project_cap=100_000)
        self.assertEqual(len(out['copied']), 1)
        self.assertEqual(out['rejected'], 1)


class ReviewFixes(unittest.TestCase):
    def test_a_failed_save_leaves_the_connection_usable(self):
        class Failing:
            """A connection whose COMMIT fails once, the way a full disk would."""
            def __init__(self, real):
                self.real, self.fail = real, True

            def execute(self, sql, *args):
                if sql == 'COMMIT' and self.fail:
                    self.fail = False
                    raise sqlite3.OperationalError('disk I/O error')
                return self.real.execute(sql, *args)

            @property
            def in_transaction(self):
                return self.real.in_transaction
        conn = fresh()
        add(conn, 1, 'a'); add(conn, 1, 'b')
        broken = Failing(conn)
        with self.assertRaises(sqlite3.OperationalError):
            ap.archive(broken, 1, ['a'], now=5)
        self.assertFalse(conn.in_transaction, 'the failed change was rolled back, not left open')
        self.assertEqual(sorted(ids(ap.listing(conn, 1, now=5)['projects'])), ['a', 'b'])
        self.assertEqual(ap.listing(conn, 1, archived=True, now=5)['projects'], [])
        self.assertEqual(ap.archive(conn, 1, ['a'], now=6)['archived'], ['a'], 'the next change works')

    def test_a_change_that_fails_half_way_changes_nothing(self):
        conn = fresh()
        add(conn, 1, 'a'); add(conn, 1, 'b')
        conn.execute("CREATE TRIGGER boom BEFORE UPDATE ON owned_projects WHEN NEW.project_id = 'b' "
                     "BEGIN SELECT RAISE(ABORT, 'boom'); END")
        with self.assertRaises(sqlite3.Error):
            ap.archive(conn, 1, ['a', 'b'], now=5)
        self.assertFalse(conn.in_transaction)
        self.assertEqual(ap.listing(conn, 1, archived=True, now=5)['projects'], [])

    def test_migrating_twice_at_once_is_harmless(self):
        class Racing:
            """Reports the column as missing, as a second server starting at the same moment would see."""
            def __init__(self, real):
                self.real, self.lied = real, False

            def execute(self, sql, *args):
                if sql.startswith('PRAGMA') and not self.lied:
                    self.lied = True
                    return [(0, 'user_id')]
                return self.real.execute(sql, *args)
        conn = fresh()
        ap.migrate(Racing(conn))
        self.assertEqual([r['name'] for r in conn.execute('PRAGMA table_info(owned_projects)')].count('archived'), 1)

    def test_the_sweep_clears_expired_projects_of_every_account(self):
        conn = fresh()
        add(conn, 1, 'old'); add(conn, 1, 'live'); add(conn, 2, 'old'); add(conn, 2, 'recent')
        ap.archive(conn, 1, ['old'], now=0); ap.archive(conn, 2, ['old'], now=0); ap.archive(conn, 2, ['recent'], now=20 * DAY)
        self.assertEqual(ap.purge_expired_all(conn, now=31 * DAY), 2)
        self.assertEqual(ap.purge_expired_all(conn, now=31 * DAY), 0)
        left = sorted((r['user_id'], r['project_id']) for r in conn.execute('SELECT user_id, project_id FROM owned_projects'))
        self.assertEqual(left, [(1, 'live'), (2, 'recent')])
        self.assertEqual(conn.execute("SELECT COUNT(*) FROM imports WHERE project_id = 'old'").fetchone()[0], 0)

    def test_every_list_carries_both_counts(self):
        conn = fresh()
        add(conn, 1, 'a'); add(conn, 1, 'b'); add(conn, 1, 'c'); add(conn, 2, 'z')
        ap.archive(conn, 1, ['c'], now=1)
        for archived in (False, True):
            got = ap.listing(conn, 1, archived=archived, now=2)
            self.assertEqual((got['live_total'], got['archived_total']), (2, 1))
        self.assertEqual(ap.totals(conn, 1, now=2), {'live_total': 2, 'archived_total': 1})

    def test_a_list_still_answers_when_the_clean_up_cannot_run(self):
        conn = fresh()
        add(conn, 1, 'a'); add(conn, 1, 'old')
        ap.archive(conn, 1, ['old'], now=0)
        conn.execute("CREATE TRIGGER nodel BEFORE DELETE ON owned_projects BEGIN SELECT RAISE(ABORT, 'locked'); END")
        got = ap.listing(conn, 1, now=40 * DAY)
        self.assertEqual(ids(got['projects']), ['a'])
        self.assertEqual(ap.listing(conn, 1, archived=True, now=40 * DAY)['projects'], [], 'an expired project is not shown even before it is removed')
        self.assertIsNone(ap.zip_bytes(conn, 1, ['old'], now=40 * DAY), 'nor downloadable')
        self.assertEqual(ap.restore(conn, 1, ['old'], now=40 * DAY), [], 'nor restorable')
        self.assertTrue(ap.is_expired(0, 30 * DAY))
        self.assertFalse(ap.is_expired(0, 30 * DAY - 1))
        self.assertFalse(ap.is_expired(None, 30 * DAY))

    def test_a_copy_drops_what_marks_an_example_and_says_where_it_came_from(self):
        conn = fresh()
        body = {'name': 'Blink', 'parts': [], 'wires': [], 'example': 'blink', 'readOnly': True, 'draftId': 'd1', 'schLayout': 'x', 'code': 'void setup(){}'}
        conn.execute("INSERT INTO owned_projects (user_id, project_id, name, body, body_hash, updated) VALUES (1,'a','Blink',?,'h',1)", (json.dumps(body),))
        add(conn, 1, 'b', name='Mine')
        out = ap.copy(conn, 1, ['a', 'b'], now=9, project_max=10, project_cap=100_000)
        first, second = out['copied']
        self.assertEqual(first['updated'], 9)
        for gone in ('example', 'readOnly', 'draftId', 'schLayout'):
            self.assertNotIn(gone, first['proj'])
        self.assertEqual((first['proj']['copiedFrom'], first['proj']['code'], first['proj']['id']), ('blink', 'void setup(){}', first['id']))
        self.assertEqual(second['proj']['copiedFrom'], 'b')
        again = ap.copy(conn, 1, [second['id']], now=9, project_max=10, project_cap=100_000)
        self.assertEqual(again['copied'][0]['proj']['copiedFrom'], 'b', 'a copy of a copy still names the first project')

    def test_copy_names(self):
        self.assertEqual(ap._copy_name('A' * 60 + ' (copy 12)', set()), 'A' * 60 + ' (copy)')
        self.assertEqual(ap._copy_name('(copy)', set()), 'Project (copy)')
        self.assertEqual(ap._copy_name('', set()), 'Project (copy)')
        long = ap._copy_name('B' * 80, {'B' * 68 + ' (copy)'})
        self.assertEqual(long, 'B' * 68 + ' (copy 2)')
        self.assertLessEqual(len(long), 80)

    def test_a_copy_too_large_or_damaged_is_counted_not_stored(self):
        conn = fresh()
        add(conn, 1, 'a'); add(conn, 1, 'bad')
        conn.execute("UPDATE owned_projects SET body = 'not json' WHERE project_id = 'bad'")
        out = ap.copy(conn, 1, ['a', 'bad'], now=1, project_max=10, project_cap=20)
        self.assertEqual((out['copied'], out['rejected']), ([], 2))

    def test_deleting_for_good_never_takes_a_project_restored_meanwhile(self):
        conn = fresh()
        add(conn, 1, 'a')
        ap._forget(conn, 1, ['a'])
        self.assertEqual(ids(ap.listing(conn, 1, now=1)['projects']), ['a'])
        self.assertIsNotNone(conn.execute("SELECT 1 FROM imports WHERE project_id = 'a'").fetchone())

    def test_zip_skips_a_damaged_project_and_survives_an_old_clock(self):
        conn = fresh()
        add(conn, 1, 'a', name='Lamp'); add(conn, 1, 'bad', name='Bad')
        conn.execute("UPDATE owned_projects SET body = '[]' WHERE project_id = 'bad'")
        items = ap.zip_items(conn, 1, ['bad', 'a'])
        self.assertEqual([proj['id'] for _name, proj in items], ['a'])
        with zipfile.ZipFile(io.BytesIO(ap.build_zip(items, now=0))) as z:
            self.assertEqual(z.namelist(), ['Lamp.json'])
            self.assertGreaterEqual(z.infolist()[0].date_time[0], 1980)
        self.assertIsNone(ap.build_zip([]))


class Zip(unittest.TestCase):
    def test_file_names_are_safe_and_never_repeat(self):
        self.assertEqual(
            ap.file_names(['My project', 'My project', 'a/b\\c:d', '', '..', 'my PROJECT', 'CON', '-rf', 'x' * 200, None, 'Wetter °']),
            ['My_project.json', 'My_project-2.json', 'a_b_c_d.json', 'project.json', 'project-2.json', 'my_PROJECT-3.json',
             'CON_.json', 'rf.json', 'x' * 80 + '.json', 'project-3.json', 'Wetter_.json'],
        )

    def test_zip_holds_the_chosen_projects_of_this_user(self):
        conn = fresh()
        add(conn, 1, 'a', name='Lamp'); add(conn, 1, 'b', name='Lamp'); add(conn, 1, 'c', name='Other'); add(conn, 2, 'z', name='Theirs')
        raw = ap.zip_bytes(conn, 1, ['a', 'b', 'z', 'nope'])
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(z.namelist(), ['Lamp.json', 'Lamp-2.json'])
            first = json.loads(z.read('Lamp.json'))
        self.assertEqual((first['id'], first['name'], first['parts']), ('a', 'Lamp', [{'type': 'esp32'}]))
        self.assertIsNone(ap.zip_bytes(conn, 1, ['z', 'nope']), 'nothing of this user: no file')

    def test_ids_are_checked_and_capped(self):
        self.assertEqual(ap.clean_ids(['a', 'a', '../x', 5, None, 'b' * 41, 'ok-_1']), ['a', 'ok-_1'])
        self.assertIsNone(ap.clean_ids('abc'))
        self.assertIsNone(ap.clean_ids(['a'] * 0 + ['p%d' % n for n in range(ap.ACTION_BATCH + 1)]))
        self.assertEqual(len(ap.clean_ids(['p%d' % n for n in range(ap.ACTION_BATCH)])), ap.ACTION_BATCH)


if __name__ == '__main__':
    unittest.main()
