/* Board comparison (?ui=6#compare). The two boards side by side, row by row, with what the lab
 * does with each feature beside what the hardware has. Rows and chips come from lab/boardspecs.js;
 * pin counts from the board schemas; example and mission counts from the lab's own lists. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);

  /** @type {HTMLElement | null} */ let stage = null;
  /** @type {HTMLElement | null} */ let panel = null;
  let active = false;
  /** @type {string[]} */ let chips = [];
  /** @type {(() => void)[]} */ const offs = [];

  const S = () => root.LabBoardSpecs;
  const C = () => root.LabCapabilities;
  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ ((/** @type {HTMLElement} */ (panel)).querySelector(sel));
  const esc = (/** @type {unknown} */ s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => (/** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }))[c]);

  /** @returns {Lab.BoardId[]} */
  function boards() {
    const B = root.Boards, list = B && B.available ? B.available() : ['esp32'];
    return list.filter((/** @type {string} */ id) => id === 'esp32' || id === 'pico');
  }
  /** The first mission of a board that this visitor may open, or null. @param {Lab.BoardId} id */
  function firstMission(id) {
    const M = root.Missions;
    if (!M || !M.forBoard || !M.open) return null;
    try {
      const list = /** @type {{ id: string, title: string, level: string }[]} */ (M.forBoard(id));
      return list.find((m) => { const full = M.get ? M.get(m.id) : null; return !(full && M.uiLocked && M.uiLocked(full)); }) || null;
    } catch (e) { return null; }
  }
  /** @returns {Lab.CompareContext} */
  function context() {
    /** @type {Lab.CompareContext} */
    const ctx = { schemas: {}, examples: {}, easyMissions: {} };
    for (const id of boards()) {
      const s = root.Lab3D && root.Lab3D.schema ? root.Lab3D.schema.get(id) : null;
      if (s) ctx.schemas[id] = s;
      let n = -1;
      try { n = root.Boards && root.Boards.count && root.Examples ? root.Boards.count(id) : -1; } catch (e) { n = -1; }
      (/** @type {Record<string, number>} */ (ctx.examples))[id] = n;
      let easy = 0;
      try { easy = root.Missions && root.Missions.forBoard ? root.Missions.forBoard(id).filter((/** @type {{ level: string }} */ m) => m.level === 'Easy').length : 0; } catch (e) { easy = 0; }
      (/** @type {Record<string, number>} */ (ctx.easyMissions))[id] = easy;
    }
    return ctx;
  }
  const title = (/** @type {Lab.BoardId} */ id, /** @type {Lab.CompareContext} */ ctx) => { const s = ctx.schemas[id]; return s ? s.title : id; };

  function paint() {
    if (!panel) return;
    const spec = S(), caps = C();
    if (!spec) { $('#hudCompareBody').innerHTML = '<p class="hud-learn-none">The board data could not be loaded.</p>'; return; }
    const list = boards(), ctx = context();
    const match = /** @type {Lab.BoardId[]} */ (spec.matching(chips, list, ctx));
    const rows = /** @type {Lab.CompareRow[]} */ (spec.matrix(list, ctx));
    const lit = chips.map((c) => { const d = spec.CHIPS.find((/** @type {Lab.CompareChip} */ x) => x.id === c); return d ? d.row : ''; });
    const off = (/** @type {Lab.BoardId} */ id) => chips.length > 0 && match.indexOf(id) < 0;

    const head = '<tr><th scope="col"><span class="sr-only">Feature</span></th>' + list.map((id) =>
      '<th scope="col" data-board="' + id + '" data-match="' + !off(id) + '">' + esc(title(id, ctx)) +
      (off(id) ? ' <span class="hud-cmp-miss">Does not match</span>' : '') + '</th>').join('') + '</tr>';
    const body = rows.map((r) => '<tr data-row="' + esc(r.id) + '"' + (lit.indexOf(r.id) >= 0 ? ' class="is-lit"' : '') + '><th scope="row">' + esc(r.label) + '</th>' + list.map((id) => {
      const cell = r.cells[id] || { text: '' };
      const cap = cell.capability && caps ? caps.get(cell.capability) : null;
      return '<td data-board="' + id + '" data-match="' + !off(id) + '"><span class="hud-cmp-value">' + esc(cell.text) + '</span>' +
        (cap ? '<span class="hud-cmp-lab"><span class="hud-badge-st hud-st-' + esc(cap.status) + '">In the lab: ' + esc(caps.label(cap.status)) + '</span> ' + esc(cap.note) + '</span>' : '') + '</td>';
    }).join('') + '</tr>').join('');
    const actions = '<tr class="hud-cmp-actions"><th scope="row">Next step</th>' + list.map((id) => {
      const m = firstMission(id), name = esc(title(id, ctx));
      return '<td data-board="' + id + '" data-match="' + !off(id) + '">' +
        '<button type="button" class="hud-chip" data-act="inspect" data-board="' + id + '" aria-label="Inspect the ' + name + ' in 3D">Inspect in 3D</button>' +
        '<button type="button" class="hud-chip" data-act="mission" data-board="' + id + '"' + (m ? ' aria-label="Start a guided mission on the ' + name + ': ' + esc(m.title) + '"' : ' disabled aria-label="No guided mission is available for the ' + name + '"') + '>Start Guided Mission</button>' +
        '<button type="button" class="hud-chip" data-act="quiz" data-board="' + id + '" aria-label="Take the hardware quiz on the ' + name + '">Take Hardware Quiz</button></td>';
    }).join('') + '</tr>';

    // What the chosen chips mean, and where the lab stops short of the hardware.
    let say = '';
    if (!chips.length) say = 'Choose a capability to see which board has it.';
    else {
      const names = chips.map((c) => (spec.CHIPS.find((/** @type {Lab.CompareChip} */ x) => x.id === c) || { label: c }).label).join(' + ');
      const none = (list.length === 2 ? 'neither board' : 'no board') + (chips.length === 1 ? ' has this.' : ' has all of these.');
      say = match.length ? names + ': ' + match.map((id) => title(id, ctx)).join(' and ') + (match.length === 1 ? ' matches.' : ' match.') : names + ': ' + none;
      for (const c of chips) for (const id of match) {
        const cap = caps && spec.chipCapability(c, id) ? caps.get(spec.chipCapability(c, id)) : null;
        if (cap && cap.status !== 'fully_implemented') say += ' In the lab: ' + cap.label + ', ' + caps.label(cap.status).toLowerCase() + ' on the ' + title(id, ctx) + '.';
      }
    }

    // The result line is a live region that stays in the page, so a screen reader hears each change.
    const sayEl = $('#hudCompareSay');
    if (sayEl.textContent !== say) sayEl.textContent = say;
    $('#hudCompareBody').innerHTML =
      '<div class="hud-learn-chips" role="group" aria-label="Filter by capability">' + spec.CHIPS.map((/** @type {Lab.CompareChip} */ c) =>
        '<button type="button" class="hud-chip" data-cchip="' + esc(c.id) + '" aria-pressed="' + (chips.indexOf(c.id) >= 0) + '" title="' + esc(c.rule) + '">' + esc(c.label) + '</button>').join('') +
        '<button type="button" class="hud-chip" id="hudCompareClear"' + (chips.length ? '' : ' disabled') + '>Clear</button></div>' +
      '<div class="hud-cmp-scroll" tabindex="0" role="group" aria-label="Comparison table"><table class="hud-matrix hud-cmp"><caption class="sr-only">Board comparison</caption><thead>' + head + '</thead><tbody>' + body + actions + '</tbody></table></div>' +
      '<p class="hud-quiz-note">The first line in each cell is the real hardware. “In the lab” says what this simulator does with it. “Beginner Friendly” means the lab has an Easy guided mission for the board.</p>';
  }

  /** @param {string} attr @param {string} value */
  function refocus(attr, value) {
    if (!panel) return;
    const el = /** @type {HTMLElement | undefined} */ (Array.from(panel.querySelectorAll('[' + attr + ']')).find((n) => n.getAttribute(attr) === value));
    if (el) el.focus();
  }
  /** @param {string} id */
  function toggleChip(id) {
    if (!S() || !S().CHIPS.some((/** @type {Lab.CompareChip} */ c) => c.id === id)) return;
    chips = chips.indexOf(id) >= 0 ? chips.filter((c) => c !== id) : chips.concat([id]);
    paint();
    refocus('data-cchip', id);
  }
  /** The page has changed under the button that was pressed: put focus on the tab that is now current. */
  function focusTab() { const a = /** @type {HTMLElement | null} */ (doc.querySelector('#hudModes a[aria-current="page"]')); if (a) a.focus(); }
  /** @param {string} act @param {Lab.BoardId} id */
  function act(act, id) {
    const shell = root.HudShell;
    if (!shell || boards().indexOf(id) < 0) return false;
    if (act === 'inspect') { shell.setBoard(id); shell.router.go('boards'); focusTab(); return true; }
    if (act === 'quiz') { shell.setBoard(id); shell.router.go('quiz'); focusTab(); return true; }
    if (act === 'mission') {
      const m = firstMission(id);
      if (!m) return false;
      shell.setBoard(id);
      shell.router.go('workbench');
      // The workbench is uncovered by go(). The mission opens after this click has finished, as the Examples button does.
      root.setTimeout(() => {
        try {
          // open() loads the mission's circuit. Its steps live in the Missions panel, which the lab's own button opens.
          if (!root.Missions) { focusTab(); return; }
          const started = root.Missions.open(m.id);
          if (started && typeof started.then === 'function') { started.then(afterOpen, () => afterOpen(false)); return; }
          afterOpen(started);
        }
        catch (e) { if (root.LabDiag) root.LabDiag.log('ui', 'The guided mission could not be opened.', String(e), 'error'); }
      }, 0);
      return true;
    }
    return false;
  }
  /** Show the mission's steps once its project is open. @param {unknown} ok */
  function afterOpen(ok) {
    if (!ok) { focusTab(); return; }
    const steps = doc.getElementById('missionsPanel'), launch = doc.getElementById('bMissions');
    if (steps && steps.hidden && launch) launch.click();
    const first = /** @type {HTMLElement | null} */ (doc.getElementById('missionWire') || doc.getElementById('missionsTitle'));
    if (first && steps && !steps.hidden) { if (first.id === 'missionsTitle') first.tabIndex = -1; first.focus(); } else focusTab();
  }
  function onClick(/** @type {MouseEvent} */ e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (!t || !t.closest) return;
    const chip = /** @type {HTMLElement | null} */ (t.closest('[data-cchip]'));
    const button = /** @type {HTMLButtonElement | null} */ (t.closest('[data-act]'));
    if (chip) toggleChip(String(chip.getAttribute('data-cchip')));
    else if (t.closest('#hudCompareClear')) { chips = []; paint(); refocus('data-cchip', S().CHIPS[0].id); }
    else if (button && !button.disabled) act(String(button.getAttribute('data-act')), /** @type {Lab.BoardId} */ (button.getAttribute('data-board')));
  }

  const api = {
    /** @param {HTMLElement} el the #hudBoards section */
    mount(el) {
      if (panel) return;
      stage = el;
      panel = doc.createElement('div');
      panel.id = 'hudCompare';
      panel.className = 'hud-panel hud-compare';
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-labelledby', 'hudCompareTitle');
      panel.hidden = true;
      panel.innerHTML = '<h3 id="hudCompareTitle" tabindex="-1">Compare boards</h3><p id="hudCompareSay" class="hud-learn-count" role="status" aria-live="polite"></p><div id="hudCompareBody"></div>';
      el.appendChild(panel);
      panel.addEventListener('click', onClick);
      offs.push(() => { if (panel) panel.removeEventListener('click', onClick); });
    },
    enter() {
      if (!panel || !stage) return;
      active = true;
      panel.hidden = false;
      stage.classList.add('is-compare');
      paint();
    },
    leave() {
      if (!active) return;
      active = false;
      if (panel) panel.hidden = true;
      if (stage) stage.classList.remove('is-compare');
    },
    refresh() { if (active) paint(); },
    toggleChip: toggleChip, act: act,
    state: () => {
      const spec = S(), list = boards(), ctx = context();
      return { active: active, chips: chips.slice(), boards: list, matching: spec ? spec.matching(chips, list, ctx) : list, examples: ctx.examples, easyMissions: ctx.easyMissions };
    },
    dispose() { api.leave(); for (const off of offs.splice(0)) off(); if (panel) panel.remove(); panel = null; stage = null; },
  };
  root.HudCompare = api;
})(typeof window !== 'undefined' ? window : globalThis);
