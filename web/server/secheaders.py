"""Security response headers for the lab's pages and API.

Three low-risk headers are always sent unless ``SIM_SECURITY_HEADERS=0``:
``X-Content-Type-Options``, ``X-Frame-Options`` and ``Referrer-Policy``.

The Content-Security-Policy is controlled by ``SIM_CSP``:

* ``report`` (default): sent as ``Content-Security-Policy-Report-Only``. The browser
  logs what the policy would block and blocks nothing.
* ``enforce``: sent as ``Content-Security-Policy``. Before enforcing, check a run in every
  supported browser: the run socket is same-origin and is allowed by ``connect-src 'self'``
  in current browsers, but older Safari did not treat a WebSocket as ``'self'``.
* ``off``: not sent.

The page loads every script, style, font and image from its own origin. It still needs
``'unsafe-inline'`` (inline loader scripts and style attributes) and ``'unsafe-eval'``
(the in-browser JavaScript sketch runtime builds the sketch with ``new Function``), so
the policy's value is in what it does forbid: third-party scripts, plugins, framing by
another site, form posts to another site, and a changed ``<base>``.
"""
import os
from typing import Callable, Final, Mapping

CSP: Final[str] = '; '.join([
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
])

_OFF: Final = frozenset(('0', 'off', 'false', 'no'))
_CSP_MODES: Final = frozenset(('report', 'enforce', 'off'))

_log: Callable[..., None] = print
_warned = False


def set_logger(fn: Callable[..., None]) -> None:
    """Use the server's own log function, so a problem here is in the same log as everything else."""
    global _log
    _log = fn


def enabled(env: Mapping[str, str] | None = None) -> bool:
    """True unless SIM_SECURITY_HEADERS turns the headers off."""
    env = os.environ if env is None else env
    return str(env.get('SIM_SECURITY_HEADERS', '1')).strip().lower() not in _OFF


def csp_mode(env: Mapping[str, str] | None = None) -> str:
    """'report', 'enforce' or 'off'. Anything unrecognised is 'report', the safe default."""
    env = os.environ if env is None else env
    mode = str(env.get('SIM_CSP', 'report')).strip().lower()
    return mode if mode in _CSP_MODES else 'report'


def headers_for(content_type: str | None = '', env: Mapping[str, str] | None = None) -> dict[str, str]:
    """The headers to add to one response, as a new dict.

    The CSP is sent with HTML documents only; it has no effect on other content.
    """
    if not enabled(env):
        return {}
    out = {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'SAMEORIGIN',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
    }
    mode = csp_mode(env)
    if mode != 'off' and 'text/html' in str(content_type or '').lower():
        name = 'Content-Security-Policy' if mode == 'enforce' else 'Content-Security-Policy-Report-Only'
        out[name] = CSP
    return out


def apply(response, env: Mapping[str, str] | None = None):
    """Add the headers to a response without replacing any the handler set itself.

    A failure here is logged once and the response still goes out: a missing header
    must never cost the visitor the page.
    """
    try:
        content_type = response.headers.get('content-type', '')
        for name, value in headers_for(content_type, env).items():
            if name not in response.headers:
                response.headers[name] = value
    except Exception as exc:
        global _warned
        if not _warned:
            _warned = True
            _log(f'secheaders: headers not added to a response: {exc!r}')
    return response
