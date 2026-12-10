#!/usr/bin/env python3
"""Build web/afterglow/ (the Afterglow landing) from the design source, 1:1.
Only paths, links and the product name change; markup, CSS and scene code are the design's."""
import re, pathlib
SRC = pathlib.Path('/workspace/circuitlab-design/H_afterglow.html')
OUT = pathlib.Path('/workspace/afterglow/repo/web/afterglow')
OUT.mkdir(exist_ok=True)
s = SRC.read_text()
css = s[s.index('<style>')+7:s.index('</style>')]
js = s[s.index('<script>', s.index('</footer>'))+8:s.rindex('</script>')]
html = s[:s.index('<style>')] + '<link rel="stylesheet" href="landing.css?v=1">' + s[s.index('</style>')+8:s.index('<script>', s.index('</footer>'))] + '<script src="landing.js?v=1"></script>' + s[s.rindex('</script>')+9:]

def paths(t):
    t = t.replace('H_assets/fonts/hanken-grotesk-latin-wght-normal.woff2', '../fonts/HankenGrotesk-var.woff2')
    t = t.replace('H_assets/fonts/jetbrains-mono-latin-wght-normal.woff2', '../fonts/JetBrainsMono-var.woff2')
    t = t.replace('H_assets/poster-', '../img/afterglow/poster-')
    t = t.replace('./H_assets/scene.min.js', '../vendor/afterglow/scene.min.js')
    t = t.replace('v2-assets/view-', '../img/afterglow/view-')
    return t
css, js, html = paths(css), paths(js), paths(html)

# Links: the design pointed at the live host; point them at this lab and tag them for the app.
html = re.sub(r'href="https://esp32lab\.duckdns\.org/\?ex=([a-z0-9_-]+)#workbench"',
              r'href="../?ex=\1#workbench" target="_top" data-ag="example" data-ex="\1"', html)
html = html.replace('href="https://esp32lab.duckdns.org"', 'href="../#workbench" target="_top" data-ag="editor"')
assert 'duckdns' not in html, 'unmapped live link'
# Product name (the design used a working name).
html = html.replace('<!-- NAMING NOTE for Hari: the live app is titled "Open Source Box"; "Circuit Lab" is the working name here. -->\n', '')
html = html.replace(' <p>Circuit Lab is part of Open Source Box, the name shown in the live app.</p>\n', '')
html = html.replace('<p>Design concept. Screenshots and facts come from the live app. 3D scene', '<p>3D scene')
html = html.replace('Virtual ESP32 lab · runs in your browser', 'Virtual microcontroller lab · runs in your browser')
html = html.replace('Circuit Lab', 'Open Source Box')
# Real app routes the design had no link for: sign in, the boards picker, the examples browser.
html = html.replace('<a href="#faq">FAQ</a></nav>\n <a class="btn btn-p"',
    '<a href="#faq">FAQ</a><a href="../#signin" target="_top" data-ag="signin">Sign in</a></nav>\n <a class="btn btn-p"', 1)
html = html.replace('<nav aria-label="Footer"><a href="../#workbench" target="_top" data-ag="editor">Open the lab</a><a href="#examples">Examples</a>',
    '<nav aria-label="Footer"><a href="../#workbench" target="_top" data-ag="editor">Open the lab</a><a href="../#examples" target="_top" data-ag="examples">Examples</a><a href="../#boards" target="_top" data-ag="boards">Boards</a><a href="../#signin" target="_top" data-ag="signin">Sign in</a>')
for b in ('ESP32 DevKit', 'Raspberry Pi Pico', 'Raspberry Pi Pico W'):
    html = html.replace('<h3>%s</h3>' % b, '<h3><a class="bl" href="../#boards" target="_top" data-ag="boards">%s</a></h3>' % b, 1)
html = html.replace('<a class="btn btn-p rv d1" href="../#workbench" target="_top" data-ag="editor">Open the lab <span aria-hidden="true">→</span></a>\n </div>',
    '<div class="ctas"><a class="btn btn-p rv d1" href="../#workbench" target="_top" data-ag="editor">Open the lab <span aria-hidden="true">→</span></a><a class="btn btn-g rv d1" href="../#examples" target="_top" data-ag="examples">Browse all examples</a></div>\n </div>', 1)
for k in ('data-ag="signin"', 'data-ag="boards"', 'data-ag="examples"'):
    assert k in html, k

js += r'''
/* Open Source Box wiring: inside the lab, hand the click to the app instead of reloading it. */
(function(){
 var inLab = window.parent !== window;
 try { inLab = inLab && !!window.parent.AfterglowSkin; } catch (e) { inLab = false; }
 document.addEventListener('click', function(e){
  var a = e.target.closest && e.target.closest('a[data-ag]');
  if (!a || !inLab || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  window.parent.AfterglowSkin.go(a.getAttribute('data-ag'), a.getAttribute('data-ex') || '');
 });
})();
'''
(OUT/'index.html').write_text(html)
(OUT/'landing.css').write_text('/* Afterglow landing: the design\'s stylesheet, unchanged apart from asset paths. */\n' + css + '''
/* Open Source Box additions: the extra CTAs sit in the design's .ctas row. */
.cta .ctas{margin-top:0}
.boards h3 a{color:inherit;text-decoration:none}.boards h3 a:hover{color:var(--amber,#ffb24a)}
''')
(OUT/'landing.js').write_text('/* Afterglow landing: the design\'s script, unchanged apart from asset paths, plus the lab wiring at the end. */\n' + js)
print('ok', len(html), len(css), len(js))
