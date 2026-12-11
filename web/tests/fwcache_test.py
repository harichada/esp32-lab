"""Firmware result cache (SIM_FIRMWARE_CACHE): key, size cap and LRU, atomic publish, corrupt entries, flag off."""
import asyncio
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
os.environ.pop('SIM_FIRMWARE_CACHE', None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import diskkeep
import fwcache
import server

WEB = Path(__file__).resolve().parents[1]
IDENT = fwcache.identity(toolchain='tc1', core='3.3.0', fqbn='esp32:esp32:esp32doit-devkit-v1', shim_ver='abcd1234', libs='l1')
SRC = 'void setup(){}\nvoid loop(){}\n'


def image(size=4 * 1024 * 1024, seed=7):
    """A flash-image-like blob: mostly zeros with some code at the start."""
    head = bytes((seed + i * 31) % 251 + 1 for i in range(70000))
    return head + b'\0' * (size - len(head))


class Flag(unittest.TestCase):
    def tearDown(self):
        os.environ.pop('SIM_FIRMWARE_CACHE', None)
        os.environ.pop('SIM_FIRMWARE_PREBUILD', None)
        os.environ.pop('SIM_FIRMWARE_CACHE_MAX_MB', None)

    def test_off_by_default_and_only_explicit_on_values(self):
        for env in ({}, {'SIM_FIRMWARE_CACHE': ''}, {'SIM_FIRMWARE_CACHE': '0'}, {'SIM_FIRMWARE_CACHE': 'off'}, {'SIM_FIRMWARE_CACHE': 'maybe'}):
            self.assertFalse(fwcache.enabled(env), env)
            self.assertFalse(fwcache.prebuild_enabled(env), env)
        for v in ('1', 'true', 'YES', ' on '):
            self.assertTrue(fwcache.enabled({'SIM_FIRMWARE_CACHE': v}), v)
        self.assertTrue(fwcache.prebuild_enabled({'SIM_FIRMWARE_CACHE': '1'}))
        self.assertFalse(fwcache.prebuild_enabled({'SIM_FIRMWARE_CACHE': '1', 'SIM_FIRMWARE_PREBUILD': 'off'}))
        # the example build never runs without the cache itself
        self.assertFalse(fwcache.prebuild_enabled({'SIM_FIRMWARE_PREBUILD': '1'}))

    def test_cap_default_env_and_floor(self):
        mb = 1024 * 1024
        self.assertEqual(fwcache.cap_bytes({}), 200 * mb)
        self.assertEqual(fwcache.cap_bytes({'SIM_FIRMWARE_CACHE_MAX_MB': '64'}), 64 * mb)
        self.assertEqual(fwcache.cap_bytes({'SIM_FIRMWARE_CACHE_MAX_MB': 'lots'}), 200 * mb)
        self.assertEqual(fwcache.cap_bytes({'SIM_FIRMWARE_CACHE_MAX_MB': 'nan'}), 200 * mb)
        self.assertEqual(fwcache.cap_bytes({'SIM_FIRMWARE_CACHE_MAX_MB': '0'}), fwcache.MIN_CAP_MB * mb)
        self.assertEqual(fwcache.cap_bytes({'SIM_FIRMWARE_CACHE_MAX_MB': '-5'}), fwcache.MIN_CAP_MB * mb)

    def test_server_limits_follow_the_flag(self):
        base = diskkeep.Limits.from_env().image_max_bytes
        self.assertEqual(server._limits().image_max_bytes, base)
        os.environ['SIM_FIRMWARE_CACHE'] = '1'
        os.environ['SIM_FIRMWARE_CACHE_MAX_MB'] = '77'
        self.assertEqual(server._limits().image_max_bytes, 77 * 1024 * 1024)
        self.assertEqual(server._limits().min_free_bytes, diskkeep.Limits.from_env().min_free_bytes)


class Key(unittest.TestCase):
    def key(self, **kw):
        a = dict(sketch=SRC, files={}, defines=[], net=False, netmode=None, simlibs=[], ident=IDENT)
        a.update(kw)
        return fwcache.firmware_key(a['sketch'], a['files'], a['defines'], a['net'], a['netmode'], a['simlibs'], a['ident'])

    def test_stable_and_sixteen_hex(self):
        k = self.key()
        self.assertEqual(k, self.key())
        self.assertRegex(k, r'^[0-9a-f]{16}$')

    def test_every_input_changes_the_key(self):
        base = self.key()
        variants = [
            self.key(sketch=SRC + '// x'),
            self.key(files={'a.h': '1'}),
            self.key(files={'a.h': '1', 'b.h': '2'}),
            self.key(files={'a.h': '2'}),
            self.key(defines=['-DX=1']),
            self.key(net=True, netmode='lwip'),
            self.key(netmode='lwip'),
            self.key(simlibs=['QemuDHT']),
            self.key(ident=fwcache.identity(toolchain='tc2', core='3.3.0', fqbn='esp32:esp32:esp32doit-devkit-v1', shim_ver='abcd1234', libs='l1')),
            self.key(ident=fwcache.identity(toolchain='tc1', core='3.3.1', fqbn='esp32:esp32:esp32doit-devkit-v1', shim_ver='abcd1234', libs='l1')),
            self.key(ident=fwcache.identity(toolchain='tc1', core='3.3.0', fqbn='esp32:esp32:esp32', shim_ver='abcd1234', libs='l1')),
            self.key(ident=fwcache.identity(toolchain='tc1', core='3.3.0', fqbn='esp32:esp32:esp32doit-devkit-v1', shim_ver='ffff0000', libs='l1')),
            self.key(ident=fwcache.identity(toolchain='tc1', core='3.3.0', fqbn='esp32:esp32:esp32doit-devkit-v1', shim_ver='abcd1234', libs='l2')),
        ]
        self.assertNotIn(base, variants)
        self.assertEqual(len(set(variants)), len(variants))

    def test_file_order_does_not_matter_but_wiring_is_not_an_input(self):
        self.assertEqual(self.key(files={'a.h': '1', 'b.h': '2'}), self.key(files={'b.h': '2', 'a.h': '1'}))

    def test_library_fingerprint_follows_installed_libraries(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / 'Foo').mkdir()
            (root / 'Foo' / 'library.properties').write_text('name=Foo\nversion=1.0.0\n')
            a = fwcache.library_fingerprint(root)
            self.assertEqual(a, fwcache.library_fingerprint(root))
            (root / 'Foo' / 'library.properties').write_text('name=Foo\nversion=1.0.1\n')
            b = fwcache.library_fingerprint(root)
            (root / 'Bar').mkdir()
            c = fwcache.library_fingerprint(root)
            self.assertEqual(len({a, b, c}), 3)
            self.assertEqual(fwcache.library_fingerprint(root / 'missing', None), fwcache.library_fingerprint())

    def test_server_key_is_the_old_key_when_off_and_new_when_on(self):
        args = (SRC, {}, [], False, None, [])
        old = server._build_key(*args)
        self.assertEqual(old, server._build_key(*args))
        os.environ['SIM_FIRMWARE_CACHE'] = '1'
        try:
            ident = server._fw_ident()
            if ident:   # this machine has the ESP32 toolchain
                self.assertNotEqual(server._build_key(*args), old)
                self.assertEqual(server._build_key(*args), fwcache.firmware_key(SRC, {}, [], False, None, [], ident))
            # a Pico build never changes
            self.assertEqual(server._build_key(SRC, {}, [], False, None, [], board='pico'),
                             server._build_key(SRC, {}, [], False, None, [], board='pico'))
        finally:
            os.environ.pop('SIM_FIRMWARE_CACHE', None)
        self.assertEqual(server._build_key(*args), old)


class Entry(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.img = self.root / 'merged.bin'
        self.img.write_bytes(image())

    def tearDown(self):
        self.tmp.cleanup()

    def publish(self, name='aaaa', log='[1.0s] compile\n', net=''):
        return fwcache.publish(self.root / 'builds' / name, self.img, log, net)

    def test_sparse_copy_keeps_the_bytes_and_saves_blocks(self):
        dst = self.root / 'out.bin'
        n = fwcache.sparse_copy(self.img, dst)
        self.assertEqual(n, 4 * 1024 * 1024)
        self.assertEqual(dst.read_bytes(), self.img.read_bytes())
        self.assertEqual(dst.stat().st_size, 4 * 1024 * 1024)
        st = dst.stat()
        if hasattr(st, 'st_blocks') and self.img.stat().st_blocks * 512 >= 4 * 1024 * 1024:
            self.assertLess(st.st_blocks * 512, 2 * 1024 * 1024)

    def test_sparse_copy_of_all_zero_and_odd_sizes(self):
        for blob in (b'\0' * 200000, b'abc', b'\0' * 65536 + b'x', b'x' + b'\0' * 70000):
            src, dst = self.root / 's.bin', self.root / 'd.bin'
            src.write_bytes(blob)
            self.assertEqual(fwcache.sparse_copy(src, dst), len(blob))
            self.assertEqual(dst.read_bytes(), blob)

    def test_publish_then_validate(self):
        flash = self.publish(log='hello\n', net='lwip')
        entry = flash.parent
        self.assertEqual(flash.read_bytes(), self.img.read_bytes())
        self.assertEqual(fwcache.validate(entry), (True, ''))
        self.assertEqual((entry / 'log.txt').read_text(), 'hello\n')
        self.assertEqual((entry / 'net.txt').read_text(), 'lwip')
        self.assertFalse((entry / 'flash.bin.partial').exists())
        self.assertFalse(list(entry.glob('*.tmp')))
        meta = json.loads((entry / 'meta.json').read_text())
        self.assertEqual(meta['size'], 4 * 1024 * 1024)

    def test_atomic_write_a_partial_is_never_served(self):
        entry = self.root / 'builds' / 'half'
        entry.mkdir(parents=True)
        (entry / 'flash.bin.partial').write_bytes(b'x' * 1000)
        self.assertEqual(fwcache.validate(entry), (False, 'missing'))
        # meta written, flash.bin not yet renamed: still a miss
        (entry / 'meta.json').write_text(json.dumps({'v': 1, 'size': 1000, 'sha256': 'x'}))
        self.assertFalse(fwcache.validate(entry)[0])

    def test_publish_failure_leaves_no_servable_entry(self):
        bad = self.root / 'empty.bin'
        bad.write_bytes(b'')
        with self.assertRaises(ValueError):
            fwcache.publish(self.root / 'builds' / 'e', bad, 'log', '')
        self.assertFalse(fwcache.validate(self.root / 'builds' / 'e')[0])
        with self.assertRaises(OSError):
            fwcache.publish(self.root / 'builds' / 'n', self.root / 'nope.bin', 'log', '')
        self.assertFalse(fwcache.validate(self.root / 'builds' / 'n')[0])

    def test_corrupt_entries_are_rejected(self):
        def fresh(name):
            return self.publish(name).parent
        e = fresh('trunc'); f = e / 'flash.bin'; f.write_bytes(f.read_bytes()[:1000])
        self.assertEqual(fwcache.validate(e), (False, 'size mismatch'))
        e = fresh('flip'); f = e / 'flash.bin'; data = bytearray(f.read_bytes()); data[100] ^= 0xFF; f.write_bytes(bytes(data))
        self.assertEqual(fwcache.validate(e), (False, 'checksum mismatch'))
        e = fresh('nometa'); (e / 'meta.json').unlink()
        self.assertEqual(fwcache.validate(e), (False, 'no meta'))
        e = fresh('badmeta'); (e / 'meta.json').write_text('{not json')
        self.assertEqual(fwcache.validate(e), (False, 'no meta'))
        e = fresh('wrongtype'); (e / 'meta.json').write_text(json.dumps({'size': 'x', 'sha256': 1}))
        self.assertEqual(fwcache.validate(e), (False, 'bad meta'))
        e = fresh('nolog'); (e / 'log.txt').unlink()
        self.assertEqual(fwcache.validate(e), (False, 'incomplete'))
        e = fresh('empty'); (e / 'flash.bin').write_bytes(b''); (e / 'meta.json').write_text(json.dumps({'size': 0, 'sha256': ''}))
        self.assertFalse(fwcache.validate(e)[0])
        self.assertFalse(fwcache.validate(self.root / 'absent')[0])

    def test_purge(self):
        e = self.publish('gone').parent
        self.assertTrue(fwcache.purge(e))
        self.assertFalse(e.exists())
        self.assertTrue(fwcache.purge(e))

    def test_lru_eviction_under_the_cap(self):
        builds = self.root / 'builds'
        now = time.time()
        names = ['old', 'mid', 'new', 'live']
        for i, name in enumerate(names):
            flash = self.publish(name)
            os.utime(flash, (now - 1000 + i * 10, now - 1000 + i * 10))
        os.utime(builds / 'old' / 'flash.bin', (now - 2000, now - 2000))
        # each entry counts its logical size, 4 MiB; cap of two entries keeps the newest and the in-use one
        size = sum(f.stat().st_size for f in (builds / 'new').iterdir())
        res = diskkeep.evict_firmware(builds, max_bytes=int(size * 2.5), max_age_s=10**6, keep={'live'}, now=now)
        left = sorted(p.name for p in builds.iterdir())
        self.assertIn('live', left)
        self.assertIn('new', left)
        self.assertNotIn('old', left)
        self.assertLessEqual(len(left), 2)
        self.assertGreater(res.freed, 0)

    def test_cap_never_exceeded_after_many_publishes(self):
        builds = self.root / 'builds'
        cap = int(4.2 * 1024 * 1024 * 3)
        for i in range(8):
            self.publish('k%d' % i)
            diskkeep.evict_firmware(builds, max_bytes=cap, max_age_s=10**6, now=time.time() + i)
            total = sum(e.size for e in diskkeep.firmware_entries(builds))
            self.assertLessEqual(total, cap)
        self.assertGreaterEqual(len(list(builds.iterdir())), 1)


class ServerHit(unittest.TestCase):
    """_img_ready: flag off is the old exists() check; flag on validates and removes a bad entry."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.src = self.root / 'm.bin'
        self.src.write_bytes(image())
        self.bdir = self.root / 'b'

    def tearDown(self):
        os.environ.pop('SIM_FIRMWARE_CACHE', None)
        self.tmp.cleanup()

    def plan(self, fw=True, board='esp32'):
        return {'bdir': self.bdir, 'img': self.bdir / 'flash.bin', 'key': 'k', 'board': board, 'fw': fw}

    def test_flag_off_is_just_exists(self):
        self.bdir.mkdir()
        (self.bdir / 'flash.bin').write_bytes(b'whatever')   # no meta: fine when the cache is off
        self.assertTrue(server._img_ready(self.plan()))
        self.assertTrue((self.bdir / 'flash.bin').exists())
        (self.bdir / 'flash.bin').unlink()
        self.assertFalse(server._img_ready(self.plan()))

    def test_flag_on_serves_a_good_entry_and_rebuilds_a_corrupt_one(self):
        os.environ['SIM_FIRMWARE_CACHE'] = '1'
        fwcache.publish(self.bdir, self.src, 'log', '')
        self.assertTrue(server._img_ready(self.plan()))
        data = bytearray((self.bdir / 'flash.bin').read_bytes()); data[5] ^= 1
        (self.bdir / 'flash.bin').write_bytes(bytes(data))
        self.assertFalse(server._img_ready(self.plan()))
        self.assertFalse(self.bdir.exists(), 'a bad entry is removed so the build runs again')

    def test_flag_on_missing_entry_and_pico_and_old_key_plans(self):
        os.environ['SIM_FIRMWARE_CACHE'] = '1'
        self.assertFalse(server._img_ready(self.plan()))
        self.bdir.mkdir()
        (self.bdir / 'flash.bin').write_bytes(b'uf2')
        self.assertTrue(server._img_ready(self.plan(board='pico')))
        self.assertTrue(server._img_ready(self.plan(fw=False)))

    def test_cached_compile_says_so_only_when_on(self):
        self.bdir.mkdir()
        (self.bdir / 'flash.bin').write_bytes(b'x'); (self.bdir / 'log.txt').write_text('[5.3s] compile\n')
        off = server._cached_compile('k', self.bdir, False, None)
        self.assertTrue(off['cached'])
        self.assertFalse(off['log'].startswith('Using cached build'))
        os.environ['SIM_FIRMWARE_CACHE'] = '1'
        on = server._cached_compile('k', self.bdir, False, None)
        self.assertTrue(on['log'].startswith('Using cached build\n'))
        self.assertIn('cached (originally built in 5.3 s)', on['log'])

    def test_plan_marks_cache_use_and_flag_off_plan_is_unchanged(self):
        req = {'sketch': SRC}
        off = server._compile_plan(req)
        self.assertFalse(off['fw'])
        os.environ['SIM_FIRMWARE_CACHE'] = '1'
        on = server._compile_plan(req)
        self.assertEqual(on['fw'], bool(server._fw_ident()))
        if on['fw']:
            self.assertNotEqual(on['key'], off['key'])


class Manifest(unittest.TestCase):
    def test_shipped_manifest_is_valid_and_has_blink(self):
        rows = fwcache.load_manifest(WEB / 'examples' / 'prebuild.json')
        self.assertGreater(len(rows), 10)
        self.assertIn('blink', [r['key'] for r in rows])
        sketches = [(r['sketch'], json.dumps(r['files'], sort_keys=True), tuple(r['defines'])) for r in rows]
        self.assertEqual(len(set(sketches)), len(sketches), 'no two rows build the same sources')

    def test_bad_rows_are_dropped(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'm.json'
            p.write_text(json.dumps({'examples': [
                {'key': 'ok', 'sketch': 'void setup(){}', 'files': {'a.h': 'x'}, 'defines': ['-DA']},
                {'key': 'empty', 'sketch': '  '}, {'key': 'nosketch'}, 'junk',
                {'key': 'badfiles', 'sketch': 's', 'files': {'a.h': 3}}]}))
            self.assertEqual([r['key'] for r in fwcache.load_manifest(p)], ['ok'])
            p.write_text('not json')
            self.assertEqual(fwcache.load_manifest(p), [])
            self.assertEqual(fwcache.load_manifest(Path(d) / 'missing.json'), [])

    def test_reserve_env(self):
        mb = 1024 * 1024
        self.assertEqual(fwcache.prebuild_reserve_bytes({}), 128 * mb)
        self.assertEqual(fwcache.prebuild_reserve_bytes({'SIM_FIRMWARE_PREBUILD_RESERVE_MB': '32'}), 32 * mb)
        self.assertEqual(fwcache.prebuild_reserve_bytes({'SIM_FIRMWARE_PREBUILD_RESERVE_MB': 'junk'}), 128 * mb)
        self.assertEqual(fwcache.prebuild_reserve_bytes({'SIM_FIRMWARE_PREBUILD_RESERVE_MB': '-5'}), 128 * mb)

    def test_room_check_keeps_the_floor_and_a_reserve(self):
        mb = 1024 * 1024
        self.assertTrue(fwcache.prebuild_has_room(500 * mb, 300 * mb))
        self.assertFalse(fwcache.prebuild_has_room(350 * mb, 300 * mb))
        self.assertFalse(fwcache.prebuild_has_room(0, 300 * mb))


class Prebuild(unittest.TestCase):
    """The background build, with the compiler faked: it skips what is cached, yields to users, and stops on low disk."""

    def run_prebuild(self, rows, compile_fn, user_waiting=lambda: False, free=10**12):
        orig = (server._compile_request, server._user_waiting, fwcache.load_manifest, server.shutil.disk_usage)
        built = []

        async def fake_compile(req, queue=False, **kw):
            built.append(req['sketch'])
            return await compile_fn(req)

        server._compile_request = fake_compile
        server._user_waiting = user_waiting
        fwcache.load_manifest = lambda p: rows
        server.shutil.disk_usage = lambda p: type('U', (), {'free': free, 'total': 10**13, 'used': 0})()
        os.environ['SIM_FIRMWARE_CACHE'] = '1'
        try:
            asyncio.new_event_loop().run_until_complete(server._prebuild_examples())
        finally:
            (server._compile_request, server._user_waiting, fwcache.load_manifest, server.shutil.disk_usage) = orig
            os.environ.pop('SIM_FIRMWARE_CACHE', None)
        return built, dict(server._prebuild_stats)

    def rows(self, n):
        return [{'key': 'ex%d' % i, 'name': 'x', 'sketch': 'void setup(){} // %d\nvoid loop(){}\n' % i, 'files': {}, 'defines': []} for i in range(n)]

    def test_builds_each_example_and_counts_failures(self):
        async def comp(req):
            return {'ok': 'ex1' not in req['sketch'] and '// 1\n' not in req['sketch']}
        built, stats = self.run_prebuild(self.rows(3), comp)
        self.assertEqual(len(built), 3)
        self.assertEqual((stats['built'], stats['failed']), (2, 1))

    def test_stops_when_the_disk_is_near_the_floor(self):
        async def comp(req):
            return {'ok': True}
        built, stats = self.run_prebuild(self.rows(3), comp, free=100 * 1024 * 1024)
        self.assertEqual(built, [])
        self.assertEqual(stats['stopped'], 'low disk')

    def test_a_user_compile_cancels_the_build_and_the_example_is_retried(self):
        state = {'calls': 0, 'waiting': False}

        async def comp(req):
            state['calls'] += 1
            if state['calls'] == 1:
                state['waiting'] = True      # a user shows up during the first build
                await asyncio.sleep(30)      # would run long; it is cancelled
            return {'ok': True}

        def waiting():
            if state['waiting']:
                state['waiting'] = False if state['calls'] > 0 and state.get('seen') else state['waiting']
                if not state.get('seen'):
                    state['seen'] = True
                    return True
                state['waiting'] = False
                return False
            return False
        built, stats = self.run_prebuild(self.rows(1), comp, user_waiting=waiting)
        self.assertGreaterEqual(stats['preempted'], 1)
        self.assertEqual(stats['built'], 1, stats)
        self.assertGreaterEqual(len(built), 2)


if __name__ == '__main__':
    unittest.main()
