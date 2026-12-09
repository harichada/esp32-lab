/* Board choice for the welcome pages.
 * Every example row is [key, name, group, board]. board is "esp32" or "pico".
 * tagAll writes the missing board so classic and Studio Dark read one list.
 * Pico is on unless ?pico=0 or <meta name="pico" content="0"> (SIM_PICO=0). */
(function (root) {
  const STORE = 'esp32lab.board';
  const INFO = {
    esp32: {
      id: 'esp32',
      title: 'ESP32 DevKit',
      line: 'Arduino sketches on the DevKit V1, from Blink through sensors and games.',
      starter: 'blink',
    },
    pico: {
      id: 'pico',
      title: 'Raspberry Pi Pico',
      line: 'RP2040 sketches in the browser. Pico Blink lights an LED on GP15 and the onboard LED.',
      starter: 'pico-blink',
    },
  };
  const LEVEL_ORDER = ['Start', 'Beginner', 'Intermediate', 'Advanced'];
  const LEVEL = {
    blank: 'Start',
    blink: 'Beginner', button: 'Beginner', pot: 'Beginner', potjs: 'Beginner',
    'pico-blink': 'Beginner', 'pico-button': 'Beginner', 'pico-pot': 'Beginner',
    fade: 'Intermediate', transistor: 'Intermediate', i2c: 'Intermediate', rc: 'Intermediate', spi: 'Intermediate',
    remote: 'Advanced',
  };
  const EASY = new Set(['esp32', 'pico', 'breadboard', 'led', 'resistor', 'pushbutton', 'key', 'potentiometer', 'buzzer', 'ground', 'vcc33', 'vcc5', 'label']);

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  function picoEnabled() {
    return !!(root.PicoBoards && root.PicoBoards.enabled && root.PicoBoards.enabled());
  }
  function list() {
    return (root.Examples && root.Examples.LIST) || [];
  }
  function tagAll() {
    if (root.Features && root.Examples) root.Features.pruneExamples(root.Examples, levelOf);
    for (const row of list()) {
      if (!row || row[3]) continue;
      row[3] = String(row[0] || '').indexOf('pico-') === 0 ? 'pico' : 'esp32';
    }
    return list();
  }
  function boardOf(key, row) {
    if (row && row[3]) return row[3];
    const board = String(key || '').indexOf('pico-') === 0 ? 'pico' : 'esp32';
    if (row) row[3] = board;
    return board;
  }
  function levelOf(key, parts) {
    if (LEVEL[key]) return LEVEL[key];
    const types = (parts || []).map((p) => p && p.type).filter((t) => t && t !== 'breadboard' && t !== 'label' && t !== 'ground' && t !== 'vcc33' && t !== 'vcc5');
    const extra = types.filter((t) => !EASY.has(t));
    if (extra.length >= 3 || types.length >= 8) return 'Advanced';
    if (extra.length || types.length >= 5) return 'Intermediate';
    return 'Beginner';
  }
  function examplesFor(board) {
    return tagAll().filter((row) => row && boardOf(row[0], row) === board).map((row) => ({
      key: row[0], name: row[1], group: row[2] || '', board: row[3],
    }));
  }
  function grouped(board) {
    const items = examplesFor(board).map((row) => {
      let parts = null;
      if (!LEVEL[row.key] && root.Examples && root.Examples.EX && root.Examples.EX[row.key]) {
        try { parts = root.Examples.EX[row.key]().parts; } catch (e) { parts = null; }
      }
      return Object.assign({}, row, { level: levelOf(row.key, parts) });
    });
    const groups = [];
    for (const level of LEVEL_ORDER) {
      const rows = items.filter((item) => item.level === level);
      if (rows.length) groups.push({ level: level, items: rows });
    }
    return groups;
  }
  // Guests and signed-in users see the same totals. The guest allow-list locks
  // opening an example; it does not change how many the card reports.
  function count(board) { return examplesFor(board).length; }
  function boardKind(proj) {
    const parts = proj && proj.parts;
    const list = Array.isArray(parts) ? parts : [];
    const esp = list.some((p) => p && p.type === 'esp32');
    const pico = list.some((p) => p && p.type === 'pico');
    if (esp) return 'esp32';
    if (pico || (proj && proj.board === 'pico')) return 'pico';
    return 'esp32';
  }
  function runAsLabel(kind) {
    return kind === 'pico' ? 'Arduino C++ (Pico emulator)' : 'Arduino C++ (ESP32)';
  }
  function available() { return picoEnabled() ? ['esp32', 'pico'] : ['esp32']; }
  function box() {
    return root.clStorage && root.clStorage.local ? root.clStorage.local : null;
  }
  function readStore() {
    try {
      const v = box() ? box().getItem(STORE) : '';
      return v === 'pico' || v === 'esp32' ? v : '';
    } catch (e) { return ''; }
  }
  function remember(id) {
    if (id !== 'esp32' && id !== 'pico') return;
    try { const saved = box(); if (saved) saved.setItem(STORE, id); } catch (e) { /* private mode */ }
  }
  function queryBoard() {
    try {
      const b = new URLSearchParams((root.location && root.location.search) || '').get('board');
      return b === 'pico' || b === 'esp32' ? b : '';
    } catch (e) { return ''; }
  }
  // A shared link's ?board= wins over the remembered choice. Drop it once the
  // person picks a card or presses Change board, so the next pick is the one
  // that stays. Other query keys (ex, ui, resume) are left alone.
  function clearBoardQuery() {
    try {
      if (!root.location || !root.history || !root.history.replaceState) return;
      const u = new URL(root.location.href);
      if (!u.searchParams.has('board')) return;
      u.searchParams.delete('board');
      root.history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (e) { /* the address can stay; memory is still written */ }
  }
  function choose(opts) {
    const o = opts || {};
    if (!o.pico) return { step: 'gallery', board: 'esp32', single: true };
    const query = o.query === 'pico' || o.query === 'esp32' ? o.query : '';
    const memory = o.memory === 'pico' || o.memory === 'esp32' ? o.memory : '';
    if (query) return { step: 'gallery', board: query, single: false };
    if (memory) return { step: 'gallery', board: memory, single: false };
    return { step: 'pick', board: '', single: false };
  }
  function resolve(forcePick) {
    const choice = choose({ pico: picoEnabled(), query: queryBoard(), memory: readStore() });
    if (forcePick && !choice.single) return { step: 'pick', board: '', single: false };
    return choice;
  }
  function dots(x, y, n, gap) {
    let s = '';
    for (let i = 0; i < n; i++) s += '<circle cx="' + (x + i * gap) + '" cy="' + y + '" r="2.1"/>';
    return s;
  }
  let previewSequence = 0;
  function art(id) {
    const P = root.Parts;
    const spec = P && P.T && P.T[id === 'pico' ? 'pico' : 'esp32'];
    if (spec && root.document) {
      const part = { id: 'board-preview', type: spec.type, x: 0, y: 0, rot: 0, props: Object.assign({}, spec.props) };
      const box = P.gfxBox(part);
      if (box) {
        const prefix = 'board-preview-' + (++previewSequence) + '-';
        const defs = root.document.querySelector('#stage defs');
        let drawing = (defs ? '<defs>' + defs.innerHTML + '</defs>' : '') + spec.svg(part, null);
        drawing = drawing.replace(/id="([^"]+)"/g, (_, name) => 'id="' + prefix + name + '"')
          .replace(/url\(#([^)]*)\)/g, (_, name) => 'url(#' + prefix + name + ')')
          .replace(/\sdata-pin="[^"]*"/g, '');
        return '<svg class="board-art board-render" viewBox="' + [box.x - 16, box.y - 16, box.w + 32, box.h + 32].join(' ') +
          '" aria-hidden="true" focusable="false">' + drawing + '</svg>';
      }
    }
    if (id === 'pico') {
      return '<svg class="board-art" viewBox="0 0 168 78" aria-hidden="true"><rect x="28" y="16" width="128" height="46" rx="6" fill="#1f6b45"/><rect x="10" y="30" width="20" height="18" rx="2" fill="#d5dbe3"/>' +
        '<g fill="#e7edf4">' + dots(40, 22, 12, 9) + dots(40, 56, 12, 9) + '</g></svg>';
    }
    return '<svg class="board-art" viewBox="0 0 168 78" aria-hidden="true"><rect x="46" y="10" width="76" height="58" rx="4" fill="#243044"/><rect x="68" y="2" width="32" height="10" rx="2" fill="#d5dbe3"/>' +
      '<g fill="#e7edf4">' + dots(54, 16, 8, 8) + dots(54, 62, 8, 8) + '</g></svg>';
  }
  function cardExtras(id) {
    const host = root.LearnHost;
    if (!host || !host.forCard) return '';
    try { return host.forCard(id) || ''; } catch (e) { return ''; }
  }
  function pickerBar() {
    const host = root.LearnHost;
    if (!host || !host.bar) return '';
    try { return host.bar() || ''; } catch (e) { return ''; }
  }
  function cardsHtml(cls) {
    const cards = available().map((id) => {
      const info = INFO[id];
      const n = count(id);
      const draw = (root.Boards && root.Boards.art) || art;
      const button = '<button type="button" class="' + cls + '" data-board="' + id + '">' + draw(id) +
        '<span class="board-copy"><strong>' + esc(info.title) + '</strong><span class="board-line">' + esc(info.line) + '</span>' +
        '<span class="board-count">' + n + ' example' + (n === 1 ? '' : 's') + '</span>' +
        '<span class="board-enter">Explore this board <span aria-hidden="true">&#8594;</span></span></span></button>';
      const extra = cardExtras(id);
      if (!extra) return button;
      return '<div class="board-slot">' + button + '<div class="learn-card-links">' + extra + '</div></div>';
    }).join('');
    const bar = pickerBar();
    return (bar ? '<div class="learn-bar">' + bar + '</div>' : '') + cards;
  }
  function galleryHtml(board, tileClass) {
    return grouped(board).map((group) => {
      const tiles = group.items.map((item) =>
        '<button type="button" class="' + tileClass + '" data-ex="' + esc(item.key) + '"><span class="board-count">' + esc(group.level) + '</span><strong>' + esc(item.name) + '</strong></button>'
      ).join('');
      return '<h3 class="board-level">' + esc(group.level) + '</h3><div class="board-grid">' + tiles + '</div>';
    }).join('');
  }
  function presentation(board) {
    const info = INFO[board] || INFO.esp32;
    return '<div class="board-focus"><div class="board-focus-copy"><h3>' + esc(info.title) + '</h3>' +
      '<p>' + esc(info.line) + '</p><span class="board-mode">' +
      (board === 'pico' ? 'JavaScript · Browser simulation' : 'Arduino C++ · Virtual ESP32') +
      '</span></div><div class="board-focus-art" aria-label="' + esc(info.title) + ' preview">' +
      art(board) + '</div></div>';
  }

  /** The shared Examples dialog replaces the start screen's example cards when its switch is on. */
  function browserOn() {
    return !!(root.ExamplesBrowser && root.Features && root.Features.on('exbrowser'));
  }
  let homeForce = false;
  function hideHome() {
    const el = root.document && root.document.getElementById('boardHome');
    if (el) el.hidden = true;
  }
  function paintHome(opts) {
    const el = root.document.getElementById('boardHome');
    if (!el) return;
    const choice = resolve(homeForce);
    const lead = el.querySelector('#boardHomeLead');
    const body = el.querySelector('#boardHomeBody');
    if (choice.step === 'pick') {
      if (lead) lead.textContent = 'Pick a board. Then you only see that board’s examples.';
      body.innerHTML = '<div class="board-pick">' + cardsHtml('board-choice') + '</div>';
    } else {
      const info = INFO[choice.board] || INFO.esp32;
      if (lead) lead.textContent = info.line;
      const starter = choice.board === 'pico'
        ? '<button type="button" class="board-choice board-primary" data-ex="pico-blink"><strong>Open Pico Blink</strong><span class="board-line">The starter sketch. It blinks an LED on GP15 and the onboard LED on GP25.</span></button>'
        : '<button type="button" class="board-choice board-primary" data-ex="blink"><strong>Open Blink</strong><span class="board-line">The starter sketch. It blinks the LED on GPIO 2.</span></button>';
      tagAll();
      const starterOff = !!(root.Features && root.Features.exampleBlocked(info.starter));
      const change = choice.single ? '' : '<button type="button" data-change="1">Change board</button>';
      body.innerHTML = presentation(choice.board) + '<div class="board-actions">' + (starterOff ? '' : starter) +
        '<button type="button" data-blank="' + choice.board + '">New blank project</button>' + change +
        (browserOn() ? '<button type="button" data-browse="' + esc(choice.board) + '">Browse examples <span aria-hidden="true">&#8594;</span></button>' : '') +
        '</div>' + (browserOn() ? '' : '<div class="board-groups" id="boardGallery">' + galleryHtml(choice.board, 'board-ex') + '</div>');
    }
    if (root.LearnHost && root.LearnHost.attach) root.LearnHost.attach(body, choice);
    const first = body.querySelector('button');
    if (first && !(opts && opts.refocus === false)) first.focus();
  }
  function refreshHome() {
    const el = root.document && root.document.getElementById('boardHome');
    if (!el || el.hidden) return;
    paintHome({ refocus: false });
  }
  async function onHomeClick(e) {
    const t = e.target.closest && e.target.closest('[data-board],[data-change],[data-blank],[data-ex],[data-editor],[data-browse]');
    if (!t) return;
    if (t.hasAttribute('data-browse')) {
      const picked = t.getAttribute('data-browse');
      root.ExamplesBrowser.open({ board: picked, opened: () => { remember(picked); hideHome(); } });
      return;
    }
    if (t.hasAttribute('data-editor')) {
      if (root.app && !root.app.proj) {
        try {
          await root.app.ensureExamples();
          if (!root.app.importProject(root.Examples.newBlank(readStore() || 'esp32'))) return;
        } catch (err) {
          console.warn('Could not open the editor', err);
          root.app.cmd.toast('Could not open the editor. Please try again.', true);
          return;
        }
      }
      hideHome();
      const stage = root.document.getElementById('stage');
      if (stage) stage.focus();
      return;
    }
    if (t.hasAttribute('data-change')) { clearBoardQuery(); homeForce = true; paintHome(); return; }
    if (t.dataset.board) { clearBoardQuery(); homeForce = false; remember(t.dataset.board); paintHome(); return; }
    const board = resolve(false).board || 'esp32';
    if (t.dataset.blank) {
      remember(t.dataset.blank);
      hideHome();
      try {
        const proj = root.Examples.newBlank(t.dataset.blank);
        if (root.app && root.app.importProject) root.app.importProject(proj);
      } catch (err) { console.warn(err); }
      return;
    }
    if (t.dataset.ex) {
      remember(board);
      hideHome();
      if (root.app && root.app.cmd && root.app.cmd.loadExample) root.app.cmd.loadExample(t.dataset.ex);
    }
  }
  function mount(parent) {
    const doc = root.document;
    if (!doc) return null;
    let el = doc.getElementById('boardHome');
    if (!el) {
      el = doc.createElement('section');
      el.id = 'boardHome';
      el.setAttribute('aria-labelledby', 'boardHomeTitle');
      el.innerHTML = '<div class="board-wrap"><div class="board-home-head"><div><h2 id="boardHomeTitle">Start a circuit</h2>' +
        '<p id="boardHomeLead" class="board-line"></p></div><button type="button" class="board-editor" data-editor>Open editor ' +
        '<span aria-hidden="true">&#8599;</span></button></div><div id="boardHomeBody"></div>' +
        '<p class="board-home-note">Your bench, your pace. Place a part, connect its pins, and bring your code to life.</p></div>';
      (parent || doc.getElementById('main') || doc.body).appendChild(el);
      el.addEventListener('click', onHomeClick);
    }
    el.hidden = false;
    paintHome();
    return el;
  }

  const api = {
    STORE: STORE, INFO: INFO, LEVEL: LEVEL,
    picoEnabled: picoEnabled, tagAll: tagAll, boardOf: boardOf, levelOf: levelOf,
    examplesFor: examplesFor, grouped: grouped, count: count, boardKind: boardKind, runAsLabel: runAsLabel, available: available,
    readStore: readStore, remember: remember, queryBoard: queryBoard, clearBoardQuery: clearBoardQuery, choose: choose, resolve: resolve,
    art: art, cardsHtml: cardsHtml, galleryHtml: galleryHtml, presentation: presentation, mount: mount, refreshHome: refreshHome, hideHome: hideHome,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Boards = api;
  if (root.document) {
    const button = root.document.getElementById('bBoards');
    if (button) button.addEventListener('click', () => mount());
  }
})(typeof window !== 'undefined' ? window : globalThis);
