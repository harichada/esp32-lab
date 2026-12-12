"""OCI Flexible Load Balancer headers, as TRUSTED_PROXY_IPS already reads them.

The load balancer's backend-facing private IP is the TCP peer. It sends one
X-Forwarded-For header and appends the client it accepted. The left-most
address is whatever the client wrote, so it is not the client. X-Real-IP is
not read. A CIDR trusts nobody.
"""
import os
import sys
import unittest
from pathlib import Path

os.environ.setdefault('SIM_PREWARM', '0')
os.environ.setdefault('SIM_NETSTACK_WARM', '0')
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))

import accesslimits
import auth
import https

LB = '10.30.1.48'
CLIENT = '203.0.113.7'
SPOOF = '192.0.2.1'


def _scope(peer, headers, scheme='http'):
    return {
        'type': 'http',
        'scheme': scheme,
        'client': (peer, 44321),
        'headers': [(name.encode('ascii'), value.encode('ascii')) for name, value in headers],
    }


class OciProxyTests(unittest.TestCase):
    def setUp(self):
        https.apply_env({'TRUSTED_PROXY_IPS': LB})
        auth.apply_env({
            'AUTH_ENABLED': '0',
            'AUTH_BASE_URL': 'https://esp32lab.duckdns.org',
            'AUTH_ALLOWED_ORIGINS': 'https://opensourcebox.com,https://esp32lab.duckdns.org',
        })

    def tearDown(self):
        https.apply_env()
        auth.apply_env()

    def test_trusted_peer_uses_the_appended_client(self):
        view = https.client_view(_scope(LB, [('x-forwarded-for', CLIENT)]))
        self.assertEqual(view, (CLIENT, 'forwarded'))
        self.assertEqual(accesslimits.bucket(https.client_ip(_scope(LB, [('x-forwarded-for', CLIENT)]))), CLIENT)

    def test_client_supplied_left_most_address_is_not_the_client(self):
        view = https.client_view(_scope(LB, [('x-forwarded-for', SPOOF + ', ' + CLIENT)]))
        self.assertEqual(view, (CLIENT, 'forwarded'))

    def test_trailing_trusted_hop_is_skipped(self):
        view = https.client_view(_scope(LB, [('x-forwarded-for', CLIENT + ', ' + LB)]))
        self.assertEqual(view, (CLIENT, 'forwarded'))

    def test_untrusted_peer_ignores_forwarded_for(self):
        view = https.client_view(_scope('198.51.100.4', [('x-forwarded-for', CLIENT)]))
        self.assertEqual(view, ('198.51.100.4', 'peer'))

    def test_repeated_forwarded_for_keeps_the_peer(self):
        scope = _scope(LB, [])
        scope['headers'] = [
            (b'x-forwarded-for', CLIENT.encode('ascii')),
            (b'x-forwarded-for', b'198.51.100.8'),
        ]
        self.assertEqual(https.client_view(scope), (LB, 'peer'))

    def test_x_real_ip_is_not_the_client(self):
        view = https.client_view(_scope(LB, [
            ('x-forwarded-for', CLIENT),
            ('x-real-ip', '198.51.100.9'),
        ]))
        self.assertEqual(view, (CLIENT, 'forwarded'))

    def test_ipv6_client_is_bucketed_by_64(self):
        ip = '2001:db8:1:2::5'
        self.assertEqual(https.client_ip(_scope(LB, [('x-forwarded-for', ip)])), ip)
        self.assertEqual(accesslimits.bucket(ip), '2001:db8:1:2::/64')

    def test_forwarded_proto_from_the_load_balancer_marks_secure(self):
        scope = _scope(LB, [('x-forwarded-proto', 'https')])
        self.assertTrue(https.request_secure(scope))
        self.assertFalse(https.request_secure(_scope('198.51.100.4', [('x-forwarded-proto', 'https')])))
        self.assertFalse(https.request_secure(_scope(LB, [('x-forwarded-proto', 'http')])))

    def test_forwarded_host_with_default_port_matches_the_allowlist(self):
        scope = _scope(LB, [
            ('host', '10.0.0.8'),
            ('x-forwarded-proto', 'https'),
            ('x-forwarded-host', 'opensourcebox.com:443'),
        ])
        self.assertEqual(auth.request_base(scope), 'https://opensourcebox.com')

    def test_non_default_forwarded_port_uses_auth_base_url(self):
        scope = _scope(LB, [
            ('host', '10.0.0.8'),
            ('x-forwarded-proto', 'https'),
            ('x-forwarded-host', 'opensourcebox.com:8443'),
        ])
        self.assertEqual(auth.request_base(scope), 'https://esp32lab.duckdns.org')

    def test_cidr_trusts_nobody(self):
        https.apply_env({'TRUSTED_PROXY_IPS': '10.30.1.0/24'})
        view = https.client_view(_scope(LB, [('x-forwarded-for', CLIENT)]))
        self.assertEqual(view, (LB, 'peer'))


if __name__ == '__main__':
    unittest.main()
