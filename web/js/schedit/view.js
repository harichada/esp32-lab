/* Schematic editing, on the page: select, move and turn symbols in the schematic view, and Re-tidy.
 *
 * It rides on the existing schematic view (js/schematic.js) through four small hooks: where to place symbols,
 * who takes a press, what to do after a repaint, and what the hover note says. Every change goes through the
 * breadboard editor's undo (app.editor.push) and its "changed" hook, so there is one circuit, one undo stack
 * and one autosave. Positions are part.sch (js/schedit/model.js).
 *
 * Nothing here runs unless the "schedit" switch is on; with it off the schematic view is the view-only one. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Model = root.SchEditModel, Place = root.SchEditPlace;
  const DRAG_PX = 4;
  const LIVE_MS = 60;          // a redraw slower than this while dragging: the wires are redrawn on release instead
  const NOTE = 'Drag to move · R turns it · Shift-click selects more';
  const NS = 'http://www.w3.org/2000/svg';

  /** @param {string} msg */
  function say(msg) {
    const doc = root.document;
    const t = doc.createElement('div');
    t.className = 'toast sch-toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    doc.body.appendChild(t);
    root.setTimeout(() => t.remove(), 2600);
  }

  /**
   * @param {any} app the lab's app object (app.editor, app.proj)
   * @param {any} view the SchematicView
   */
  function attach(app, view) {
    if (!Model || !Place || !view || view._schedit) return view && view._schedit;
    const doc = root.document;
    /** @type {Set<string>} */ let sel = new Set();
    /** @type {string | null} */ let primary = null;
    let quiet = false;           // true while this file is the one calling view.select
    let inDrag = false;          // a part is being dragged: the sheet on screen is a preview, so keys wait

    const on = () => Model.enabled();
    /** Hand placement belongs to the Tidy sheet; "Like breadboard" seats symbols by the board. */
    const editable = () => on() && !!view.proj && !view._useMatch();

    function syncClasses() {
      view.svg.querySelectorAll('.sch-sym').forEach((/** @type {any} */ g) => g.classList.toggle('sel', sel.has(g.dataset.pid)));
      if (hooks.notify) hooks.notify();
    }
    /** Set by js/schedit/access.js: called when the selection or what is in hand changes. @type {{ notify: (() => void) | null }} */
    const hooks = { notify: null };
    /** @param {Iterable<string>} ids @param {string | null} [lead] the one the Inspector shows */
    function setSel(ids, lead) {
      sel = new Set(ids);
      primary = lead && sel.has(lead) ? lead : (sel.size ? [...sel][sel.size - 1] : null);
      quiet = true;
      try { view.select(primary); } finally { quiet = false; }
      syncClasses();
    }

    /** Other parts of schematic editing (wiring) that take presses and keys before selecting and moving do.
     * @type {{ pointer?: (e: any) => boolean, key?: (e: any) => boolean, chord?: (e: any) => boolean, painted?: () => void, reset?: () => void }[]} */
    const plugins = [];

    /** One undoable change to the project. @param {(proj: any) => number} change
     * @param {boolean | 'parts'} [topo] the change joins or separates pins; 'parts' when it adds or removes parts
     * @returns {number} what it changed */
    function edit(change, topo) {
      const ed = app.editor;
      if (ed.hooks.beforeEdit && ed.hooks.beforeEdit() === false) return 0;   // a read-only example that was not copied
      const redo = ed.redoS;
      ed.push();
      const proj = app.proj;
      // Every symbol gets the place it is drawn at before anything moves: on the first move so the rest of the
      // sheet stays put, and later for parts added since.
      const pinned = Model.pinAll(proj, view.model);
      const n = change(proj);
      if (!pinned && !n) { ed.undoS.pop(); ed.redoS = redo; return 0; }      // nothing changed: no undo step, no save
      if (topo === 'parts' && typeof ed.render === 'function') { if (typeof ed._growBoard === 'function') ed._growBoard(); ed.render(); }   // the breadboard view shows the same parts
      else if (topo && typeof ed.renderWires === 'function') ed.renderWires();    // and the same wires
      ed.hooks.changed(!!topo);
      view.rebuild(false);                                                    // the next key press reads this layout
      return n;
    }

    // ---- hooks into the schematic view ----
    const select0 = view.hooks.select;
    view.hooks.select = (/** @type {string | null} */ id) => {
      // The app echoes the Inspector's part back here; that must not shrink a selection of several.
      if (!quiet) { if (id && sel.has(id)) primary = id; else { sel = new Set(id ? [id] : []); primary = id || null; } }
      if (select0) select0(id);
      if (!quiet && on()) syncClasses();
    };
    view.hooks.place = (/** @type {any} */ proj) => (on() ? Place.placer(proj) : null);
    view.hooks.routes = (/** @type {any} */ proj) => (on() && root.SchEditRoute ? root.SchEditRoute.router(proj) : null);
    // Another project: its parts may share names with this one's, so the selection does not carry over.
    const setProject0 = view.setProject.bind(view);
    view.setProject = (/** @type {any} */ proj) => { sel = new Set(); primary = null; for (const p of plugins) if (p.reset) p.reset(); return setProject0(proj); };
    view.hooks.tipNote = () => (editable() ? NOTE : '');
    view.hooks.painted = () => {
      if (!on()) return;
      const have = new Set((view.model ? view.model.symbols : []).map((/** @type {any} */ s) => s.id));
      for (const id of [...sel]) if (!have.has(id)) sel.delete(id);
      if (primary && !sel.has(primary)) primary = sel.size ? [...sel][0] : null;
      syncClasses();
      syncChrome();
      for (const p of plugins) if (p.painted) p.painted();
    };

    /** @param {any} e @returns {{ x: number, y: number }} sheet coordinates */
    function sheetAt(e) {
      const r = view.svg.getBoundingClientRect();
      return { x: view.view.x + (e.clientX - r.left) / view.view.s, y: view.view.y + (e.clientY - r.top) / view.view.s };
    }
    /** @param {Set<string>} ids */
    const groupsOf = (ids) => [...view.svg.querySelectorAll('.sch-sym')].filter((/** @type {any} */ g) => ids.has(g.dataset.pid));

    /** @param {any} e @param {string} pid */
    function pressSymbol(e, pid) {
      if (e.shiftKey || /** @type {any} */ (api).more) {   // add to, or take out of, the selection; no drag ("Select more" is the touch way)
        const next = new Set(sel);
        if (next.has(pid)) next.delete(pid); else next.add(pid);
        setSel(next, next.has(pid) ? pid : null);
        return;
      }
      if (!sel.has(pid)) setSel([pid], pid);
      const moving = new Set(sel);
      const start = { x: e.clientX, y: e.clientY };
      let dragging = false, dx = 0, dy = 0;
      const svg = view.svg;
      if (svg.setPointerCapture) { try { svg.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ } }
      let groups = groupsOf(moving);
      // While a part is dragged its wires go with it: the sheet is laid out again, on a copy of the project, with
      // the dragged parts at the pointer. Nothing is written until the part is let go. On a circuit too large to
      // redraw at that pace the parts alone follow the pointer and the wires are redrawn on release.
      const Sch = root.Schematic;
      /** @type {Map<string, { x: number, y: number, r: number }> | null} */ let base = null;
      let live = !!(Sch && typeof Sch.layout === 'function'), shown = '', frame = 0, previewed = false, slow = 0;
      /** @type {any} */ let last = null;                      // the preview that was drawn; something else may redraw the sheet meanwhile
      const restore = () => { if (previewed) { previewed = false; view._sig = ''; view.rebuild(false); } };
      function preview() {
        frame = 0;
        if (!live || !dragging || !view.active) return;
        const key = dx + ',' + dy;
        if (key === shown && view.model === last) return;
        shown = key;
        if (!base) {
          base = new Map();
          for (const s of view.model ? view.model.symbols : []) {
            const at = Model.posOf(s.part);
            base.set(String(s.id), at ? { x: at.x, y: at.y, r: at.r } : { x: s.x, y: s.y, r: 0 });
          }
        }
        const t0 = Date.now();
        const copy = Object.assign({}, view.proj, { parts: (view.proj.parts || []).map((/** @type {any} */ p) => {
          const at = /** @type {any} */ (base).get(String(p.id));
          if (!at) return p;
          const go = moving.has(p.id);
          return Object.assign({}, p, { sch: { x: at.x + (go ? dx : 0), y: at.y + (go ? dy : 0), r: at.r } });
        }) });
        try {
          view.model = Sch.layout(copy, { match: false, place: Place.placer(copy) || undefined, routes: (root.SchEditRoute && root.SchEditRoute.router(copy)) || undefined });
          last = view.model;
          previewed = true;
          view.paint();
        } catch (err) { live = false; }
        // One slow redraw can be the browser warming up; two in a row is a circuit too large to follow.
        if (Date.now() - t0 > LIVE_MS) { if (++slow >= 2) live = false; } else slow = 0;
        if (!live) { restore(); groups = groupsOf(moving); svg.classList.add('sch-moving'); paint(); }
      }
      const paint = () => {
        if (live) { if (!frame) frame = root.requestAnimationFrame(preview); return; }
        for (const g of groups) { if (dx || dy) g.setAttribute('transform', 'translate(' + dx + ' ' + dy + ')'); else g.removeAttribute('transform'); }
      };
      const stop = () => {
        svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', cancel);
        if (frame) { root.cancelAnimationFrame(frame); frame = 0; }
        inDrag = false;
        svg.classList.remove('sch-moving', 'sch-dragging');
      };
      /** @param {any} ev */
      function move(ev) {
        if (ev.pointerId !== e.pointerId) return;
        if (view._pinchLock) { cancel(); return; }
        const px = ev.clientX - start.x, py = ev.clientY - start.y;
        if (!dragging && Math.hypot(px, py) <= DRAG_PX) return;
        dragging = true; inDrag = true;
        svg.classList.add(live ? 'sch-dragging' : 'sch-moving');
        dx = Model.snap(px / view.view.s); dy = Model.snap(py / view.view.s);
        paint();
      }
      /** @param {any} ev */
      function up(ev) {
        if (ev.pointerId !== e.pointerId) return;
        stop();
        if (view._pinchLock) { back(); return; }
        if (!dragging) { setSel([pid], pid); return; }      // a plain click on one of several: just that one
        if (!dx && !dy) { back(); return; }
        restore();                                           // edit() reads where things are drawn: that must be the project's sheet, not the preview
        const n = edit((proj) => Model.moveBy(proj, moving, dx, dy));
        if (!n) back();
      }
      /** Nothing was moved after all: the sheet as the project has it. */
      function back() { dx = dy = 0; if (previewed) restore(); else if (!live) paint(); }
      function cancel() { stop(); back(); }
      svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', cancel);
    }

    /** Shift-drag on the empty sheet: a box that selects every symbol it touches. @param {any} e */
    function pressBox(e) {
      const svg = view.svg, a = sheetAt(e);
      const host = svg.querySelector('#schRoot') || svg;
      const box = doc.createElementNS(NS, 'rect');
      box.setAttribute('class', 'sch-marquee');
      let drawn = false;
      if (svg.setPointerCapture) { try { svg.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ } }
      /** @param {any} ev */
      const rectOf = (ev) => { const b = sheetAt(ev); return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) }; };
      const stop = () => { svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', stop); box.remove(); };
      /** @param {any} ev */
      function move(ev) {
        if (ev.pointerId !== e.pointerId) return;
        if (view._pinchLock) { stop(); return; }
        if (!drawn && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) <= DRAG_PX) return;
        if (!drawn) { drawn = true; host.appendChild(box); }
        const r = rectOf(ev);
        box.setAttribute('x', String(r.x)); box.setAttribute('y', String(r.y));
        box.setAttribute('width', String(r.x2 - r.x)); box.setAttribute('height', String(r.y2 - r.y));
      }
      /** @param {any} ev */
      function up(ev) {
        if (ev.pointerId !== e.pointerId) return;
        const r = rectOf(ev), was = drawn;
        stop();
        if (!was || view._pinchLock) return;
        const hit = (view.model ? view.model.symbols : []).filter((/** @type {any} */ s) => s.x < r.x2 && s.x + s.w > r.x && s.y < r.y2 && s.y + s.h > r.y).map((/** @type {any} */ s) => s.id);
        setSel(new Set([...sel, ...hit]), hit.length ? hit[hit.length - 1] : primary);
      }
      svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', stop);
    }

    view.hooks.pointer = (/** @type {any} */ e) => {
      if (!editable()) return false;
      for (const p of plugins) if (p.pointer && p.pointer(e)) return true;
      const el = e.target && e.target.closest && e.target.closest('.sch-sym[data-pid]');
      if (el) { pressSymbol(e, el.dataset.pid); return true; }
      if (e.shiftKey) { pressBox(e); return true; }
      return false;                            // the empty sheet: pan, and a click clears the selection, as before
    };

    // ---- keys (called from the app's key handler while the schematic is showing) ----
    const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    /** @param {any} e @returns {boolean} whether the key was used */
    function key(e) {
      if (!editable() || e.ctrlKey || e.metaKey || e.altKey) return false;
      if (inDrag) return true;               // an edit now would read the preview as if it were the project's sheet
      for (const p of plugins) if (p.key && p.key(e)) return true;
      if (e.key === 'r' || e.key === 'R') {
        if (!sel.size) return true;            // R never turns the physical part from the schematic
        const turnable = (view.model ? view.model.symbols : []).some((/** @type {any} */ s) => sel.has(s.id) && Model.canTurn(s));
        if (!turnable) { say('Boards and chips keep their pin names upright, so they are not turned here.'); return true; }
        edit((proj) => Model.turn(proj, sel, view.model));
        return true;
      }
      const step = ARROWS[/** @type {keyof typeof ARROWS} */ (e.key)];
      if (step && sel.size) {
        const k = (e.shiftKey ? 5 : 1) * Model.GRID;
        edit((proj) => Model.moveBy(proj, sel, step[0] * k, step[1] * k));
        return true;
      }
      return false;
    }

    // ---- Re-tidy ----
    /** @type {any} */ let retidy = null;
    function mountRetidy() {
      if (retidy || !on()) return;
      retidy = doc.createElement('button');
      retidy.type = 'button'; retidy.id = 'schRetidy'; retidy.className = 'sch-fitall sch-retidy';
      retidy.textContent = 'Re-tidy';
      retidy.title = 'Put every part back where the Tidy layout draws it';
      retidy.hidden = true;
      retidy.addEventListener('click', () => {
        if (!editable() || !Model.hasPositions(app.proj)) return;
        const ed = app.editor;
        if (ed.hooks.beforeEdit && ed.hooks.beforeEdit() === false) return;
        ed.push();
        Model.clearPositions(app.proj);
        if (root.SchEditRoute) root.SchEditRoute.clearRoutes(app.proj);   // a corner is a place on the sheet that is being cleared
        ed.hooks.changed(false);
        view.rebuild(true);
        say('Tidy layout restored · Undo brings your arrangement back');
      });
      const fit = doc.getElementById('schFitAll'), zoom = doc.querySelector('.zoom-tools');
      if (fit && fit.parentElement) fit.insertAdjacentElement('afterend', retidy);
      else if (zoom) zoom.appendChild(retidy);
    }
    function syncChrome() {
      mountRetidy();
      if (retidy) retidy.hidden = !(view.active && editable() && Model.hasPositions(view.proj));
      view.svg.setAttribute('aria-label', editable() ? 'Electronic schematic. Drag a part to move it.' : 'Electronic schematic, view only');
      view.svg.classList.toggle('sch-edit', editable());
    }

    /** Ctrl/Cmd shortcuts (copy, paste, duplicate, select all) while the schematic is being edited. @param {any} e */
    function chord(e) {
      if (!editable() || !(e.ctrlKey || e.metaKey) || e.altKey) return false;
      if (inDrag) return true;
      for (const p of plugins) if (p.chord && p.chord(e)) return true;
      return false;
    }
    const api = { notify: () => { if (hooks.notify) hooks.notify(); }, onChange: (/** @type {() => void} */ fn) => { hooks.notify = fn; }, primary: () => primary, more: false, tell: (/** @type {string} */ msg) => { void msg; },
      chord: chord, key: key, on: on, editable: editable, selection: () => [...sel], select: setSel, sync: syncChrome, edit: edit, say: say, sheetAt: sheetAt };
    view._schedit = api;
    app.schedit = api;
    // A part in hand comes first: its click places the part, whatever is under the pointer.
    const wirePlugin = root.SchEditWire ? root.SchEditWire.attach(app, view, api) : null;
    /** @type {any} */ (api).wire = wirePlugin;
    const addPlugin = root.SchEditAdd ? root.SchEditAdd.attach(app, view, api) : null;
    /** @type {any} */ (api).parts = addPlugin;
    if (addPlugin) plugins.push(addPlugin);
    const loosePlugin = root.SchEditLoose ? root.SchEditLoose.attach(app, view, api) : null;
    /** @type {any} */ (api).loose = loosePlugin;
    if (loosePlugin) plugins.push(loosePlugin);                  // before wiring: a press on a loose wire selects it
    if (wirePlugin) plugins.push(wirePlugin);
    if (root.SchEditAccess) plugins.push(root.SchEditAccess.attach(app, view, api));   // last: it labels what the others drew
    syncChrome();
    return api;
  }

  const api = { attach: attach, NOTE: NOTE };
  root.SchEdit = api;
})(typeof window !== 'undefined' ? window : globalThis);
