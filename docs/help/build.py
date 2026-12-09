#!/usr/bin/env python3
"""Turn the help Markdown in this folder into the static pages under web/help.

Run from anywhere:  python3 docs/help/build.py
Needs the `markdown` package (pip install markdown). The pages use no scripts and no inline styles.
A line `[screenshot: description]` becomes a picture when SHOTS names a file that exists in web/help/img,
as does `[screenshot: file.jpg | alt text | caption]`;
otherwise the line is left out of the page.
"""
import html
import re
from pathlib import Path

import markdown

SRC = Path(__file__).resolve().parent
OUT = SRC.parent.parent / 'web' / 'help'
SHOTS = {
    'landing page with the Glass HUD bar and the Boards 3D explorer': 'landing.png',
    'Start a circuit with the ESP32 DevKit and Raspberry Pi Pico cards': 'fig-11.jpg',
    'Start a circuit after ESP32 is picked, showing Open Blink': 'board-picked.png',
    'the editor with the Blink example open': 'editor-blink.png',
    'Blink running, with the status badge and the lit LED': 'running.png',
    'the Code panel with a sketch and the Run as menu': 'fig-16.jpg',
    'the top bar while running, showing Stop and the status badge': 'topbar-running.png',
    'the Serial panel while Blink is running': 'serial.png',
    'the New blank project chooser with its three options': 'new-blank.png',
    'the My Projects window with a few projects': 'my-projects.png',
    'the sign-in window with Continue with Google, Continue with GitHub and the Email address box': 'sign-in.png',
    'phone Workbench with the bottom bar': 'phone-bottom-bar.png',
    'the phone More sheet': 'phone-more.png',
}
PHONE = {'fig-30.jpg', 'phone-bottom-bar.png', 'phone-more.png'}


def page_name(md_name):
    return 'index.html' if md_name.startswith('00-') else md_name[:-3] + '.html'


def figure(match):
    text = match.group(1).strip()
    caption = ''
    if '|' in text:  # [screenshot: file.jpg | alt text | caption]
        name, text, caption = [p.strip() for p in (text.split('|') + ['', ''])[:3]]
    else:
        name = SHOTS.get(text)
    if not name or not (OUT / 'img' / name).exists():
        return ''
    cls = ' class="phone"' if name in PHONE else ''
    alt = html.escape(text[0].upper() + text[1:], quote=True)
    cap = '<figcaption>%s</figcaption>' % html.escape(caption) if caption else ''
    return '<figure%s><img src="img/%s" alt="%s" loading="lazy">%s</figure>' % (cls, name, alt, cap)


def _host_relative(match):
    """A bare live-site URL becomes a host-relative markdown link.

    Help is served on every public hostname, so a page must not send the reader
    to one of them.
    """
    tail = match.group(1)[len('https://esp32lab.duckdns.org'):]
    if tail.startswith('?') or tail.startswith('#'):
        path = '/' + tail
    elif not tail:
        path = '/'
    elif tail.startswith('/'):
        path = tail
    else:
        return match.group(0)
    return '[%s](%s)' % (path, path)


def build():
    files = sorted(SRC.glob('[0-9][0-9]-*.md'))
    titles = {}
    for f in files:
        titles[f.name] = f.read_text(encoding='utf-8').split('\n', 1)[0].lstrip('# ').strip()
    OUT.mkdir(parents=True, exist_ok=True)
    for f in files:
        text = f.read_text(encoding='utf-8')
        text = re.sub(r'^\[screenshot: (.+?)\]\s*$', figure, text, flags=re.M)
        text = re.sub(r'\]\((\d\d-[a-z0-9-]+\.md)(#[a-z0-9-]+)?\)', lambda m: '](' + page_name(m.group(1)) + (m.group(2) or '') + ')', text)
        text = re.sub(r'(?<![\(<"`])(https://esp32lab\.duckdns\.org[^\s)<]*)', _host_relative, text)
        body = markdown.markdown(text, extensions=['tables', 'toc', 'sane_lists', 'fenced_code'], output_format='html5')
        nav = ''.join('<li><a href="%s"%s>%s</a></li>' % (page_name(n), ' aria-current="page"' if n == f.name else '', html.escape(t)) for n, t in titles.items())
        title = html.escape(titles[f.name])
        page = ('<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
                '<title>%s</title><link rel="stylesheet" href="help.css?v=4"></head>\n<body>\n'
                '<a class="skip" href="#content">Skip to the page</a>\n'
                '<header><a class="lab" href="../">Open the lab</a><span class="name">Open Source Box help</span></header>\n'
                '<div class="wrap"><nav aria-label="Help pages"><ul>%s</ul></nav>\n<main id="content">\n%s\n</main></div>\n'
                '<footer>Open Source Box. &copy; 2026 Hari Kishore Chada. Not affiliated with or endorsed by Espressif Systems, Raspberry Pi Ltd, Arduino SA, or Wokwi. '
                '<a href="../notices.html">Open-source notices</a></footer>\n</body></html>\n') % (title if f.name.startswith('00-') else title + ' · Open Source Box help', nav, body)
        (OUT / page_name(f.name)).write_text(page, encoding='utf-8')
    return len(files)


if __name__ == '__main__':
    print('wrote', build(), 'pages to', OUT)
