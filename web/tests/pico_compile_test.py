"""Pico builds: the plan and cache key, the UF2 check, the firmware route, and the QEMU refusal."""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
os.environ.pop('SIM_PICO', None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import server
from fastapi.testclient import TestClient

SKETCH = 'void setup() {}\nvoid loop() {}\n'
UF2 = server.UF2_MAGIC + b'\x00' * 508


class PicoPlanTests(unittest.TestCase):
    def test_only_the_exact_word_selects_the_pico(self):
        with mock.patch.object(server, '_pico_core_ready', return_value=True):
            pico = server._compile_plan({'sketch': SKETCH, 'board': 'pico'})
            for other in (None, 'esp32', 'PICO', 'pico ', ['pico'], 'rp2040:rp2040:rpipico', '../x'):
                plan = server._compile_plan({'sketch': SKETCH, 'board': other})
                self.assertEqual(plan['board'], 'esp32', repr(other))
                self.assertNotEqual(plan['key'], pico['key'])
        self.assertEqual(pico['board'], 'pico')
        self.assertRegex(pico['key'], r'^[0-9a-f]{16}$')
        self.assertEqual((pico['net'], pico['netmode'], pico['simlibs'], pico['defines']), (False, None, [], []))

    def test_defines_do_not_change_the_pico_key(self):
        with mock.patch.object(server, '_pico_core_ready', return_value=True):
            a = server._compile_plan({'sketch': SKETCH, 'board': 'pico'})
            b = server._compile_plan({'sketch': SKETCH, 'board': 'pico', 'defines': ['FOO=1']})
        self.assertEqual(a['key'], b['key'])

    def test_no_compiler_and_the_kill_switch_are_a_plain_refusal(self):
        import json
        with mock.patch.object(server, '_pico_core_ready', return_value=False):
            got = server._compile_plan({'sketch': SKETCH, 'board': 'pico'})
        self.assertEqual(json.loads(got.body)['reason'], 'pico_toolchain')
        os.environ['SIM_PICO'] = '0'
        try:
            with mock.patch.object(server, '_pico_core_ready', return_value=True):
                got = server._compile_plan({'sketch': SKETCH, 'board': 'pico'})
        finally:
            os.environ.pop('SIM_PICO', None)
        self.assertEqual(json.loads(got.body)['reason'], 'pico_toolchain')

    def test_pico_sketches_pass_the_same_source_checks(self):
        with mock.patch.object(server, '_pico_core_ready', return_value=True):
            got = server._compile_plan({'sketch': 'x' * (server.MAX_SKETCH + 1) if hasattr(server, 'MAX_SKETCH') else '', 'board': 'pico'})
        self.assertFalse(isinstance(got, dict), 'an empty or oversized sketch is refused before a plan is made')


class PicoImageTests(unittest.TestCase):
    def test_uf2_check(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d)
            with self.assertRaises(RuntimeError):
                server.pico_image(out)
            f = out / 'sketch.ino.uf2'
            for bad in (b'', b'\xe9' + b'\x00' * 511, UF2[:-1], server.UF2_MAGIC + b'\x00' * (server.PICO_MAX_IMAGE + 508)):
                f.write_bytes(bad)
                with self.assertRaises(RuntimeError):
                    server.pico_image(out)
            f.write_bytes(UF2 * 3)
            self.assertEqual(server.pico_image(out), f)


class FirmwareRouteTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = server.BUILDS
        server.BUILDS = Path(self.tmp.name)
        self.client = TestClient(server.app)

    def tearDown(self):
        server.BUILDS = self.old
        self.tmp.cleanup()

    def put(self, bid, data):
        (server.BUILDS / bid).mkdir()
        (server.BUILDS / bid / 'flash.bin').write_bytes(data)

    def test_serves_a_pico_build_and_nothing_else(self):
        self.put('aaaaaaaaaaaaaaaa', UF2)
        self.put('bbbbbbbbbbbbbbbb', b'\xe9' + b'\xff' * 511)             # an ESP32 image
        r = self.client.get('/api/firmware/aaaaaaaaaaaaaaaa')
        self.assertEqual((r.status_code, r.content), (200, UF2))
        self.assertEqual(r.headers['x-content-type-options'], 'nosniff')
        r = self.client.get('/api/firmware/bbbbbbbbbbbbbbbb')
        self.assertEqual((r.status_code, r.json()['reason']), (404, 'not_browser_firmware'))
        self.assertEqual(self.client.get('/api/firmware/cccccccccccccccc').status_code, 404)
        for bad in ('AAAAAAAAAAAAAAAA', 'aaaa', '..%2f..%2fetc%2fpasswd', 'aaaaaaaaaaaaaaaa.bin'):
            r = self.client.get('/api/firmware/' + bad)
            self.assertEqual(r.status_code, 404, bad)
            self.assertNotEqual(r.content, UF2, bad)

    def test_a_link_out_of_the_build_root_is_refused(self):
        outside = Path(self.tmp.name).parent / ('pico-outside-' + os.urandom(4).hex())
        outside.mkdir()
        try:
            (outside / 'flash.bin').write_bytes(UF2)
            (server.BUILDS / 'dddddddddddddddd').symlink_to(outside, target_is_directory=True)
            self.assertEqual(self.client.get('/api/firmware/dddddddddddddddd').status_code, 404)
        finally:
            (outside / 'flash.bin').unlink()
            outside.rmdir()


if __name__ == '__main__':
    unittest.main()
