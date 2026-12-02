"""The shared server copy is off unless SIM_PUBLIC_PROJECTS says otherwise, and one address cannot hold every run slot."""
import os, sys, tempfile, time, unittest
from pathlib import Path

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
os.environ.setdefault('SIM_ACCESS_TOKEN', '')
for _name in ('SIM_TOKEN', 'SIM_PUBLIC_PROJECTS', 'SIM_MAX_RUNS_PER_IP'):
    os.environ.pop(_name, None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import accesslimits


class S:
    """A stand-in for a run session: only the fields the limit reads."""
    def __init__(self, ip, attached=True, detached_at=0.0, done=False, soft=False):
        self.ip = ip; self.ws = object() if attached else None; self.detached_at = detached_at; self.done = done; self.soft = soft
    def __repr__(self):
        return 'S(%s,%s,%s)' % (self.ip, 'on' if self.ws else 'off', self.detached_at)


class PublicProjectsFlag(unittest.TestCase):
    def test_off_unless_plainly_on(self):
        self.assertFalse(accesslimits.public_projects_enabled({}))
        for value in ('0', '', 'off', 'no', 'false', 'maybe', '2'):
            self.assertFalse(accesslimits.public_projects_enabled({'SIM_PUBLIC_PROJECTS': value}), value)
        for value in ('1', 'true', 'YES', ' on '):
            self.assertTrue(accesslimits.public_projects_enabled({'SIM_PUBLIC_PROJECTS': value}), value)


class PerAddressCap(unittest.TestCase):
    def test_default_leaves_one_slot_for_somebody_else(self):
        self.assertEqual(accesslimits.per_ip_cap(4, {}), 3)
        self.assertEqual(accesslimits.per_ip_cap(6, {}), 5)
        self.assertEqual(accesslimits.per_ip_cap(1, {}), 1)     # never zero by default
        self.assertEqual(accesslimits.per_ip_cap(2, {}), 1)

    def test_the_setting_wins_and_nonsense_falls_back(self):
        self.assertEqual(accesslimits.per_ip_cap(4, {'SIM_MAX_RUNS_PER_IP': '1'}), 1)
        self.assertEqual(accesslimits.per_ip_cap(4, {'SIM_MAX_RUNS_PER_IP': '0'}), 0)   # 0 turns the limit off
        self.assertEqual(accesslimits.per_ip_cap(4, {'SIM_MAX_RUNS_PER_IP': ' 2 '}), 2)
        for bad in ('-1', 'two', '1.5', ''):
            self.assertEqual(accesslimits.per_ip_cap(4, {'SIM_MAX_RUNS_PER_IP': bad}), 3, bad)

    def test_only_live_sessions_of_that_address_count(self):
        sessions = [S('a'), S('a', done=True), S('b'), S('a', attached=False), S(None)]
        self.assertEqual(len(accesslimits.held_by(sessions, 'a')), 2)
        self.assertEqual(len(accesslimits.held_by(sessions, 'b')), 1)
        self.assertEqual(accesslimits.held_by(sessions, 'c'), [])
        self.assertFalse(accesslimits.over_cap(sessions, 'a', 3))
        self.assertTrue(accesslimits.over_cap(sessions, 'a', 2))
        self.assertFalse(accesslimits.over_cap(sessions, 'b', 2))
        self.assertFalse(accesslimits.over_cap(sessions, 'a', 0))      # limit off
        self.assertFalse(accesslimits.over_cap(sessions, '', 1))       # no address, no claim

    def test_abandoned_runs_of_the_same_address_are_ended_first_oldest_first(self):
        old, newer, live = S('a', attached=False, detached_at=5.0), S('a', attached=False, detached_at=9.0), S('a')
        other = S('b', attached=False, detached_at=1.0)
        sessions = [live, newer, other, old]
        ev = lambda cap, now=100.0, age=30.0: accesslimits.to_evict(sessions, 'a', cap, now, age)
        self.assertEqual(ev(3), [old])
        self.assertEqual(ev(2), [old, newer])
        self.assertEqual(ev(1), [old, newer])     # the attached run is never ended for this
        self.assertEqual(ev(4), [])                # room already
        self.assertEqual(ev(0), [])
        self.assertNotIn(other, ev(1))            # never another address's run

    def test_a_run_that_only_just_lost_its_connection_is_not_ended(self):
        blip, gone, leaving = S('a', attached=False, detached_at=95.0), S('a', attached=False, detached_at=10.0), S('a', attached=False, detached_at=99.0, soft=True)
        sessions = [blip, gone, leaving]
        self.assertEqual(accesslimits.to_evict(sessions, 'a', 1, 100.0, 30.0), [gone, leaving])   # the page said it was leaving: soft
        self.assertEqual(accesslimits.to_evict([blip], 'a', 1, 100.0, 30.0), [])
        self.assertEqual(accesslimits.to_evict([blip], 'a', 1, 126.0, 30.0), [blip])
        self.assertEqual(accesslimits.own_evict_after({}), 30.0)
        self.assertEqual(accesslimits.own_evict_after({'SIM_EVICT_SAME_IP_AFTER': '5'}), 5.0)
        for bad in ('soon', '-1'):
            self.assertEqual(accesslimits.own_evict_after({'SIM_EVICT_SAME_IP_AFTER': bad}), 30.0)

    def test_the_counting_key_for_an_address(self):
        b = accesslimits.bucket
        self.assertEqual(b('203.0.113.9'), '203.0.113.9')
        self.assertEqual(b('::ffff:203.0.113.9'), '203.0.113.9')                      # IPv4 written as IPv6
        self.assertEqual(b('2001:db8:1:2:aaaa:bbbb:cccc:1'), '2001:db8:1:2::/64')      # one subscriber, one /64
        self.assertEqual(b('2001:db8:1:2::9'), b('2001:db8:1:2:ffff::1'))
        self.assertNotEqual(b('2001:db8:1:2::9'), b('2001:db8:1:3::9'))
        # An address that is not known is not counted at all: strangers must not share a limit.
        for unknown in ('unknown', '', None, 'testclient', 'not an address'):
            self.assertEqual(b(unknown), '', repr(unknown))
        strangers = [S(''), S(''), S('')]
        self.assertFalse(accesslimits.over_cap(strangers, '', 1))
        self.assertEqual(accesslimits.to_evict([S('', attached=False)], '', 1, 1e9, 0.0), [])


class LiveServer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from starlette.testclient import TestClient
        import server
        cls.server = server
        cls.client = TestClient(server.app)
        cls.tmp = tempfile.TemporaryDirectory()
        cls.old_dir = server.PROJ_DIR
        server.PROJ_DIR = Path(cls.tmp.name)

    @classmethod
    def tearDownClass(cls):
        cls.server.PROJ_DIR = cls.old_dir
        cls.tmp.cleanup()

    def tearDown(self):
        os.environ.pop('SIM_PUBLIC_PROJECTS', None)
        os.environ.pop('SIM_MAX_RUNS_PER_IP', None)

    def test_the_shared_copy_is_closed_by_default_and_nothing_is_written(self):
        project = {'name': 'x', 'parts': [], 'wires': []}
        (self.server.PROJ_DIR / 'kept.json').write_text('{"name": "kept", "parts": []}')
        for method, path, kwargs in (('get', '/api/projects', {}), ('get', '/api/projects/kept', {}),
                                     ('put', '/api/projects/fresh', {'json': project}), ('put', '/api/projects/kept', {'json': project}),
                                     ('delete', '/api/projects/kept', {})):
            res = getattr(self.client, method)(path, **kwargs)
            self.assertEqual(res.status_code, 404, method + ' ' + path)
            self.assertEqual(res.json()['reason'], 'public_projects_off')
        self.assertEqual(sorted(p.name for p in self.server.PROJ_DIR.iterdir()), ['kept.json'])
        self.assertIn('kept', (self.server.PROJ_DIR / 'kept.json').read_text())      # not overwritten, not deleted

    def test_turned_on_it_works_as_before(self):
        os.environ['SIM_PUBLIC_PROJECTS'] = '1'
        put = self.client.put('/api/projects/mine', json={'name': 'Mine', 'parts': [], 'wires': []})
        self.assertEqual(put.status_code, 200)
        self.assertIn('mine', [p['id'] for p in self.client.get('/api/projects').json()])
        self.assertEqual(self.client.get('/api/projects/mine').json()['name'], 'Mine')
        self.assertEqual(self.client.delete('/api/projects/mine').status_code, 200)
        self.assertEqual(self.client.get('/api/projects/mine').status_code, 404)

    def test_the_page_offers_the_option_only_when_it_is_on(self):
        self.assertNotIn('name="public-projects"', self.client.get('/').text)
        os.environ['SIM_PUBLIC_PROJECTS'] = '1'
        self.assertIn('<meta name="public-projects" content="1">', self.client.get('/').text)

    def test_account_routes_are_not_behind_the_flag(self):
        # The signed-in account snapshot routes live in auth.py and never pass through the shared-copy check.
        src = (Path(__file__).resolve().parents[1] / 'server' / 'auth.py').read_text(encoding='utf-8')
        self.assertNotIn('public_projects_enabled', src)
        self.assertNotIn('accesslimits', src)
        session = self.client.get('/auth/session')
        self.assertNotEqual(session.json().get('reason') if session.headers.get('content-type', '').startswith('application/json') else None, 'public_projects_off')


class RunSocketCap(unittest.TestCase):
    """The run socket, with the build image, sandbox and QEMU checks stubbed so the test reaches the slot limits."""
    def setUp(self):
        from starlette.testclient import TestClient
        import server, compileguard
        self.server, self.guard = server, compileguard
        self.client = TestClient(server.app)
        self.real_ip = server.https.client_ip
        server.https.client_ip = lambda scope: self.address      # the test client has no real address
        self.address = '198.51.100.9'
        self.addCleanup(lambda: setattr(server.https, 'client_ip', self.real_ip))
        self.saved = (server._build_image, compileguard.sandbox_ok_for_run, server.qemu_ready, server.session_main, dict(server.SESSIONS), server.guestparts.reject)
        self.addCleanup(self._restore)       # runs even if the rest of setUp fails
        server._build_image = lambda bid: (Path('/nonexistent/flash.bin'), None)
        compileguard.sandbox_ok_for_run = lambda: True
        server.qemu_ready = lambda **kw: True
        server.guestparts.reject = lambda *a, **k: None
        async def no_qemu(link, bid, img):
            return None
        server.session_main = no_qemu
        server.SESSIONS.clear()
        with self.client.websocket_connect('/api/run/abcdef0123456789?parts=esp32') as ws:   # learn the address the server sees for this client
            first = ws.receive_json()
        self.assertEqual(first.get('t'), 'session', first)
        self.ip = next(iter(server.SESSIONS.values())).ip
        self.assertEqual(self.ip, '198.51.100.9')
        server.SESSIONS.clear()

    def _restore(self):
        s = self.server
        s._build_image, self.guard.sandbox_ok_for_run, s.qemu_ready, s.session_main, sessions, s.guestparts.reject = self.saved
        s.SESSIONS.clear(); s.SESSIONS.update(sessions)
        os.environ.pop('SIM_MAX_RUNS_PER_IP', None)

    def _held(self, ip, attached=True, at=0.0):
        stops = []
        class Q:
            async def put(_, message):
                stops.append(message); held.done = True
        held = S(ip, attached=attached, detached_at=at)
        held.q = Q(); held.stops = stops; held.soft = False
        self.server.SESSIONS['fake%d' % len(self.server.SESSIONS)] = held
        return held

    def _connect(self):
        with self.client.websocket_connect('/api/run/abcdef0123456789?parts=esp32') as ws:
            return ws.receive_json()

    def test_an_address_at_its_cap_is_refused_with_a_reason(self):
        os.environ['SIM_MAX_RUNS_PER_IP'] = '2'
        a, b = self._held(self.ip), self._held(self.ip)
        msg = self._connect()
        self.assertEqual((msg['t'], msg['reason']), ('error', 'per_client'))
        self.assertEqual(msg['msg'], accesslimits.PER_CLIENT_MSG)
        self.assertEqual((a.stops, b.stops), ([], []))                      # running sessions are left alone
        self.assertEqual(len(self.server.SESSIONS), 2)                      # no session was created

    def test_other_addresses_do_not_count_against_this_one(self):
        os.environ['SIM_MAX_RUNS_PER_IP'] = '2'
        self._held('203.0.113.7'); self._held('203.0.113.7'); self._held(self.ip)
        self.assertEqual(self._connect()['t'], 'session')

    def test_its_own_abandoned_run_is_ended_to_make_room(self):
        os.environ['SIM_MAX_RUNS_PER_IP'] = '2'
        long_ago = time.monotonic() - 3600
        live, old, stranger = self._held(self.ip), self._held(self.ip, attached=False, at=long_ago), self._held('203.0.113.7', attached=False, at=long_ago)
        self.assertEqual(self._connect()['t'], 'session')
        self.assertEqual(len(old.stops), 1)
        self.assertIn('same address', old.stops[0]['why'])
        self.assertEqual((live.stops, stranger.stops), ([], []))

    def test_a_run_that_dropped_a_moment_ago_is_kept_and_the_new_one_refused(self):
        os.environ['SIM_MAX_RUNS_PER_IP'] = '2'
        live, blip = self._held(self.ip), self._held(self.ip, attached=False, at=time.monotonic())
        self.assertEqual(self._connect().get('reason'), 'per_client')
        self.assertEqual(blip.stops, [])

    def test_ipv6_neighbours_in_one_64_count_together(self):
        os.environ['SIM_MAX_RUNS_PER_IP'] = '1'
        self.address = '2001:db8:1:2::1'
        self.assertEqual(self._connect()['t'], 'session')
        first = next(iter(self.server.SESSIONS.values()))
        self.assertEqual(first.ip, '2001:db8:1:2::/64')
        first.done = False; first.ws = object()                 # still running
        self.address = '2001:db8:1:2:ffff::7'
        self.assertEqual(self._connect().get('reason'), 'per_client')
        self.address = '2001:db8:1:3::1'                         # a different /64
        self.assertEqual(self._connect()['t'], 'session')

    def test_a_client_with_no_known_address_is_not_limited_and_ends_nobody(self):
        os.environ['SIM_MAX_RUNS_PER_IP'] = '1'
        self.address = 'unknown'
        other = self._held('', attached=False, at=time.monotonic() - 3600)
        self._held(''); self._held('')
        self.assertEqual(self._connect()['t'], 'session')
        self.assertEqual(other.stops, [])

    def test_a_browser_that_leaves_before_the_run_starts_leaves_no_session_behind(self):
        os.environ['SIM_MAX_RUNS_PER_IP'] = '1'
        real = self.server.Link.attach
        async def dropped(link, ws, since):
            raise RuntimeError('socket closed')
        self.server.Link.attach = dropped
        try:
            for _ in range(3):
                try:
                    with self.client.websocket_connect('/api/run/abcdef0123456789?parts=esp32') as ws:
                        ws.receive_json()
                except Exception:
                    pass                                          # the server ended the socket; that is the point
        finally:
            self.server.Link.attach = real
        self.assertEqual([s for s in self.server.SESSIONS.values() if not s.done], [])
        self.assertEqual(self._connect()['t'], 'session')        # the address is not locked out

    def test_zero_turns_the_limit_off(self):
        os.environ['SIM_MAX_RUNS_PER_IP'] = '0'
        for _ in range(3): self._held(self.ip)
        self.assertEqual(self._connect()['t'], 'session')

    def test_the_default_cap_is_one_under_the_total(self):
        for _ in range(self.server.MAX_RUNS - 1): self._held(self.ip)
        self.assertEqual(self._connect().get('reason'), 'per_client')


if __name__ == '__main__':
    unittest.main()
