"""Open Source Box brand: "Open Corner" (SIM_BRAND=opencorner). Default off. Off serves every page byte-for-byte as before.

With the flag on:
  - the lab page gets <meta name="brand" content="opencorner"> first in <head>, the favicons, css/brand.css and js/brand.js
    (js/brand.js swaps the app bar logo and honours ?brand=0 for one visit);
  - the Afterglow landing (/afterglow/) gets the Open Corner header with a phone menu, the amber CTA, a footer lockup and the same
    icons. The server handles ?brand=0 there, so the old header comes back with no flash.
Pure functions only: the caller passes the page bytes.
"""
import os
import re

BRAND = 'opencorner'
BRAND_VERSION = '1'
_ON = ('opencorner', '1', 'true', 'yes', 'on')
_OFF_QUERY = ('0', 'off', 'false', 'no')

META = b'<meta name="brand" content="opencorner">'


def brand_name(env=None):
    """'opencorner' when SIM_BRAND turns the brand on (opencorner, or 1/true/yes/on), else ''. Default ''."""
    env = os.environ if env is None else env
    raw = str(env.get('SIM_BRAND', '') or '').strip().lower()
    return BRAND if raw in _ON else ''


def query_off(value):
    """True for ?brand=0 / off / false / no."""
    return str(value or '').strip().lower() in _OFF_QUERY


def _icons(prefix):
    p = prefix.encode()
    return (b'<link rel="icon" href="' + p + b'img/brand/favicon.svg?v=' + BRAND_VERSION.encode() + b'" type="image/svg+xml" data-brand-icon>\n'
            b'<link rel="icon" href="' + p + b'img/brand/favicon-32.png?v=' + BRAND_VERSION.encode() + b'" type="image/png" sizes="32x32" data-brand-icon>\n'
            b'<link rel="icon" href="' + p + b'img/brand/favicon-16.png?v=' + BRAND_VERSION.encode() + b'" type="image/png" sizes="16x16" data-brand-icon>\n'
            b'<link rel="apple-touch-icon" href="' + p + b'img/brand/apple-touch-icon.png?v=' + BRAND_VERSION.encode() + b'" data-brand-icon>\n')


def _tail(prefix):
    p = prefix.encode()
    v = BRAND_VERSION.encode()
    return (b'<link rel="stylesheet" data-brand-css="opencorner" href="' + p + b'css/brand.css?v=' + v + b'">\n'
            b'<script src="' + p + b'js/brand.js?v=' + v + b'"></script>\n')


def lab_page(raw):
    """The lab page with the brand added: meta and icons first in <head>, stylesheet and script last. Unchanged if already there
    or the page has no head."""
    if b'<head>' not in raw or b'</head>' not in raw or b'name="brand"' in raw:
        return raw
    body = raw.replace(b'<head>', b'<head>\n' + META + b'\n' + _icons(''), 1)
    return body.replace(b'</head>', _tail('') + b'</head>', 1)


_MARK = ('<svg class="obx-mark" viewBox="8 8 112 112" aria-hidden="true" focusable="false">'
         '<path d="M50 34H44A22 22 0 0 0 22 56V84A22 22 0 0 0 44 106H72A22 22 0 0 0 94 84V76" fill="none" stroke-width="16" style="stroke:var(--obx-a,#2EE6A6)"/>'
         '<path d="M68 24H82A22 22 0 0 1 104 46V58" fill="none" stroke-width="16" style="stroke:var(--obx-b,#FFB24A)"/></svg>')
_ARROW = '<svg viewBox="0 0 14 14" fill="none" aria-hidden="true" focusable="false"><path d="M3.5 10.5l7-7M4.5 3.5h6v6" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/></svg>'
_BURGER = ('<svg class="b" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false"><path d="M4 8h16" stroke="currentColor" stroke-width="2"/>'
           '<path d="M4 16h10" stroke="#FFB24A" stroke-width="2"/></svg>'
           '<svg class="x" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" stroke="#FFB24A" stroke-width="2"/></svg>')
_SECTIONS = (('views', 'Views'), ('run', 'Firmware'), ('examples', 'Examples'), ('boards', 'Boards'), ('faq', 'FAQ'))

HEADER = (
    '<header class="top obx-top">\n'
    ' <a class="obx-brand" href="#top" aria-label="Open Source Box, back to top">' + _MARK + '<span class="obx-wm">open source box</span></a>\n'
    ' <nav class="obx-nav" aria-label="Sections">'
    + ''.join('<a href="#%s"><i>%02d</i>%s</a>' % (k, n + 1, t) for n, (k, t) in enumerate(_SECTIONS)) +
    '</nav>\n'
    ' <a class="obx-signin" href="../#signin" data-ag="signin">Sign in</a>\n'
    ' <span class="obx-cta-wrap"><a class="obx-cta" href="../#workbench" data-ag="editor"><span>Open the lab</span>' + _ARROW + '</a></span>\n'
    ' <button type="button" class="obx-menu-btn" aria-expanded="false" aria-controls="obx-menu" aria-label="Open menu">' + _BURGER + '</button>\n'
    '</header>\n'
    '<div class="obx-menu" id="obx-menu" hidden>\n'
    ' <p class="lab">Menu</p>\n'
    ' <ol>' + ''.join('<li><a href="#%s"><i>%02d</i>%s</a></li>' % (k, n + 1, t) for n, (k, t) in enumerate(_SECTIONS)) + '</ol>\n'
    ' <div class="row"><a class="obx-cta" href="../#workbench" data-ag="editor"><span>Open the lab</span>' + _ARROW + '</a>'
    '<a class="obx-s" href="../#signin" data-ag="signin">Sign in</a></div>\n'
    ' <p class="tag">Microcontroller circuits<br>ESP32 · Raspberry Pi Pico · more boards coming</p>\n'
    '</div>')

FOOT_LOCKUP = '<span class="obx-ft-brand"><img src="../img/brand/lockup-dark.svg?v=' + BRAND_VERSION + '" alt="Open Source Box" height="52"></span>'

_HEADER_RE = re.compile(rb'<header class="top">.*?</header>', re.S)
_ICON_RE = re.compile(rb'<link rel="icon" href="data:[^>]*>')
_FOOT_OLD = b'<div class="ft"><span>Open Source Box</span>'
_HTML_OLD = b'<html lang="en" class="nojs">'


def landing_page(raw):
    """The Afterglow landing with the Open Corner header. If any anchor is missing the page comes back unchanged."""
    if (not _HEADER_RE.search(raw) or _FOOT_OLD not in raw or _HTML_OLD not in raw or b'</head>' not in raw
            or b'</body>' not in raw or b'obx-top' in raw):
        return raw
    body = raw.replace(_HTML_OLD, b'<html lang="en" class="nojs obx-landing" data-brand="opencorner">', 1)
    icons = _icons('../')
    if _ICON_RE.search(body):
        body = _ICON_RE.sub(lambda m: icons.rstrip(b'\n'), body, count=1)
    else:
        body = body.replace(b'</head>', icons + b'</head>', 1)
    body = _HEADER_RE.sub(lambda m: HEADER.encode(), body, count=1)
    body = body.replace(_FOOT_OLD, b'<div class="ft">' + FOOT_LOCKUP.encode(), 1)
    body = body.replace(b'</head>', _tail('../') + b'</head>', 1)
    return body
