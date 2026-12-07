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
    return kind === 'pico' ? 'Arduino C++ (Pico)' : 'Arduino C++ (ESP32)';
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
  function scopeDrawing(drawing, prefix) {
    return drawing.replace(/id="([^"]+)"/g, (_, name) => 'id="' + prefix + name + '"')
      .replace(/url\(#([^)]*)\)/g, (_, name) => 'url(#' + prefix + name + ')')
      .replace(/((?:xlink:)?href)="#([^"]+)"/g, (_, attr, name) => attr + '="#' + prefix + name + '"')
      .replace(/\sdata-pin="[^"]*"/g, '');
  }
  function art(id, variant) {
    const P = root.Parts;
    const spec = P && P.T && P.T[id === 'pico' || id === 'picow' ? 'pico' : 'esp32'];
    if (spec && root.document) {
      const part = { id: 'board-preview', type: spec.type, x: 0, y: 0, rot: 0, props: Object.assign({}, spec.props) };
      if (id === 'picow' || variant === 'picow') part.props.variant = 'picow';
      const box = P.gfxBox(part);
      if (box) {
        const prefix = 'board-preview-' + (++previewSequence) + '-';
        const defs = root.document.querySelector('#stage defs');
        let drawing = (defs ? '<defs>' + defs.innerHTML + '</defs>' : '') + spec.svg(part, null);
        drawing = scopeDrawing(drawing, prefix);
        return '<svg class="board-art board-render" viewBox="' + [box.x - 16, box.y - 16, box.w + 32, box.h + 32].join(' ') +
          '" aria-hidden="true" focusable="false">' + drawing + '</svg>';
      }
    }
    if (id === 'pico' || id === 'picow') {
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
  function productArt(id) {
    return '<span class="board-product" aria-hidden="true">' + art(id) +
      '<img src="assets/boards/' + esc(id) + '.webp?v=2" width="1500" height="960" alt="" decoding="async"></span>';
  }
  function blankProject(id) {
    if (!['esp32', 'pico', 'picow'].includes(id)) throw new Error('Unsupported board choice');
    if (id !== 'esp32' && !picoEnabled()) throw new Error('Pico boards are disabled.');
    const project = root.Examples.newBlank(id === 'picow' ? 'pico' : id);
    if (id === 'picow') {
      const board = project.parts.find(part => part.type === 'pico');
      if (!board) throw new Error('The Pico board could not be created.');
      board.props.variant = 'picow';
      project.name = 'New Pico W project';
    }
    return project;
  }
  function cardsHtml(cls, catalog) {
    const ids = available();
    if (catalog && picoEnabled()) ids.push('picow');
    const cards = ids.map((id) => {
      const info = id === 'picow' ? {
        title: 'Raspberry Pi Pico W',
        line: 'Pico W layout. Browser simulation; radio is not emulated.',
      } : INFO[id];
      const n = count(id === 'picow' ? 'pico' : id);
      const draw = (root.Boards && root.Boards.art) || art;
      const action = id === 'picow' ? 'data-blank="picow"' : 'data-board="' + id + '"';
      const button = '<button type="button" class="' + cls + '" data-catalog-id="' + id + '" ' + action + '>' + (catalog ? productArt(id) : draw(id)) +
        '<span class="board-copy"><strong>' + esc(info.title) + '</strong><span class="board-line">' + esc(info.line) + '</span>' +
        '<span class="board-count">' + (id === 'esp32' ? 'Arduino C++' : 'Browser JavaScript') + ' &middot; ' + n + ' example' + (n === 1 ? '' : 's') + '</span>' +
        '<span class="board-enter">' + (id === 'picow' ? 'Start a Pico W circuit' : 'Explore this board') + ' <span aria-hidden="true">&#8594;</span></span></span></button>';
      const extra = id === 'picow' ? '' : cardExtras(id);
      if (!extra && !catalog) return button;
      return '<div class="board-slot">' + button + (extra ? '<div class="learn-card-links">' + extra + '</div>' : '') + '</div>';
    }).join('');
    const bar = pickerBar();
    return (bar ? '<div class="learn-bar">' + bar + '</div>' : '') + cards;
  }
  function catalogHtml(cls) { return '<div class="board-catalog board-pick" aria-label="Supported boards">' + cardsHtml(cls || 'board-choice', true) + '</div>'; }
  function circuitPreview(project) {
    const P = root.Parts;
    if (!P || !project || !Array.isArray(project.parts)) throw new Error('Circuit artwork is unavailable');
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    const layer = part => P.T[part.type] && Number.isFinite(P.T[part.type].layer) ? P.T[part.type].layer : 2;
    const parts = [...project.parts].sort((a, b) => layer(a) - layer(b));
    const shapes = parts.map(part => {
      const spec = P.T[part.type];
      if (!spec) throw new Error('Missing artwork: ' + part.type);
      const box = P.gfxBox(part);
      if (!box) throw new Error('Missing bounds: ' + part.type);
      add(box.x, box.y); add(box.x + box.w, box.y + box.h);
      return '<g class="example-preview-part" data-preview-type="' + esc(part.type) + '" transform="' +
        esc(P.partTransform(part)) + '">' + spec.svg(part, null) + '</g>';
    }).join('');
    const wires = (project.wires || []).map(wire => {
      const points = [wire.a, ...(wire.pts || []), wire.b];
      points.forEach(point => add(point.x, point.y));
      const color = (root.WIRE_COLORS || {})[wire.color] || wire.color || '#3ddc84';
      const path = root.Editor ? root.Editor.roundPath(points) : 'M' + points.map(p => p.x + ' ' + p.y).join(' L');
      return '<path class="example-preview-wire" d="' + esc(path) + '" fill="none" stroke="' + esc(color) +
        '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>';
    }).join('');
    if (!parts.length) return '<span class="example-preview-empty">Empty circuit</span>';
    const defs = root.document && root.document.querySelector('#stage defs');
    const drawing = scopeDrawing((defs ? '<defs>' + defs.innerHTML + '</defs>' : '') + shapes + wires,
      'circuit-preview-' + (++previewSequence) + '-');
    return '<svg class="example-circuit" viewBox="' + [x0 - 20, y0 - 20, x1 - x0 + 40, y1 - y0 + 40].join(' ') +
      '" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">' + drawing + '</svg>';
  }
  function galleryHtml(board, tileClass, query) {
    const info = INFO[board] || INFO.esp32;
    const prefix = 'examples-' + (++previewSequence);
    const search = String(query || '').trim().toLowerCase();
    const tabs = available().map(id => '<button type="button" role="tab" id="' + prefix + '-' + id +
      '" data-board-tab="' + id + '" aria-selected="' + (id === board) + '" tabindex="' + (id === board ? '0' : '-1') +
      '" aria-controls="' + prefix + '-panel">' + esc(INFO[id].title) + '<span>' + count(id) + '</span></button>').join('');
    const rows = examplesFor(board).map(item => {
      let project = null;
      try { project = root.Examples.EX[item.key](); }
      catch (error) { console.warn('Example details unavailable:', item.key, error); }
      const notes = String(project && project.notes || '').replace(/\s+/g, ' ');
      if (search && !(item.name + ' ' + notes).toLowerCase().includes(search)) return '';
      const parts = project && project.parts || [];
      const level = levelOf(item.key, parts);
      const locked = !!(root.GuestParts && root.GuestParts.exampleLocked(item.key));
      const mode = project && project.mode === 'js' ? 'Browser JavaScript'
        : project && project.mode === 'circuit' ? 'Circuit only' : 'Arduino C++';
      return '<tr role="row" data-level="' + esc(level) + '"><td role="cell" class="example-preview-cell"><button type="button" class="example-open ' +
        esc(tileClass || '') + '" data-ex="' + esc(item.key) + '" aria-label="Open circuit: ' + esc(item.name) + '">' +
        '<span class="example-preview" data-example-preview="' + esc(item.key) + '" aria-hidden="true">Loading preview…</span>' +
        '<span class="example-open-label">' + (locked ? 'Sign in to open' : 'Open circuit') +
        '<span aria-hidden="true">&#8594;</span></span></button></td>' +
        '<th role="rowheader" scope="row" class="example-description"><strong>' + esc(item.name) + '</strong>' +
        (notes ? '<p>' + esc(notes) + '</p>' : '') + '<span class="example-mode">' + esc(mode) + '</span>' +
        '<span class="example-counts">' + parts.filter(p => p.type !== 'breadboard' && p.type !== 'label').length +
        ' parts · ' + (project && project.wires || []).length + ' wires</span></th>' +
        '<td role="cell" class="example-level"><span class="board-count example-level-tag">' + esc(level) + '</span>' +
        (locked ? '<span class="example-lock">Sign in required</span>' : '') + '</td></tr>';
    }).filter(Boolean);
    const levels = ['', 'Beginner', 'Intermediate', 'Advanced'].map(level =>
      '<button type="button" data-level-filter="' + level + '" aria-pressed="' + !level + '">' + (level || 'All levels') + '</button>').join('');
    return '<section class="example-catalog" data-example-board="' + esc(board) + '"><div class="example-tools">' +
      '<div class="example-board-tabs" role="tablist" aria-label="Example boards">' + tabs + '</div>' +
      '<div class="example-discovery"><div class="example-level-filters" role="group" aria-label="Experience level">' +
      levels + '</div><span class="example-filter-status" role="status" aria-live="polite"></span></div></div>' +
      '<div role="tabpanel" id="' + prefix + '-panel" aria-labelledby="' + prefix + '-' + board +
      '" tabindex="0"><table class="example-table" role="table"><caption class="sr-only">' + esc(info.title) +
      ' circuit examples</caption><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Circuit preview</th>' +
      '<th scope="col" role="columnheader">Example</th><th scope="col" role="columnheader">Level</th></tr></thead>' +
      '<tbody role="rowgroup">' + rows.join('') + '</tbody></table>' +
      '<p class="example-empty" role="status"' + (rows.length ? ' hidden' : '') +
      '>No examples match. Try another search, experience level, or board.</p>' +
      '</div></section>';
  }
  function applyExampleLevel(catalog, level) {
    let visible = 0;
    for (const row of catalog.querySelectorAll('tbody tr[data-level]')) {
      row.hidden = !!level && row.dataset.level !== level;
      if (!row.hidden) visible++;
    }
    catalog.querySelectorAll('[data-level-filter]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.levelFilter === level)));
    const status = catalog.querySelector('.example-filter-status');
    if (status) status.textContent = visible + ' of ' + count(catalog.dataset.exampleBoard) + ' circuits';
    const empty = catalog.querySelector('.example-empty');
    if (empty) empty.hidden = visible > 0;
    if (catalog.parentElement) catalog.parentElement.dataset.exampleLevel = level;
  }
  const previewObservers = new WeakMap();
  let browserGeneration = 0;
  function hydrateGallery(container) {
    if (!container) return;
    const previous = previewObservers.get(container);
    if (previous) previous.disconnect();
    container.querySelectorAll('.example-catalog').forEach(catalog =>
      applyExampleLevel(catalog, catalog.parentElement && catalog.parentElement.dataset.exampleLevel || ''));
    const draw = element => {
      try {
        element.innerHTML = circuitPreview(root.Examples.EX[element.dataset.examplePreview]());
        element.dataset.previewReady = '1';
      } catch (error) {
        element.textContent = 'Circuit preview unavailable';
        element.dataset.previewReady = 'error';
        console.warn('Circuit preview failed:', element.dataset.examplePreview, error);
      }
    };
    const pending = [...container.querySelectorAll('[data-example-preview]:not([data-preview-ready])')];
    if (!root.IntersectionObserver) { pending.forEach(draw); return; }
    const observer = new root.IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        observer.unobserve(entry.target);
        if (entry.target.isConnected) draw(entry.target);
      }
    }, { rootMargin: '160px' });
    previewObservers.set(container, observer);
    pending.forEach(element => observer.observe(element));
  }
  function focusBoardTab(container, board) {
    const tab = container.querySelector('[data-board-tab="' + board + '"]');
    if (tab) tab.focus({ preventScroll: true });
  }
  async function openExamples(opener, onOpen) {
    const generation = ++browserGeneration;
    const doc = root.document;
    let dialog = doc.getElementById('examplesDialog');
    if (!dialog) {
      dialog = doc.createElement('div');
      dialog.id = 'examplesDialog'; dialog.className = 'modal example-dialog';
      dialog.innerHTML = '<div class="modal-box example-dialog-card" role="dialog" aria-modal="true" aria-labelledby="examplesDialogTitle">' +
        '<header><h2 id="examplesDialogTitle">Examples</h2><button type="button" data-example-close aria-label="Close examples">&#215;</button></header>' +
        '<p>Choose your board and open a circuit. Editing makes your own copy.</p>' +
        '<label class="example-search">Search examples<input type="search" id="exampleSearch" placeholder="Circuit name or component" autocomplete="off"></label>' +
        '<p id="exampleBrowserStatus" role="status"></p><div id="exampleBrowserBody" class="example-browser-body"></div></div>';
      doc.body.appendChild(dialog);
    }
    const body = dialog.querySelector('#exampleBrowserBody');
    const status = dialog.querySelector('#exampleBrowserStatus');
    const input = dialog.querySelector('#exampleSearch');
    const chosen = resolve();
    let board = chosen.board || boardKind(root.app && root.app.proj);
    if (!available().includes(board)) board = 'esp32';
    const close = () => {
      if (generation !== browserGeneration) return;
      dialog.hidden = true;
      browserGeneration++;
      const observer = previewObservers.get(body);
      if (observer) observer.disconnect();
      if (opener && opener.isConnected && opener.getClientRects().length) opener.focus();
    };
    const paint = () => {
      body.innerHTML = galleryHtml(board, '', input.value);
      if (root.LearnHost && root.LearnHost.attach) root.LearnHost.attach(body, { step: 'gallery', board });
        hydrateGallery(body);
    };
    dialog.hidden = false;
    input.value = '';
    body.dataset.exampleLevel = '';
    status.textContent = 'Loading examples…';
    dialog.setAttribute('aria-busy', 'true');
    dialog.querySelector('[data-example-close]').focus();
    dialog.onclick = async event => {
      if (event.target === dialog || event.target.closest('[data-example-close]')) { close(); return; }
      const tab = event.target.closest('[data-board-tab]');
      if (tab) {
        board = tab.dataset.boardTab; clearBoardQuery(); remember(board); paint(); focusBoardTab(body, board); return;
      }
      const button = event.target.closest('[data-ex]');
      if (!button || dialog.getAttribute('aria-busy') === 'true') return;
      const locked = root.GuestParts && root.GuestParts.exampleLocked(button.dataset.ex);
      dialog.setAttribute('aria-busy', 'true');
      button.disabled = true;
      try {
        const result = await (onOpen || (key => root.app.cmd.loadExample(key)))(button.dataset.ex);
        if (locked) return;
        if (result === false) { status.textContent = 'Could not open this example. Your current circuit is unchanged; try again.'; return; }
        hideHome(); close();
      } catch (error) {
        console.warn('Could not open example:', button.dataset.ex, error);
        status.textContent = 'Could not open this example. Please try again.';
      } finally { button.disabled = false; if (generation === browserGeneration) dialog.removeAttribute('aria-busy'); }
    };
    dialog.onkeydown = event => {
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      const items = [...dialog.querySelectorAll('button:not([disabled]),input,[tabindex="0"]')].filter(el => el.getClientRects().length);
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && doc.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    input.oninput = paint;
    try {
      await root.app.ensureExamples();
      await root.app.ensureParts();
      await root.app.ensureArt();
      if (generation === browserGeneration && !dialog.hidden) { status.textContent = ''; paint(); }
    } catch (error) {
      console.warn('Examples could not be loaded:', error);
      if (generation === browserGeneration) status.textContent = 'Examples could not be loaded. Close this window and try again.';
    } finally { if (generation === browserGeneration) dialog.removeAttribute('aria-busy'); }
    return dialog;
  }
  function presentation(board) {
    const info = INFO[board] || INFO.esp32;
    return '<div class="board-focus"><div class="board-focus-copy"><h3>' + esc(info.title) + '</h3>' +
      '<p>' + esc(info.line) + '</p><span class="board-mode">' +
      (board === 'pico' ? 'JavaScript · Browser simulation' : 'Arduino C++ · Virtual ESP32') +
      '</span></div><div class="board-focus-art" aria-label="' + esc(info.title) + ' preview">' +
      productArt(board) + '</div></div>';
  }

  function projectBoardTitle(project) {
    const parts = project.parts || [];
    if (parts.some(part => part.type === 'esp32')) return 'ESP32 DevKit';
    const pico = parts.find(part => part.type === 'pico');
    return pico ? (pico.props && pico.props.variant === 'picow' ? 'Raspberry Pi Pico W' : 'Raspberry Pi Pico') : 'Basic circuit';
  }
  function studioPreview(project, example) {
    if (!project) return '<div class="studio-preview-loading" role="status">Preparing the circuit preview…</div>';
    let drawing;
    try { drawing = '<span class="studio-drawing">' + circuitPreview(project) + '</span>'; }
    catch (error) {
      console.warn('Project preview unavailable:', error);
      drawing = '<span class="studio-preview-loading" role="status">Preview unavailable. Open your project to keep building.</span>';
    }
    const image = example === 'blink' || example === 'pico-blink'
      ? '<img src="assets/circuits/' + example + '.webp?v=1" width="1500" height="960" alt="" decoding="async">' : '';
    const parts = project.parts.filter(part => part.type !== 'breadboard' && part.type !== 'label').length;
    const boardName = projectBoardTitle(project);
    return '<figure class="studio-stage"><div class="studio-stage-heading"><span>Circuit preview</span>' +
      '<span>' + esc(boardName) + '</span></div>' +
      '<div class="studio-circuit board-product" aria-hidden="true">' + drawing + image + '</div>' +
      '<figcaption><span>' + parts + ' parts <span aria-hidden="true">·</span> ' + project.wires.length +
      ' wires</span><span>Open to edit, wire &amp; run <span aria-hidden="true">&#8599;</span></span></figcaption></figure>';
  }
  function recentProjectsHtml() {
    const app = root.app;
    if (!app || !app.store) return '';
    const projects = app.store.list().slice(0, 3);
    if (!projects.length) return '';
    return '<section class="studio-projects" aria-labelledby="recentProjectsTitle"><header class="studio-section-head">' +
      '<h3 id="recentProjectsTitle">Back to your ideas</h3><button type="button" class="studio-text-action" data-home-projects>All projects ' +
      '<span aria-hidden="true">&#8594;</span></button></header><div class="studio-project-list">' +
      projects.map(project => '<button type="button" data-open-project="' + esc(project.id) + '">' +
        '<svg class="ic" aria-hidden="true"><use href="#i-folder"/></svg><span><strong>' + esc(project.name) +
        '</strong><small>Saved on this device · ' + esc(new Date(project.updated).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) +
        '</small></span><span aria-hidden="true">&#8599;</span></button>').join('') + '</div></section>';
  }
  function studioHtml(board, current) {
    const info = INFO[board] || INFO.esp32;
    const factory = root.Examples && root.Examples.EX && root.Examples.EX[info.starter];
    const project = current || (factory ? factory() : null);
    const title = current ? current.name : board === 'pico' ? 'A small circuit. A bright beginning.' : 'It starts with a little light.';
    const boardName = current ? projectBoardTitle(current) : info.title;
    const description = current ? 'Your circuit, just as you left it. Keep building, or try a fresh idea.' :
      'An LED, a resistor, and a few connections. Open the starter circuit, change the code, and make it your own.';
    return '<section class="home-studio" data-home-studio aria-labelledby="studioCircuitTitle">' +
      '<div class="studio-start"><h3 id="studioCircuitTitle">' + esc(title) + '</h3>' +
      '<p class="studio-runtime">' + esc(boardName) + '<span aria-hidden="true"> · </span>' +
      (project && project.mode === 'js' ? 'Browser JavaScript' : project && project.mode === 'circuit' ? 'Circuit simulation' : 'Arduino C++') + '</p>' +
      '<p class="studio-description">' + esc(description) + '</p><div class="studio-start-actions">' +
      (current ? '<button type="button" class="primary" data-editor>Continue building <span aria-hidden="true">&#8599;</span></button>' :
        '<button type="button" class="primary" data-home-starter="' + info.starter + '">' +
        (board === 'pico' ? 'Start with Pico Blink' : 'Start with Blink') + '<span aria-hidden="true">&#8599;</span></button>') +
      '<button type="button" data-blank="' + board + '">New blank project</button></div>' +
      '<div class="studio-start-foot"><svg class="ic" aria-hidden="true"><use href="#i-save"/></svg>' +
      '<span>' + (current ? 'Local project. Your changes stay yours.' : 'Examples stay intact. Your edits become a local copy.') + '</span></div></div>' +
      studioPreview(project, current ? '' : info.starter) + '</section>';
  }
  function inspirationHtml(board) {
    const keys = board === 'pico' ? ['pico-blink', 'pico-button', 'pico-pot'] : ['blink', 'weather', 'simon'];
    const descriptions = board === 'pico'
      ? ['Begin with an LED and a little code.', 'Make your circuit respond to a button.', 'Turn an analog reading into a changing light.']
      : ['Meet the essential first circuit.', 'Bring sensor readings to an OLED display.', 'Build a memory game with light and sound.'];
    return '<section class="studio-inspiration" aria-labelledby="inspirationTitle"><header class="studio-section-head">' +
      '<div><h3 id="inspirationTitle">A spark for your next project</h3><p>Start small. Follow your curiosity.</p></div>' +
      '<button type="button" class="studio-text-action" data-browse-examples>Explore all examples <span aria-hidden="true">&#8594;</span></button>' +
      '</header><div class="studio-experiments">' + keys.map((key, index) => {
        const row = list().find(item => item[0] === key);
        if (!row || !root.Examples.EX[key]) return '';
        const project = root.Examples.EX[key]();
        return '<button type="button" class="studio-experiment" data-ex="' + key + '"><span class="example-preview" ' +
          'data-example-preview="' + key + '" aria-hidden="true">Loading preview…</span><span class="studio-experiment-copy"><strong>' +
          esc(row[1].replace(/^[★🎮]\s*/u, '')) + '</strong><span>' + esc(descriptions[index]) + '</span><small>' +
          esc(levelOf(key, project.parts)) + ' <span aria-hidden="true">·</span> ' + (project.mode === 'js' ? 'Browser JavaScript' : 'Arduino C++') +
          '</small></span><span class="studio-experiment-arrow" aria-hidden="true">&#8599;</span></button>';
      }).join('') + '</div></section>';
  }

  let homeForce = false, homeShowProject = true;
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
    const current = homeShowProject && !homeForce && !queryBoard() && root.app && !root.app.readOnly && root.app.proj && root.app.proj.id ? root.app.proj : null;
    const board = current ? boardKind(current) : choice.board || 'esp32';
    if (lead) lead.textContent = 'Build a circuit. Write the code. See what happens.';
    let detail = '';
    if (choice.step !== 'pick') {
      const starter = '<button type="button" class="board-primary" data-ex="' + INFO[choice.board].starter + '">' +
        (choice.board === 'pico' ? 'Open Pico Blink' : 'Open Blink') + ' <span aria-hidden="true">&#8599;</span></button>';
      const change = choice.single ? '' : '<button type="button" data-change="1">Change board</button>';
      detail = '<section class="board-workflow" data-home-detail><header class="studio-section-head"><div><h3>' + esc(INFO[choice.board].title) +
        ' examples</h3><p>Open a circuit at your level. Every part and connection is editable.</p></div><div class="board-actions">' +
        starter + change + '</div></header><div class="board-groups" id="boardGallery">' + galleryHtml(choice.board, 'board-ex') + '</div></section>';
    }
    body.innerHTML = studioHtml(board, current) + '<section class="studio-boards" aria-labelledby="studioBoardsTitle">' +
      '<header class="studio-section-head"><h3 id="studioBoardsTitle">Choose your board</h3><span class="studio-board-note">Your tools. Your starting point.</span></header>' +
      catalogHtml('board-choice') + '</section>' + recentProjectsHtml() + (detail || inspirationHtml(board));
    const selected = current && projectBoardTitle(current) === 'Raspberry Pi Pico W' ? 'picow' : board;
    body.querySelectorAll('[data-catalog-id]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.catalogId === selected)));
    hydrateGallery(body);
    const learning = body.querySelector('.board-catalog > .learn-bar');
    if (learning) body.querySelector('.studio-boards > header').appendChild(learning);
    const first = body.querySelector('button');
    if (first && !(opts && opts.refocus === false)) first.focus({ preventScroll: true });
  }
  function refreshHome() {
    const el = root.document && root.document.getElementById('boardHome');
    if (!el || el.hidden) return;
    paintHome({ refocus: false });
  }
  async function onHomeClick(e) {
    const t = e.target.closest && e.target.closest('[data-board],[data-board-tab],[data-change],[data-blank],[data-ex],[data-editor],[data-browse-examples],[data-home-starter],[data-open-project],[data-home-projects]');
    if (!t) return;
    if (t.hasAttribute('data-home-projects')) { root.app.cmd.projects(); return; }
    if (t.dataset.openProject) {
      if (await root.app.openProject(t.dataset.openProject)) hideHome();
      return;
    }
    if (t.hasAttribute('data-browse-examples')) { await openExamples(t); return; }
    if (t.hasAttribute('data-home-starter')) {
      remember(resolve(false).board || 'esp32');
      if (await root.app.cmd.loadExample(t.dataset.homeStarter)) hideHome();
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
    if (t.hasAttribute('data-change')) { clearBoardQuery(); homeForce = true; homeShowProject = false; paintHome(); return; }
    if (t.dataset.boardTab) {
      clearBoardQuery(); homeForce = false; homeShowProject = false; remember(t.dataset.boardTab); paintHome({ refocus: false });
      focusBoardTab(root.document.getElementById('boardHomeBody'), t.dataset.boardTab); return;
    }
    if (t.dataset.board) {
      clearBoardQuery(); homeForce = false; homeShowProject = false; remember(t.dataset.board); paintHome({ refocus: false });
      const detail = root.document.querySelector('#boardHome [data-home-studio]');
      if (detail) {
        const heading = detail.querySelector('h3');
        if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
        detail.scrollIntoView({ block: 'start', behavior: root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
      return;
    }
    const board = resolve(false).board || 'esp32';
    if (t.dataset.blank) {
      remember(t.dataset.blank === 'picow' ? 'pico' : t.dataset.blank);
      try {
        await root.app.ensureExamples(); await root.app.ensureParts();
        if (await root.app.importProject(blankProject(t.dataset.blank))) hideHome();
      } catch (err) { console.warn(err); root.app.cmd.toast('Could not start this board. Please try again.', true); }
      return;
    }
    if (t.dataset.ex) {
      remember(board);
      if (root.app && root.app.cmd && await root.app.cmd.loadExample(t.dataset.ex)) hideHome();
    }
  }
  function mount(parent) {
    const doc = root.document;
    if (!doc) return null;
    if (root.Mobile && doc.body.classList.contains('m')) root.Mobile.setSheet(null);
    homeShowProject = true;
    let el = doc.getElementById('boardHome');
    if (!el) {
      el = doc.createElement('section');
      el.id = 'boardHome';
      el.setAttribute('aria-labelledby', 'boardHomeTitle');
      el.innerHTML = '<div class="board-wrap studio-home"><div class="board-home-head"><div><h2 id="boardHomeTitle">Make your next idea work.</h2>' +
        '<p id="boardHomeLead" class="board-line"></p></div>' +
        '<button type="button" class="board-editor" data-editor>Open editor ' +
        '<span aria-hidden="true">&#8599;</span></button></div><div id="boardHomeBody"></div>' +
        '<footer class="studio-home-footer"><span>Circuit Lab</span><span>A little curiosity goes a long way.</span>' +
        '<button type="button" class="studio-text-action" data-browse-examples>Browse examples <span aria-hidden="true">&#8594;</span></button></footer></div>';
      (parent || doc.getElementById('main') || doc.body).appendChild(el);
      el.addEventListener('click', onHomeClick);
    }
    if (el.hidden) el.scrollTop = 0;
    el.hidden = false;
    paintHome();
    return el;
  }

  const api = {
    STORE: STORE, INFO: INFO, LEVEL: LEVEL,
    picoEnabled: picoEnabled, tagAll: tagAll, boardOf: boardOf, levelOf: levelOf,
    examplesFor: examplesFor, grouped: grouped, count: count, boardKind: boardKind, runAsLabel: runAsLabel, available: available,
    readStore: readStore, remember: remember, queryBoard: queryBoard, clearBoardQuery: clearBoardQuery, choose: choose, resolve: resolve,
    art: art, productArt: productArt, cardsHtml: cardsHtml, catalogHtml: catalogHtml, blankProject: blankProject, galleryHtml: galleryHtml, presentation: presentation, mount: mount, refreshHome: refreshHome, hideHome: hideHome,
    circuitPreview: circuitPreview, hydrateGallery: hydrateGallery, focusBoardTab: focusBoardTab, openExamples: openExamples,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Boards = api;
  if (root.document) {
    root.document.addEventListener('load', event => {
      const image = event.target;
      if (image && image.matches && image.matches('.board-product img')) image.parentElement.classList.add('is-ready');
    }, true);
    root.document.addEventListener('error', event => {
      const image = event.target;
      if (image && image.matches && image.matches('.board-product img')) console.warn('Board product image unavailable; using the canonical SVG.', image.getAttribute('src'));
    }, true);
    const button = root.document.getElementById('bBoards');
    if (button) button.addEventListener('click', () => mount());
    const brand = root.document.querySelector('.brand[data-home-link]');
    if (brand) brand.addEventListener('click', event => { event.preventDefault(); mount(); });
    root.document.addEventListener('click', event => {
      const button = event.target.closest && event.target.closest('[data-level-filter]');
      if (!button) return;
      const catalog = button.closest('.example-catalog');
      if (catalog) applyExampleLevel(catalog, button.dataset.levelFilter);
    });
    root.document.addEventListener('keydown', event => {
      const tab = event.target.closest && event.target.closest('.example-board-tabs [role="tab"]');
      if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      const tabs = [...tab.parentElement.querySelectorAll('[role="tab"]')];
      const index = tabs.indexOf(tab);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : (index + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length;
      tabs[next].click();
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
