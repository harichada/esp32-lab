/* Night Bench. Loaded only when data-ui="4". The skin, the landing, and the board drawings stay here. */
(function (root) {
  function isAppHome(path) {
    let p = String(path || '/');
    if (p.charAt(0) !== '/') p = '/' + p;
    p = p.replace(/\/index\.html$/, '/');
    if (p === '/' || p.charAt(p.length - 1) === '/') return true;
    const last = p.slice(p.lastIndexOf('/') + 1);
    return last.indexOf('.') < 0;
  }
  root.NightBench = { isAppHome: isAppHome };
  if (typeof module !== 'undefined' && module.exports) module.exports = { isAppHome: isAppHome };

  const doc = root.document;
  if (!doc || doc.documentElement.getAttribute('data-ui') !== '4') return;

  function mark() {
    if (doc.body) doc.body.dataset.ui4 = '1';
  }
  if (doc.body) mark();
  else doc.addEventListener('DOMContentLoaded', mark);

  function on() {
    return doc.documentElement.getAttribute('data-ui') === '4';
  }

  function hook(name, wrap) {
    let value = root[name];
    try {
      Object.defineProperty(root, name, {
        configurable: true,
        enumerable: true,
        get: function () { return value; },
        set: function (next) { value = wrap(next); },
      });
    } catch (e) { /* already sealed; wrap the current value only */ }
    if (value) value = wrap(value);
  }

  hook('Compare', function (api) {
    if (!api || api.__night || typeof api.open !== 'function') return api;
    const orig = api.open.bind(api);
    api.open = function () {
      const panel = orig();
      if (!on() || !root.BoardArt) return panel;
      const body = doc.querySelector('#learnBody');
      if (body && !body.querySelector('.night-boards')) {
        const row = doc.createElement('div');
        row.className = 'night-boards';
        row.innerHTML = root.BoardArt.lesson('esp32') + root.BoardArt.lesson('pico');
        body.insertBefore(row, body.firstChild);
      }
      return panel;
    };
    api.__night = true;
    return api;
  });

  function paintBoards() {
    const Boards = root.Boards;
    const Art = root.BoardArt;
    if (!Boards || !Art || Boards.__night) return;
    if (typeof Boards.art === 'function') {
      const orig = Boards.art.bind(Boards);
      Boards.art = function (id) {
        if (!on() || root.Parts && root.Parts.T[id]) return orig(id);
        return Art.card(id);
      };
    }
    Boards.__night = true;
    if (typeof Boards.refreshHome === 'function') Boards.refreshHome();
  }
  paintBoards();

  function tipKind() {
    const chip = doc.getElementById('projKind');
    if (!chip) return;
    const apply = function () {
      const text = (chip.textContent || '').trim();
      if (text) chip.setAttribute('title', text);
    };
    apply();
    if (typeof MutationObserver === 'function') {
      new MutationObserver(apply).observe(chip, { childList: true, characterData: true, subtree: true });
    }
  }
  tipKind();

  function keepStatus() {
    const st = doc.getElementById('status');
    const pill = doc.getElementById('stText');
    if (!st || !pill || typeof MutationObserver !== 'function') return;
    let busy = false;
    const apply = function () {
      if (busy) return;
      const full = (st.getAttribute('title') || pill.getAttribute('aria-label') || '').trim();
      const shown = (pill.textContent || '').trim();
      if (!full) return;
      busy = true;
      if (st.getAttribute('title') !== full) st.setAttribute('title', full);
      if (pill.getAttribute('aria-label') !== full) pill.setAttribute('aria-label', full);
      const tick = doc.getElementById('mTicker');
      if (tick && tick.getAttribute('title') !== full) tick.setAttribute('title', full);
      if (shown && shown.length < full.length && full.toLowerCase().indexOf(shown.toLowerCase()) === 0 && pill.textContent !== full) {
        pill.textContent = full;
      }
      busy = false;
    };
    apply();
    new MutationObserver(apply).observe(pill, { childList: true, characterData: true, subtree: true });
    new MutationObserver(apply).observe(st, { attributes: true, attributeFilter: ['title'] });
  }
  keepStatus();

  doc.addEventListener('click', function (e) {
    const btn = e.target.closest && e.target.closest('.ba-legend-btn');
    if (!btn || !on()) return;
    const id = btn.getAttribute('data-legend');
    const fig = btn.closest('.ba-fig');
    if (!fig) return;
    fig.querySelectorAll('.learn-spot').forEach(function (spot) {
      spot.classList.toggle('is-hint', spot.getAttribute('data-spot') === id);
    });
    fig.querySelectorAll('.ba-legend-btn').forEach(function (item) {
      item.setAttribute('aria-pressed', item === btn ? 'true' : 'false');
    });
  });

  function store() {
    return root.clStorage && root.clStorage.local ? root.clStorage.local : root.localStorage;
  }
  function session() {
    return root.clStorage && root.clStorage.session ? root.clStorage.session : root.sessionStorage;
  }
  function hasSavedWork() {
    try {
      const ls = store();
      if (!ls) return false;
      if (ls.getItem('esp32lab.current.v1')) return true;
      const raw = ls.getItem('esp32lab.projects.v1');
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return data.length > 0;
      return !!(data && typeof data === 'object' && Object.keys(data).length);
    } catch (e) { return false; }
  }
  function workspaceQuery() {
    const q = new URLSearchParams(root.location.search);
    const keys = ['ex', 'resume', 'p', 'board', 'lessons', 'compare', 'missions'];
    for (let i = 0; i < keys.length; i++) if (q.get(keys[i])) return true;
    return false;
  }
  function skipped() {
    try { return session() && session().getItem('esp32lab.night.skip') === '1'; }
    catch (e) { return false; }
  }
  function showLanding() {
    if (!on() || !root.BoardArt) return false;
    const path = root.location.pathname || '/';
    const home = isAppHome(path);
    if (!home || workspaceQuery() || hasSavedWork() || skipped()) return false;
    return true;
  }
  function dismiss(boardId) {
    try { if (session()) session().setItem('esp32lab.night.skip', '1'); } catch (e) {}
    const land = doc.getElementById('nightLand');
    if (land) land.hidden = true;
    if (!boardId) return;
    const hit = doc.querySelector('#boardHome [data-board="' + boardId + '"]');
    if (hit) { hit.click(); return; }
    if (root.Boards && root.Boards.remember) root.Boards.remember(boardId);
    if (root.Boards && root.Boards.mount) root.Boards.mount();
    const again = doc.querySelector('#boardHome [data-board="' + boardId + '"]');
    if (again) again.click();
  }
  function mountLanding() {
    if (!showLanding() || doc.getElementById('nightLand')) return;
    const Art = root.BoardArt;
    const boards = root.Boards && root.Boards.available ? root.Boards.available() : ['esp32', 'pico'];
    const cards = root.Boards && root.Boards.catalogHtml ? root.Boards.catalogHtml('night-card board-choice') : boards.map(function (id) {
      const info = root.Boards && root.Boards.INFO ? root.Boards.INFO[id] : null;
      const title = info ? info.title : id;
      const line = info ? info.line : '';
      return '<button type="button" class="night-card" data-night-board="' + Art.esc(id) + '">' +
        (root.Boards && root.Boards.art ? root.Boards.art(id) : Art.card(id)) +
        '<span class="night-card-copy"><strong>' + Art.esc(title) + '</strong><span>' + Art.esc(line) + '</span></span></button>';
    }).join('');
    const land = doc.createElement('section');
    land.id = 'nightLand';
    land.setAttribute('aria-labelledby', 'nightLandTitle');
    land.innerHTML =
      '<a class="night-skip" href="#main">Skip to editor</a>' +
      '<div class="night-hero">' +
        '<p class="night-kicker">Night Bench</p>' +
        '<h1 id="nightLandTitle">Wire it. Run it.</h1>' +
        '<p class="night-lead">A hands-on bench for ESP32 and Pico sketches. Pick a board, explore its pins, and start building.</p>' +
        '<div class="night-hero-art">' + (root.Boards && root.Boards.productArt ? root.Boards.productArt('esp32') : Art.hero('esp32')) + '</div>' +
      '</div>' +
      '<div class="night-pick"><h2>Pick a board</h2><div class="night-cards">' + cards + '</div></div>';
    doc.body.appendChild(land);
    land.addEventListener('click', async function (e) {
      const skip = e.target.closest && e.target.closest('.night-skip');
      const card = e.target.closest && e.target.closest('[data-night-board],[data-board],[data-blank]');
      if (skip) { e.preventDefault(); dismiss(''); return; }
      if (card && card.dataset.blank) {
        try {
          if (await root.app.importProject(root.Boards.blankProject(card.dataset.blank))) { dismiss(''); root.Boards.hideHome(); }
        } catch (error) { console.warn(error); root.app.cmd.toast('Could not start this board. Please try again.', true); }
      } else if (card) dismiss(card.dataset.board || card.getAttribute('data-night-board'));
    });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mountLanding);
  else mountLanding();
})(typeof window !== 'undefined' ? window : globalThis);
