/* Schematic editing, loose wires: a wire that leads nowhere is shown in red, so it can be seen and put right.
 *
 * The breadboard view shows every wire. The schematic draws connections, and a jumper whose far end sits in an
 * empty breadboard row connects nothing, so it used to be invisible here while still being part of the circuit:
 * the next part pushed into that row would be wired to it without anyone having drawn that. Such a wire is now
 * drawn as a short dashed red stub on the pin it hangs from, ending in an open ring. Select it to delete it, or
 * to carry its free end to another pin.
 *
 * Which wires are loose is decided by js/schedit/ops.js (loose); nothing is stored. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Ops = root.SchEditOps;
  const NS = 'http://www.w3.org/2000/svg';
  const OUT = 22, SIDE = 18, FAN = 10, RING = 5;
  const AWAY = { r: [1, 0], l: [-1, 0], t: [0, -1], b: [0, 1] };

  /**
   * The loose branches that can be drawn, each on the schematic pin it hangs from.
   * @param {any} proj @param {any} model the schematic's layout
   * @returns {{ id: string, wire: any, wires: number, pid: string, pin: string, term: any }[]}
   */
  function stubs(proj, model) {
    const branches = Ops.loose(proj).filter((b) => b.at);
    if (!branches.length || !model) return [];
    /** @type {Map<string, { sym: any, term: any }>} */ const at = new Map();
    for (const sym of model.symbols) {
      const part = Ops.partOf(proj, sym.id);
      for (const t of sym.terms || []) for (const name of Ops.pinsOf(part, t.name)) {
        const p = Ops.pointOf(proj, { pid: sym.id, pin: name });
        if (p && !at.has(Ops.key(p.x, p.y))) at.set(Ops.key(p.x, p.y), { sym: sym, term: t });
      }
    }
    const out = [];
    for (const b of branches) {
      const hit = b.at ? at.get(Ops.key(b.at.x, b.at.y)) : null;
      if (hit) out.push({ id: String(b.wires[0].id), wire: b.wires[0], wires: b.wires.length, pid: String(hit.sym.id), pin: String(hit.term.name), term: hit.term });
    }
    return out;
  }

  /**
   * @param {any} app @param {any} view the SchematicView
   * @param {any} api js/schedit/view.js
   */
  function attach(app, view, api) {
    const doc = root.document, svg = view.svg;
    /** @type {ReturnType<typeof stubs>} */ let drawn = [];
    /** The selected stub, by the id of a wire in its branch. @type {string | null} */ let sel = null;
    /** The wire behind `sel`: after Undo the project's wires are new objects, and the same id may be another wire. @type {any} */ let selWire = null;
    /** @type {string | null} */ let focusId = null;
    /** Where focus goes when the stub that had it is removed. @type {string | null} */ let nextPid = null;

    const find = (/** @type {string | null} */ id) => (id === null ? null : drawn.find((s) => s.id === id) || null);
    /** @param {any} el @returns {string | null} */
    const idOf = (el) => { const g = el && el.closest && el.closest('.sch-loose'); return g ? String(g.dataset.wire) : null; };
    const elOf = (/** @type {string} */ id) => { let hit = null; svg.querySelectorAll('.sch-loose').forEach((/** @type {any} */ g) => { if (!hit && g.dataset.wire === id) hit = g; }); return /** @type {any} */ (hit); };

    function draw() {
      const host = svg.querySelector('#schRoot') || svg;
      let layer = host.querySelector('#schEditLoose');
      if (layer) layer.remove();
      if (!drawn.length) return;
      layer = doc.createElementNS(NS, 'g');
      layer.setAttribute('id', 'schEditLoose');
      /** @type {Map<any, number>} */ const nth = new Map();
      for (const s of drawn) {
        const t = s.term, k = nth.get(t) || 0;
        nth.set(t, k + 1);
        const d = AWAY[/** @type {keyof typeof AWAY} */ (t.dir)] || AWAY.r;
        // Off at a slant, so it is never mistaken for one of the square-cornered wires; a second one leans the other way.
        const lean = (k % 2 ? -1 : 1) * (SIDE + FAN * Math.floor(k / 2));
        const ex = t.x + d[0] * OUT + d[1] * lean, ey = t.y + d[1] * OUT + d[0] * lean;
        const mx = t.x + (ex - t.x) * 0.45, my = t.y + (ey - t.y) * 0.45;
        const g = doc.createElementNS(NS, 'g');
        g.setAttribute('class', 'sch-loose' + (s.id === sel ? ' sel' : ''));
        g.setAttribute('data-wire', s.id);
        g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button');
        const name = 'Loose wire on pin ' + s.pin + ' of ' + s.pid + ': its other end is not connected to anything';
        g.setAttribute('aria-label', name);
        if (s.id === sel) g.setAttribute('aria-current', 'true');
        const title = doc.createElementNS(NS, 'title'); title.textContent = 'Select it to delete it, or to connect it to a pin';   // the name is the label; this is the description
        const line = doc.createElementNS(NS, 'path'); line.setAttribute('class', 'sch-loose-line'); line.setAttribute('d', 'M' + t.x + ' ' + t.y + ' L' + ex + ' ' + ey);
        const ring = doc.createElementNS(NS, 'circle'); ring.setAttribute('class', 'sch-loose-end'); ring.setAttribute('cx', String(ex)); ring.setAttribute('cy', String(ey)); ring.setAttribute('r', String(RING));
        // The target starts away from the pin, which keeps its own target.
        const hit = doc.createElementNS(NS, 'path'); hit.setAttribute('class', 'sch-loose-hit'); hit.setAttribute('d', 'M' + mx + ' ' + my + ' L' + ex + ' ' + ey);
        g.appendChild(title); g.appendChild(line); g.appendChild(ring); g.appendChild(hit);
        layer.appendChild(g);
      }
      host.appendChild(layer);
    }
    function mark() {
      svg.querySelectorAll('.sch-loose').forEach((/** @type {any} */ g) => {
        const on = g.dataset.wire === sel;
        g.classList.toggle('sel', on);
        if (on) g.setAttribute('aria-current', 'true'); else g.removeAttribute('aria-current');
      });
    }
    /** @param {string | null} id */
    function select(id) {
      if (id !== null) { if (api.wire) api.wire.reset(); api.select([], null); }
      sel = id;
      mark();
      const s = find(id);
      selWire = s ? s.wire : null;
      if (s && api.tell) api.tell('Loose wire on pin ' + s.pin + ' of ' + s.pid + ' selected. Delete removes it. C connects it to another pin. Escape deselects.');
      if (api.notify) api.notify();
    }
    /** The selection, dropped when something else has been picked up since. */
    function current() {
      if (sel !== null) {
        const w = api.wire ? api.wire.state() : { wiring: null, net: null };
        if (w.wiring || w.net !== null || api.selection().length || (api.parts && api.parts.state().armed)) { sel = null; mark(); }
      }
      return sel;
    }

    function remove() {
      const s = find(current());
      if (!s) return false;
      sel = null;
      if (focusId === s.id) nextPid = s.pid;
      const n = api.edit((/** @type {any} */ proj) => Ops.removeLoose(proj, s.wire), true);
      if (n) { const msg = n === 1 ? 'Loose wire removed' : 'Loose wires removed (' + n + ')'; api.say(msg); if (api.tell) api.tell(msg + '.'); }
      if (api.notify) api.notify();
      return true;
    }
    /** Carry the free end to another pin: a wire is started from the pin it hangs from and takes this one's place. */
    function connect() {
      const s = find(current());
      if (!s || !api.wire) return false;
      sel = null; mark();
      api.wire.begin({ pid: s.pid, pin: s.pin }, s.wire);
      return true;
    }

    /** @param {any} e @returns {boolean} whether the press was taken */
    function pointer(e) {
      if (view._pinchLock) return false;
      const id = idOf(e.target);
      const w = api.wire ? api.wire.state() : { wiring: null };
      if (id !== null && !w.wiring) { select(id); return true; }
      if (sel !== null) { sel = null; mark(); if (api.notify) api.notify(); }
      return false;
    }
    /** @param {any} e @returns {boolean} whether the key was used */
    function key(e) {
      if (current() === null) return false;
      if (e.key === 'Escape') { select(null); return true; }
      if (e.key === 'Delete' || e.key === 'Backspace') return remove();
      if (e.key === 'c' || e.key === 'C') return connect();
      return false;
    }
    // A stub is a button, so the page's own key handler leaves it alone.
    svg.addEventListener('keydown', (/** @type {any} */ e) => {
      const id = idOf(e.target);
      if (id === null || !api.editable() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (api.wire && api.wire.state().wiring) return;           // a wire in hand is not dropped by a key meant for this one
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); select(id); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); if (current() !== id) select(id); remove(); return; }
      if ((e.key === 'c' || e.key === 'C') && current() === id) { e.preventDefault(); e.stopPropagation(); connect(); return; }
      if (e.key === 'Escape' && current() !== null) { e.preventDefault(); e.stopPropagation(); select(null); }
    });
    // A press anywhere else means focus has moved on: a redraw must not pull it back here.
    svg.addEventListener('pointerdown', (/** @type {any} */ e) => { if (idOf(e.target) === null) { focusId = null; nextPid = null; } }, true);
    svg.addEventListener('focusin', (/** @type {any} */ e) => { focusId = idOf(e.target); });
    svg.addEventListener('focusout', (/** @type {any} */ e) => { if (e.relatedTarget) focusId = idOf(e.relatedTarget); });

    function painted() {
      drawn = api.editable() ? stubs(app.proj, view.model) : [];
      const kept = find(sel);
      if (sel !== null && (!kept || kept.wire !== selWire)) { sel = null; selWire = null; }
      draw();
      // A redraw makes new elements: the one that had focus gets it back.
      const at = doc.activeElement;
      if (focusId !== null && (!at || at === doc.body || at === svg || !at.isConnected)) {
        const el = elOf(focusId), keep = focusId;
        if (el) { try { el.focus({ preventScroll: true }); } catch (err) { /* an old browser without focus() on drawings */ } focusId = keep; }
        else {
          // It was removed: go to the next loose wire, else to the part it hung from, so the place on the sheet is kept.
          focusId = null;
          let to = /** @type {any} */ (svg.querySelector('.sch-loose'));
          if (!to && nextPid !== null) svg.querySelectorAll('.sch-sym[data-pid]').forEach((/** @type {any} */ g) => { if (!to && g.dataset.pid === nextPid) to = g; });
          if (to) { try { to.focus({ preventScroll: true }); } catch (err) { /* as above */ } }
        }
        nextPid = null;
      }
    }
    function reset() { sel = null; selWire = null; focusId = null; nextPid = null; }

    return { pointer: pointer, key: key, painted: painted, reset: reset, remove: remove, connect: connect, state: () => ({ loose: current(), count: drawn.length }) };
  }

  const api = { attach: attach, stubs: stubs };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SchEditLoose = api;
})(typeof window !== 'undefined' ? window : globalThis);
