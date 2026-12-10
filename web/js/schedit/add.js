/* Schematic editing, parts on the page: add a part from the parts list, delete, copy and duplicate.
 *
 * Add: pick a part in the list while the schematic is open, then click the sheet where it should go (Esc
 * cancels), or drag it from the list onto the sheet. Delete removes the selected symbols and the wires that
 * would be left hanging. Ctrl/Cmd+D duplicates the selection, Ctrl/Cmd+C then V copies it, Ctrl/Cmd+A selects
 * every symbol.
 *
 * Every change is one step through api.edit (js/schedit/view.js), so it is undone by the editor's Undo and
 * saved like any other edit. The project work is in js/schedit/partops.js. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const PartOps = root.SchEditParts, Model = root.SchEditModel;
  const NS = 'http://www.w3.org/2000/svg';
  const DRAG_PX = 4, DRAG_TYPE = 'text/x-part';

  /**
   * @param {any} app @param {any} view the SchematicView
   * @param {any} api js/schedit/view.js: edit, say, sheetAt, select, selection, editable
   */
  function attach(app, view, api) {
    const doc = root.document, svg = view.svg, ed = app.editor;
    /** @type {string | null} the part type waiting for a click on the sheet */
    let armed = null;
    /** @type {string[]} what Ctrl+C remembered */
    let clip = [];
    let pastes = 0;                                               // each paste of the same copy lands one step further on
    /** @type {string | null} */ let hint0 = null;

    const open = () => !!(doc.body && doc.body.classList.contains('viewsch'));
    const label = (/** @type {string} */ type) => { const d = root.Parts.T[type]; return (d && d.label) || type; };
    const locked = (/** @type {string} */ type) => {
      if (!(root.GuestParts && root.GuestParts.blocks(type))) return false;
      root.GuestParts.promptType(type);
      return true;
    };
    /** @param {string | null} text */
    function setHint(text) {
      const el = view.host.querySelector('.hint');
      if (!el) return;
      if (text) { if (hint0 === null) hint0 = el.textContent || ''; el.textContent = text; }
      else if (hint0 !== null) { el.textContent = hint0; hint0 = null; }
    }
    function ghost() {
      const host = svg.querySelector('#schRoot') || svg;
      let g = host.querySelector('.sch-ghost');
      if (!armed) { if (g) g.remove(); return null; }
      if (!g) {
        g = doc.createElementNS(NS, 'g'); g.setAttribute('class', 'sch-ghost');
        const r = doc.createElementNS(NS, 'rect');
        r.setAttribute('x', '-30'); r.setAttribute('y', '-20'); r.setAttribute('width', '60'); r.setAttribute('height', '40'); r.setAttribute('rx', '4');
        const t = doc.createElementNS(NS, 'text');
        t.setAttribute('y', '4'); t.setAttribute('text-anchor', 'middle');
        g.appendChild(r); g.appendChild(t);
        g.setAttribute('visibility', 'hidden');
        host.appendChild(g);
      }
      const text = g.querySelector('text');
      if (text) text.textContent = label(armed);
      return g;
    }
    /** @param {any} e */
    const follow = (e) => {
      const g = ghost();
      if (!g) return;
      const p = api.sheetAt(e);
      g.setAttribute('transform', 'translate(' + Model.snap(p.x) + ' ' + Model.snap(p.y) + ')');
      g.removeAttribute('visibility');
    };
    function disarm() {
      if (!armed) return;
      armed = null;
      svg.removeEventListener('pointermove', follow);
      svg.classList.remove('sch-placing');
      setHint(null);
      ghost();
      if (api.notify) api.notify();
    }
    /** @param {string} type */
    function arm(type) {
      if (locked(type)) return;
      disarm();
      if (api.wire && api.wire.reset) api.wire.reset();           // a wire being drawn is dropped: one thing in hand at a time
      armed = type;
      svg.addEventListener('pointermove', follow);
      svg.classList.add('sch-placing');
      setHint('Click the sheet to place the ' + label(type) + ' · Esc cancels');
      ghost();
      if (api.tell) api.tell(label(type) + ' in hand. Click or tap the sheet to place it. Escape cancels.');
      if (api.notify) api.notify();
    }

    /** Add a part with its symbol centred on a point of the sheet. @param {string} type @param {{ x: number, y: number }} at @returns {string | null} its id */
    function place(type, at) {
      if (!PartOps.placeable(type) || locked(type)) return null;
      /** @type {any} */ let made = null;
      api.edit((/** @type {any} */ proj) => {
        made = PartOps.addPart(proj, type);
        if (!made) return 0;
        made.sch = { x: Model.snap(at.x), y: Model.snap(at.y) };
        return 1;
      }, 'parts');
      if (!made) { if (!app.readOnly) api.say((app.proj.parts || []).length >= PartOps.MOST.parts ? 'This project is full: ' + PartOps.MOST.parts + ' parts is the most a project can hold.' : 'That part could not be added.'); return null; }
      // The symbol's size is known only once it is drawn: centre it on the point that was clicked.
      const sym = (view.model ? view.model.symbols : []).find((/** @type {any} */ s) => s.id === made.id);
      const part = (app.proj.parts || []).find((/** @type {any} */ p) => p.id === made.id);
      if (sym && part && part.sch) {
        part.sch = Object.assign({}, part.sch, { x: Model.snap(at.x - sym.w / 2), y: Model.snap(at.y - sym.h / 2) });
        ed.hooks.changed(false);
        view.rebuild(false);
      }
      api.select([made.id], made.id);
      return made.id;
    }

    /** @param {any} e @returns {boolean} whether the press was taken */
    function pointer(e) {
      if (!armed || view._pinchLock) return false;
      const type = armed, start = { x: e.clientX, y: e.clientY, vx: view.view.x, vy: view.view.y };
      let moved = false;
      if (svg.setPointerCapture) { try { svg.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ } }
      const stop = () => { svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', stop); };
      /** @param {any} ev */
      function move(ev) {
        if (ev.pointerId !== e.pointerId) return;
        if (view._pinchLock) { stop(); return; }
        const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) <= DRAG_PX) return;
        moved = true;                                             // a drag still pans the sheet while a part is in hand
        view.view.x = start.vx - dx / view.view.s; view.view.y = start.vy - dy / view.view.s;
        view.apply();
      }
      /** @param {any} ev */
      function up(ev) {
        if (ev.pointerId !== e.pointerId) return;
        stop();
        if (moved || view._pinchLock || armed !== type) return;
        const at = api.sheetAt(ev);
        disarm();
        place(type, at);
      }
      svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', stop);
      return true;
    }

    function removeSelected() {
      const ids = api.selection();
      if (!ids.length) return false;
      const hanging = (/** @type {any} */ proj) => root.SchEditOps.loose(proj).filter((/** @type {any} */ b) => !b.adrift).length;
      let left = 0;
      const n = api.edit((/** @type {any} */ proj) => { const was = hanging(proj), done = PartOps.removeParts(proj, ids); left = Math.max(0, hanging(proj) - was); return done; }, 'parts');
      if (n) {
        api.select([], null);
        const what = n === 1 ? 'Deleted ' + ids[0] : 'Deleted ' + n + ' parts';
        const loose = left ? (left === 1 ? '1 wire is now loose' : left + ' wires are now loose') + ', shown in red' : '';
        if (loose) api.say(what + ' · ' + loose);              // the wires stay, as on a real board: say so
        if (api.tell) api.tell(what + '.' + (loose ? ' ' + loose + '.' : ''));
      }
      return true;
    }
    /** @param {string[]} ids @param {number} [step] how many grid offsets from the originals */
    function duplicate(ids, step) {
      const live = ids.filter((id) => (app.proj.parts || []).some((/** @type {any} */ p) => p.id === id && PartOps.placeable(p.type)));
      if (!live.length) return;
      for (const id of live) { const p = app.proj.parts.find((/** @type {any} */ q) => q.id === id); if (p && locked(p.type)) return; }
      /** @type {string[]} */ let made = [];
      api.edit((/** @type {any} */ proj) => { made = PartOps.duplicate(proj, live, step); return made.length; }, 'parts');
      if (made.length) { api.select(made, made[made.length - 1]); if (api.tell) api.tell(made.length === 1 ? 'Duplicated as ' + made[0] + '.' : 'Duplicated ' + made.length + ' parts.'); }
      if (made.length < live.length && !app.readOnly) api.say('Copied ' + made.length + ' of ' + live.length + ': ' + PartOps.MOST.parts + ' parts is the most a project can hold.');
    }

    /** @param {any} e @returns {boolean} whether the key was used */
    function key(e) {
      if (e.key === 'Escape') { if (!armed) return false; disarm(); return true; }
      if (e.key === 'Delete' || e.key === 'Backspace') return removeSelected();
      return false;
    }
    /** @param {any} e @returns {boolean} whether the shortcut was used */
    function chord(e) {
      const k = String(e.key || '').toLowerCase();
      if (e.shiftKey) return false;
      // Text the user has selected on the page is theirs to copy; and with nothing to act on the key is left alone.
      const picked = root.getSelection ? root.getSelection() : null;
      if (picked && !picked.isCollapsed && String(picked)) return false;
      const sel = api.selection();
      if (k === 'd') { if (!sel.length) return false; if (!e.repeat) duplicate(sel); return true; }
      if (k === 'c') { if (!sel.length) return false; clip = sel; pastes = 0; return true; }
      if (k === 'v') { if (!clip.length) return false; if (!e.repeat) duplicate(clip, ++pastes); return true; }
      if (k === 'a') {
        const ids = (view.model ? view.model.symbols : []).map((/** @type {any} */ s) => s.id);
        api.select(ids, ids.length ? ids[ids.length - 1] : null);
        return true;
      }
      return false;
    }

    // The parts list, the command palette and the HUD all add through editor.addPartInView. While the schematic
    // is open and editable the part goes where the user clicks on the sheet instead.
    const addInView = ed.addPartInView.bind(ed);
    ed.addPartInView = (/** @type {string} */ type) => {
      if (!open() || !api.editable() || !PartOps.placeable(type)) { disarm(); return addInView(type); }
      arm(type);
      return null;
    };
    // Dragging from the parts list onto the sheet.
    const carries = (/** @type {any} */ e) => !!(e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], DRAG_TYPE) >= 0);
    svg.addEventListener('dragover', (/** @type {any} */ e) => { if (api.editable() && carries(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    svg.addEventListener('drop', (/** @type {any} */ e) => {
      if (!api.editable() || !carries(e)) return;
      e.preventDefault();
      const type = String(e.dataTransfer.getData(DRAG_TYPE) || '');
      if (!Object.prototype.hasOwnProperty.call(root.Parts.T, type)) return;      // only a part from the catalog, whatever was dragged in
      if (!PartOps.placeable(type)) { api.say('Add the ' + label(type) + ' in the breadboard view.'); return; }
      disarm();
      place(type, api.sheetAt(e));
    });

    function painted() { if (!api.editable()) disarm(); else if (armed) ghost(); }
    return { pointer: pointer, key: key, chord: chord, painted: painted, reset: disarm, arm: arm, place: place, duplicate: duplicate, remove: removeSelected, state: () => ({ armed: armed }) };
  }

  root.SchEditAdd = { attach: attach };
})(typeof window !== 'undefined' ? window : globalThis);
