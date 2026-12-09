"""Security response headers: defaults, switches, and that the live middleware sends them."""
import os, sys, unittest
from pathlib import Path

os.environ['SIM_PREWARM'] = '0'
os.environ['SIM_NETSTACK_WARM'] = '0'
os.environ.setdefault('SIM_ACCESS_TOKEN', '')
# A value left in the developer's or the runner's environment must not decide these tests.
for _name in ('SIM_TOKEN', 'SIM_CSP', 'SIM_SECURITY_HEADERS'):
    os.environ.pop(_name, None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
import secheaders


class HeaderRules(unittest.TestCase):
    def test_defaults_send_the_three_headers_and_a_report_only_policy_for_html(self):
        h = secheaders.headers_for('text/html; charset=utf-8', {})
        self.assertEqual(h['X-Content-Type-Options'], 'nosniff')
        self.assertEqual(h['X-Frame-Options'], 'SAMEORIGIN')
        self.assertEqual(h['Referrer-Policy'], 'strict-origin-when-cross-origin')
        self.assertEqual(h['Content-Security-Policy-Report-Only'], secheaders.CSP)
        self.assertNotIn('Content-Security-Policy', h)

    def test_the_policy_is_for_documents_only(self):
        for kind in ('application/json', 'text/javascript', 'text/css', 'image/png', ''):
            h = secheaders.headers_for(kind, {})
            self.assertEqual(sorted(h), ['Referrer-Policy', 'X-Content-Type-Options', 'X-Frame-Options'], kind)

    def test_enforce_and_off(self):
        self.assertEqual(secheaders.headers_for('text/html', {'SIM_CSP': 'enforce'})['Content-Security-Policy'], secheaders.CSP)
        self.assertNotIn('Content-Security-Policy-Report-Only', secheaders.headers_for('text/html', {'SIM_CSP': 'ENFORCE'}))
        off = secheaders.headers_for('text/html', {'SIM_CSP': 'off'})
        self.assertFalse([k for k in off if k.startswith('Content-Security-Policy')])
        # A typo never enforces by accident.
        self.assertIn('Content-Security-Policy-Report-Only', secheaders.headers_for('text/html', {'SIM_CSP': 'enforced'}))

    def test_the_master_switch_removes_everything(self):
        for value in ('0', 'off', 'false', 'No'):
            self.assertEqual(secheaders.headers_for('text/html', {'SIM_SECURITY_HEADERS': value, 'SIM_CSP': 'enforce'}), {})

    def test_the_policy_forbids_what_it_should_and_allows_what_the_page_needs(self):
        parts = dict(p.split(' ', 1) for p in secheaders.CSP.split('; '))
        self.assertEqual(parts['default-src'], "'self'")
        self.assertEqual(parts['object-src'], "'none'")
        self.assertEqual(parts['frame-ancestors'], "'self'")
        self.assertEqual(parts['base-uri'], "'self'")
        self.assertEqual(parts['form-action'], "'self'")
        self.assertNotIn('http', parts['script-src'])          # no third-party script origin
        self.assertNotIn('*', secheaders.CSP)
        self.assertIn("'unsafe-eval'", parts['script-src'])     # the JS sketch runtime uses new Function
        self.assertIn('blob:', parts['img-src'])
        self.assertEqual(parts['connect-src'], "'self'")       # no socket to another host

    def test_apply_keeps_a_header_the_handler_set_whatever_its_case(self):
        from starlette.responses import HTMLResponse
        r = HTMLResponse('<p>x</p>', headers={'x-frame-options': 'DENY', 'Content-Security-Policy-Report-Only': "default-src 'none'"})
        secheaders.apply(r, {})
        self.assertEqual(r.headers.getlist('x-frame-options'), ['DENY'])
        self.assertEqual(r.headers.getlist('content-security-policy-report-only'), ["default-src 'none'"])
        self.assertEqual(r.headers['X-Content-Type-Options'], 'nosniff')

    def test_a_failure_is_logged_once_and_the_response_survives(self):
        class Broken:
            @property
            def headers(self):
                raise RuntimeError('no headers here')
        seen = []
        old_log, old_warned = secheaders._log, secheaders._warned
        secheaders.set_logger(seen.append)
        secheaders._warned = False
        try:
            r = Broken()
            self.assertIs(secheaders.apply(r, {}), r)
            secheaders.apply(r, {})
        finally:
            secheaders.set_logger(old_log)
            secheaders._warned = old_warned
        self.assertEqual(len(seen), 1)
        self.assertIn('no headers here', seen[0])

    def test_the_page_has_no_third_party_origin_the_policy_would_block(self):
        import re
        html = (Path(__file__).resolve().parents[1] / 'index.html').read_text(encoding='utf-8')
        # The canonical link names the site's address for search engines; a browser never fetches it.
        canonical = re.findall(r'<link rel="canonical" href="[^"]*">', html)
        self.assertEqual(canonical, ['<link rel="canonical" href="https://opensourcebox.com/">'])
        html = html.replace(canonical[0], '')
        loads = re.findall(r'<(?:script|link|img|iframe)[^>]+(?:src|href)=["\'](https?:)?//[^"\']+', html)
        self.assertEqual(loads, [])


class LiveMiddleware(unittest.TestCase):
    def test_the_server_sends_them_on_pages_and_api_responses(self):
        from fastapi.testclient import TestClient
        import server
        client = TestClient(server.app)
        page = client.get('/')
        self.assertEqual(page.status_code, 200)
        self.assertEqual(page.headers['x-content-type-options'], 'nosniff')
        self.assertEqual(page.headers['x-frame-options'], 'SAMEORIGIN')
        self.assertEqual(page.headers['content-security-policy-report-only'], secheaders.CSP)
        self.assertNotIn('content-security-policy', page.headers)
        api = client.get('/api/health')
        self.assertEqual(api.headers['x-content-type-options'], 'nosniff')
        self.assertNotIn('content-security-policy-report-only', api.headers)
        # Refusals carry them too.
        hidden = client.get('/server/server.py')
        self.assertEqual(hidden.status_code, 404)
        self.assertEqual(hidden.headers['x-content-type-options'], 'nosniff')
        # A versioned script keeps its long cache and gains nosniff, with no policy of its own.
        script = client.get('/js/app.js?v=1')
        self.assertEqual(script.status_code, 200)
        self.assertIn('immutable', script.headers['cache-control'])
        self.assertEqual(script.headers['x-content-type-options'], 'nosniff')
        self.assertNotIn('content-security-policy-report-only', script.headers)

    def test_the_switches_work_on_the_running_server(self):
        from fastapi.testclient import TestClient
        import server
        client = TestClient(server.app)
        try:
            os.environ['SIM_CSP'] = 'enforce'
            page = client.get('/')
            self.assertEqual(page.headers['content-security-policy'], secheaders.CSP)
            self.assertNotIn('content-security-policy-report-only', page.headers)
            os.environ['SIM_SECURITY_HEADERS'] = '0'
            page = client.get('/')
            self.assertEqual(page.status_code, 200)
            for name in ('x-content-type-options', 'x-frame-options', 'referrer-policy', 'content-security-policy'):
                self.assertNotIn(name, page.headers)
        finally:
            os.environ.pop('SIM_CSP', None)
            os.environ.pop('SIM_SECURITY_HEADERS', None)

    def test_a_refused_visitor_gets_the_headers_too(self):
        from fastapi.testclient import TestClient
        import server
        client = TestClient(server.app)
        old = server.TOKEN
        server.TOKEN = 'a-test-token-that-is-not-a-secret'
        try:
            refused = client.get('/')
        finally:
            server.TOKEN = old
        self.assertEqual(refused.status_code, 401)
        self.assertEqual(refused.headers['x-content-type-options'], 'nosniff')
        self.assertEqual(refused.headers['x-frame-options'], 'SAMEORIGIN')

    def test_a_content_length_that_is_not_a_number_is_refused_cleanly(self):
        from fastapi.testclient import TestClient
        import server
        client = TestClient(server.app, raise_server_exceptions=False)
        bad = client.post('/api/compile', content=b'{}', headers={'content-length': 'many', 'content-type': 'application/json'})
        self.assertEqual(bad.status_code, 400)
        self.assertEqual(bad.headers['x-content-type-options'], 'nosniff')


if __name__ == '__main__':
    unittest.main()
