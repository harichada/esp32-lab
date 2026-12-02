/* Learn this board (?ui=6#learn). The live 3D board on one side, documents on the other, kept in step:
 *   Pinout: a filterable list of the header pins. Choosing a pin moves the camera to it and pulses it;
 *           clicking a pin on the board selects it in the list.
 *   Power:  the path from USB to 3.3 V, stage by stage.
 *   What is emulated: the lab's capability records for this board, by status.
 * Everything shown comes from the board schema (lab3d/boards), lab/boardspecs.js, and lab/capabilities.js. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);
  const CYAN = 0x00f0ff;
  const TABS = [['pinout', 'Pinout'], ['power', 'Power'], ['emulated', 'What is emulated']];

  /** @type {HTMLElement | null} */ let stage = null;
  /** @type {HTMLElement | null} */ let panel = null;
  let active = false, board = /** @type {Lab.BoardId} */ ('esp32'), tab = 'pinout', filter = 'all', status = 'all';
  /** @type {Lab.BoardTarget | null} */ let selected = null;
  let stageId = '', detailHtml = '';
  /** @type {(() => void)[]} */ const offs = [];

  const S = () => root.LabBoardSpecs;
  const C = () => root.LabCapabilities;
  const X = () => root.HudExplorer;
  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ ((/** @type {HTMLElement} */ (panel)).querySelector(sel));
  const schema = () => /** @type {Lab.Board3DSchema | null} */ (root.Lab3D && root.Lab3D.schema ? root.Lab3D.schema.get(board) : null);
  const esc = (/** @type {unknown} */ s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => (/** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }))[c]);
  const short = (/** @type {string} */ name) => name.replace(/\.\d+$/, '');

  function capHtml(/** @type {string} */ id) {
    const cap = C() ? C().get(id) : null;
    if (!cap) return '';
    return '<p class="hud-cap hud-cap-' + esc(cap.status) + '"><strong>' + esc(cap.label) + ': ' + esc(C().label(cap.status)) + '</strong> ' + esc(cap.note) + '</p>';
  }

  function markup() {
    return '<h3 id="hudLearnTitle" tabindex="-1"></h3>' +
      '<div class="hud-tabs" role="tablist" aria-label="Board documents">' + TABS.map((t) =>
        '<button type="button" role="tab" id="hudLearnTab-' + t[0] + '" data-ltab="' + t[0] + '" aria-controls="hudLearnPane-' + t[0] + '" aria-selected="false" tabindex="-1">' + t[1] + '</button>').join('') + '</div>' +
      TABS.map((t) => '<div role="tabpanel" id="hudLearnPane-' + t[0] + '" aria-labelledby="hudLearnTab-' + t[0] + '" tabindex="0" hidden></div>').join('') +
      '<div id="hudLearnDetail" class="hud-learn-detail" role="status" aria-live="polite"></div>' +
      '<div class="hud-learn-more">' +
        '<button type="button" class="hud-chip" id="hudLearnNotes">Lesson notes</button>' +
        '<a class="hud-chip" href="#quiz">Take the quiz</a>' +
        '<a class="hud-chip" href="#compare">Compare boards</a>' +
      '</div>';
  }

  // ---------------- pinout ----------------
  function paintPinout() {
    const s = schema(), pane = $('#hudLearnPane-pinout');
    if (!s || !S()) { pane.innerHTML = '<p class="hud-learn-none">The pin data for this board could not be loaded.</p>'; return; }
    const pins = S().pinsFor(s, filter), total = S().pinsFor(s, 'all').length;
    const f = S().FILTERS.find((/** @type {Lab.PinFilter} */ x) => x.id === filter);
    pane.innerHTML =
      '<div class="hud-learn-chips" role="group" aria-label="Show pins">' + S().FILTERS.map((/** @type {Lab.PinFilter} */ x) =>
        '<button type="button" class="hud-chip" data-lfilter="' + esc(x.id) + '" aria-pressed="' + (x.id === filter) + '">' + esc(x.label) +
        ' <span class="hud-count">' + S().pinsFor(s, x.id).length + '</span></button>').join('') + '</div>' +
      '<p class="hud-learn-count" id="hudLearnCount">' + pins.length + ' of ' + total + ' pins. ' + esc(f ? f.note : '') + '</p>' +
      (pins.length ? '<ul class="hud-learn-pins" aria-labelledby="hudLearnCount">' + pins.map((/** @type {Lab.PinInfo} */ p) => {
        const on = !!selected && selected.kind === 'pin' && selected.id === p.name;
        const what = p.gpio != null ? 'GPIO' + p.gpio : p.kind;
        return '<li><button type="button" class="hud-learn-pin hud-k-' + esc(p.kind) + '" data-lpin="' + esc(p.name) + '" aria-pressed="' + on + '">' +
          '<span class="hud-learn-pin-name">' + esc(short(p.name)) + '</span><span class="hud-learn-pin-what">' + esc(what) + '</span>' +
          '<span class="hud-learn-pin-roles">' + esc(p.roles.join(' · ')) + '</span></button></li>';
      }).join('') + '</ul>' : '<p class="hud-learn-none">No pin on this board matches.</p>');
  }

  // ---------------- power ----------------
  function paintPower() {
    const pane = $('#hudLearnPane-power'), path = S() ? /** @type {Lab.PowerPath} */ (S().POWER[board]) : null;
    if (!path) { pane.innerHTML = '<p class="hud-learn-none">The power data for this board could not be loaded.</p>'; return; }
    const node = (/** @type {{ id?: string, label: string, target: Lab.BoardTarget | null }} */ n, /** @type {string} */ key) => {
      const on = stageId === key;
      return '<button type="button" class="hud-power-node" data-lstage="' + esc(key) + '" aria-pressed="' + on + '">' + esc(n.label) +
        (n.target ? '' : ' <span class="hud-power-off">not on the model</span>') + '</button>';
    };
    pane.innerHTML =
      '<p class="hud-learn-count">How 5 V from USB becomes the 3.3 V the chip runs on. Choose a stage to see it on the board.</p>' +
      '<ol class="hud-power" aria-label="Power path, from USB to the chip">' + path.stages.map((st, i) =>
        '<li>' + (i ? '<span class="hud-power-rail" data-rail="' + (/3\.3/.test(path.stages[i - 1].rail) ? '3v3' : '5v') + '"><span class="hud-power-arrow" aria-hidden="true">↓</span> ' + esc(path.stages[i - 1].rail) + '</span>' : '') +
        node(st, st.id) + '</li>').join('') + '</ol>' +
      '<div class="hud-power-control"><span class="hud-power-tag">Control</span>' + node(path.control, 'control') + '</div>' +
      capHtml(path.capability);
  }

  // ---------------- what is emulated ----------------
  function paintEmulated() {
    const pane = $('#hudLearnPane-emulated'), caps = C(), s = schema();
    if (!caps) { pane.innerHTML = '<p class="hud-learn-none">The capability data could not be loaded.</p>'; return; }
    const all = /** @type {Lab.Capability[]} */ (caps.forBoard(board));
    const rows = all.filter((c) => status === 'all' || c.status === status);
    const chip = (/** @type {string} */ id, /** @type {string} */ label, /** @type {number} */ n) =>
      '<button type="button" class="hud-chip hud-st-' + esc(id) + '" data-lstatus="' + esc(id) + '" aria-pressed="' + (id === status) + '">' + esc(label) + ' <span class="hud-count">' + n + '</span></button>';
    pane.innerHTML =
      '<p class="hud-learn-count">What is emulated, honestly. Each row is the lab’s own record for this board.</p>' +
      '<div class="hud-learn-chips" role="group" aria-label="Show by status">' + chip('all', 'All', all.length) +
        caps.STATUSES.map((/** @type {string} */ st) => chip(st, caps.label(st), all.filter((c) => c.status === st).length)).join('') + '</div>' +
      (rows.length ? '<table class="hud-matrix"><caption class="sr-only">Capabilities of this board in the lab</caption><thead><tr><th scope="col">Feature</th><th scope="col">In the lab</th><th scope="col"><span class="sr-only">On the board</span></th></tr></thead><tbody>' +
        rows.map((c) => {
          const part = s ? s.components.find((k) => k.callout && k.callout.capability === c.id) : null;
          return '<tr data-cap="' + esc(c.id) + '"><th scope="row">' + esc(c.label) + '</th>' +
            '<td><span class="hud-badge-st hud-st-' + esc(c.status) + '">' + esc(caps.label(c.status)) + '</span><span class="hud-matrix-note">' + esc(c.note) + '</span></td>' +
            '<td>' + (part ? '<button type="button" class="hud-chip" data-lcomp="' + esc(part.id) + '" aria-label="Show ' + esc(c.label) + ' on the board">Show</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table>' : '<p class="hud-learn-none">Nothing on this board has that status.</p>');
  }

  // ---------------- detail ----------------
  /** The detail is a live region, so it is rewritten only when what it says changes. */
  function paintDetail() {
    const el = $('#hudLearnDetail'), html = detailFor();
    if (html === detailHtml) return;
    detailHtml = html; el.innerHTML = html;
  }
  function detailFor() {
    const s = schema();
    if (!s) return '';
    if (stageId && tab === 'power' && S()) {
      const path = /** @type {Lab.PowerPath} */ (S().POWER[board]);
      const st = stageId === 'control' ? path.control : path.stages.find((x) => x.id === stageId);
      if (st) return '<h4>' + esc(st.label) + '</h4><p>' + esc(st.note) + '</p>';
    }
    if (!selected) return '<p class="hud-learn-none">Choose a pin or a part, here or on the board.</p>';
    if (selected.kind === 'pin') {
      const id = selected.id, p = s.pins.find((x) => x.name === id);
      if (!p) return '';
      return '<h4>' + esc(short(p.name)) + (p.gpio != null ? ' <span>GPIO' + p.gpio + '</span>' : '') + '</h4>' +
        (p.roles.length ? '<p class="hud-learn-roles">' + p.roles.map((r) => '<span>' + esc(r) + '</span>').join('') + '</p>' : '') +
        '<p>' + esc(p.note) + '</p>' + (S() ? S().pinCapabilities(board, p).map(capHtml).join('') : '');
    }
    const id = selected.id, c = s.components.find((x) => x.id === id);
    if (!c || !c.callout) return '';
    return '<h4>' + esc(c.callout.title) + '</h4><p>' + esc(c.callout.body) + '</p>' + (c.callout.capability ? capHtml(c.callout.capability) : '');
  }

  function paint() {
    if (!panel) return;
    const s = schema();
    $('#hudLearnTitle').textContent = 'Learn this board: ' + (s ? s.title : board);
    for (const t of TABS) {
      const on = t[0] === tab, b = $('#hudLearnTab-' + t[0]);
      b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      $('#hudLearnPane-' + t[0]).hidden = !on;
    }
    if (tab === 'pinout') paintPinout(); else if (tab === 'power') paintPower(); else paintEmulated();
    paintDetail();
    (/** @type {HTMLButtonElement} */ ($('#hudLearnNotes'))).hidden = !root.Lessons;
  }

  // ---------------- actions ----------------
  /** Show a target on the 3D board: move the camera to it and pulse it. @param {Lab.BoardTarget} target */
  function show3d(target) {
    const x = X();
    if (!x) return;
    x.select(target, { camera: true, silent: true });
    x.burst(target, CYAN);
  }
  /** Put keyboard focus back on the control that was used, after its list was redrawn. @param {string} attr @param {string} value */
  function refocus(attr, value) {
    if (!panel) return;
    const el = /** @type {HTMLElement | undefined} */ (Array.from(panel.querySelectorAll('[' + attr + ']')).find((n) => n.getAttribute(attr) === value));
    if (el) el.focus();
  }
  /** @param {string} name @param {{ from3d?: boolean }} [o] */
  function selectPin(name, o) {
    const s = schema();
    if (!s || !s.pins.some((p) => p.name === name)) return false;
    selected = { kind: 'pin', id: name };
    stageId = '';
    if (o && o.from3d) {
      // A pin clicked on the board is shown in the list, even if the current filter was hiding it.
      const pin = /** @type {Lab.PinInfo} */ (s.pins.find((p) => p.name === name));
      tab = 'pinout';
      if (S() && !S().pinMatches(filter, pin)) filter = 'all';
    } else show3d(selected);
    paint();
    const row = panel ? /** @type {HTMLElement | undefined} */ (Array.from(panel.querySelectorAll('[data-lpin]')).find((n) => (/** @type {HTMLElement} */ (n)).dataset.lpin === name)) : undefined;
    if (row) { if (row.scrollIntoView) row.scrollIntoView({ block: 'nearest' }); if (!(o && o.from3d)) row.focus(); }
    return true;
  }
  /** @param {string} id @param {{ from3d?: boolean }} [o] */
  function selectPart(id, o) {
    const s = schema();
    if (!s || !s.components.some((c) => c.id === id)) return false;
    selected = { kind: 'component', id: id };
    stageId = '';
    if (!(o && o.from3d)) show3d(selected);
    paint();
    return true;
  }
  /** @param {string} id */
  function setTab(id) {
    if (!TABS.some((t) => t[0] === id)) return;
    tab = id; stageId = '';
    paint();
  }
  /** @param {string} id */
  function setFilter(id) {
    if (!S() || !S().FILTERS.some((/** @type {Lab.PinFilter} */ f) => f.id === id)) return;
    filter = id;
    paint();
    refocus('data-lfilter', id);
  }
  /** @param {string} id */
  function setStatus(id) {
    if (id !== 'all' && !(C() && C().STATUSES.indexOf(id) >= 0)) return;
    status = id;
    paint();
    refocus('data-lstatus', id);
  }
  /** @param {string} id */
  function selectStage(id) {
    const path = S() ? /** @type {Lab.PowerPath} */ (S().POWER[board]) : null;
    if (!path) return;
    const st = id === 'control' ? path.control : path.stages.find((x) => x.id === id);
    if (!st) return;
    stageId = id;
    selected = st.target;
    if (st.target) show3d(st.target); else if (X()) X().select(null, { silent: true });
    paint();
    refocus('data-lstage', id);
  }

  function onClick(/** @type {MouseEvent} */ e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (!t || !t.closest) return;
    const hit = (/** @type {string} */ attr) => { const el = /** @type {HTMLElement | null} */ (t.closest('[' + attr + ']')); return el ? String(el.getAttribute(attr)) : ''; };
    let v = '';
    if ((v = hit('data-ltab'))) setTab(v);
    else if ((v = hit('data-lfilter'))) setFilter(v);
    else if ((v = hit('data-lpin'))) selectPin(v);
    else if ((v = hit('data-lstage'))) selectStage(v);
    else if ((v = hit('data-lstatus'))) setStatus(v);
    else if ((v = hit('data-lcomp'))) { selectPart(v); refocus('data-lcomp', v); }
    else if (t.closest('#hudLearnNotes') && root.Lessons) root.Lessons.open(board);
  }
  /** Arrow keys move between the tabs, as in any tab list. */
  function onKey(/** @type {KeyboardEvent} */ e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (!t || !t.getAttribute || t.getAttribute('role') !== 'tab') return;
    const i = TABS.findIndex((x) => x[0] === tab);
    let j = -1;
    if (e.key === 'ArrowRight') j = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') j = (i + TABS.length - 1) % TABS.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = TABS.length - 1;
    if (j < 0) return;
    e.preventDefault();
    setTab(TABS[j][0]);
    $('#hudLearnTab-' + TABS[j][0]).focus();
  }
  /** A pick made on the 3D board, its badges, or its lists. @param {Lab.BoardTarget | null} target */
  function fromBoard(target) {
    if (!active) return;
    if (!target) { selected = null; stageId = ''; paint(); return; }
    if (target.kind === 'pin') selectPin(target.id, { from3d: true }); else selectPart(target.id, { from3d: true });
  }

  const api = {
    /** @param {HTMLElement} el the #hudBoards section */
    mount(el) {
      if (panel) return;
      stage = el;
      panel = doc.createElement('div');
      panel.id = 'hudLearn';
      panel.className = 'hud-panel hud-learn';
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-labelledby', 'hudLearnTitle');
      panel.hidden = true;
      panel.innerHTML = markup();
      el.appendChild(panel);
      panel.addEventListener('click', onClick);
      panel.addEventListener('keydown', onKey);
      offs.push(() => { if (panel) { panel.removeEventListener('click', onClick); panel.removeEventListener('keydown', onKey); } });
    },
    /** @param {Lab.BoardId} id */
    enter(id) {
      if (!panel || !stage) return;
      const next = id === 'pico' ? 'pico' : 'esp32';
      board = next;
      // Start from what the board is showing now, so the documents and the 3D view never disagree.
      const shown = X() && X().state ? X().state().selected : null, s0 = schema();
      const valid = !!(shown && s0 && (shown.kind === 'pin' ? s0.pins.some((/** @type {Lab.PinInfo} */ p) => p.name === shown.id) : s0.components.some((/** @type {Lab.BoardComponent} */ c) => c.id === shown.id)));
      selected = valid ? { kind: shown.kind, id: shown.id } : null;
      stageId = '';
      active = true;
      panel.hidden = false;
      stage.classList.add('is-learn');
      if (X()) X().onPick(fromBoard);
      paint();
    },
    leave() {
      if (!active) return;
      active = false;
      if (X()) X().onPick(null);
      if (panel) panel.hidden = true;
      if (stage) stage.classList.remove('is-learn');
    },
    /** @param {Lab.BoardId} id */
    setBoard(id) { if (id !== board) { board = id === 'pico' ? 'pico' : 'esp32'; selected = null; stageId = ''; if (active) paint(); } },
    setTab: setTab, setFilter: setFilter, setStatus: setStatus, selectPin: selectPin, selectPart: selectPart, selectStage: selectStage,
    state: () => ({ active: active, board: board, tab: tab, filter: filter, status: status, selected: selected, stage: stageId }),
    dispose() { api.leave(); for (const off of offs.splice(0)) off(); if (panel) panel.remove(); panel = null; stage = null; },
  };
  root.HudLearn = api;
})(typeof window !== 'undefined' ? window : globalThis);
