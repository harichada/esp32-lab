/* Schematic editing, wiring on the page: click a pin, then another pin, to connect them.
 *
 * While a wire is being drawn a rubber-band line follows the pointer, the pins it may end on are ringed, a click
 * on the empty sheet adds a corner to the line, and Esc cancels. Delete while a pin is picked takes the wires
 * off that pin. A click on a drawn wire selects its net and Delete removes the net's wires.
 *
 * The connection itself is an ordinary project wire made by js/schedit/ops.js, through the same undo and
 * "changed" path as every other edit (api.edit in js/schedit/view.js). The corners that were clicked are saved on
 * the wire and the schematic draws it through them (js/schedit/route.js). */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const Ops = root.SchEditOps, Model = root.SchEditModel;
  const NS = 'http://www.w3.org/2000/svg';
  const DRAG_PX = 4, PIN_R = 7, PIN_R_TOUCH = 13, NEAR_PX = 22, NEAR_BODY_PX = 12;
  const HINT = 'Click a pin to connect · click the sheet for a corner · Del takes the wires off this pin · Esc cancels';

  /**
   * @param {any} app @param {any} view the SchematicView
   * @param {any} api js/schedit/view.js: edit, say, sheetAt, select, editable
   */
  function attach(app, view, api) {
    const doc = root.document, svg = view.svg;
    /** `takes` is a loose wire this one replaces when it is finished (js/schedit/loose.js).
     * @type {{ a: { pid: string, pin: string }, pts: { x: number, y: number }[], at: { x: number, y: number } | null, takes?: any } | null} */
    let wiring = null;
    /** @type {number | null} */ let netSel = null;
    /** A pin on the selected net. Net numbers change when the circuit does, so the net is found again from this pin on every paint.
     * @type {{ pid: string, pin: string } | null} */
    let netPin = null;
    /** @type {string | null} */ let hint0 = null;

    /** @param {{ pid: string, pin: string }} at */
    function termAt(at) {
      const sym = (view.model ? view.model.symbols : []).find((/** @type {any} */ s) => s.id === at.pid);
      return sym ? sym.terms.find((/** @type {any} */ t) => t.name === at.pin) || null : null;
    }
    function overlay() {
      const host = svg.querySelector('#schRoot') || svg;
      let g = host.querySelector('#schEditOv');
      if (!g) { g = doc.createElementNS(NS, 'g'); g.setAttribute('id', 'schEditOv'); host.appendChild(g); }
      return g;
    }
    /** @param {string | null} text */
    function setHint(text) {
      const el = view.host.querySelector('.hint');
      if (!el) return;
      if (text) { if (hint0 === null) hint0 = el.textContent || ''; el.textContent = text; }
      else if (hint0 !== null) { el.textContent = hint0; hint0 = null; }
    }

    // ---- drawing ----
    /** Pin targets big enough to hit, inside each symbol so the hover note still names the pin. */
    function addPinTargets() {
      let coarse = false;
      try { coarse = !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches) || !!(doc.body && doc.body.classList.contains('m')); } catch (err) { coarse = false; }
      const base = coarse ? PIN_R_TOUCH : PIN_R;                // a finger needs a bigger target than a mouse
      const groups = new Map();                                   // by id, compared as text: a part id is never put in a selector
      svg.querySelectorAll('.sch-sym[data-pid]').forEach((/** @type {any} */ el) => { if (!groups.has(el.dataset.pid)) groups.set(el.dataset.pid, el); });
      for (const sym of view.model ? view.model.symbols : []) {
        const g = groups.get(String(sym.id));
        if (!g) continue;
        // Never wider than half the way to the next pin, so each target has its own ground on a chip's edge.
        // Pins that are close are neighbours along an edge, so sorting and comparing neighbours finds the pitch.
        let gap = Infinity;
        for (const axis of ['x', 'y']) {
          const other = axis === 'x' ? 'y' : 'x';
          const line = sym.terms.slice().sort((/** @type {any} */ a, /** @type {any} */ b) => (a[other] - b[other]) || (a[axis] - b[axis]));
          for (let i = 1; i < line.length; i++) { const d = Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y); if (d > 0) gap = Math.min(gap, d); }
        }
        const radius = String(Math.max(3, Math.min(base, isFinite(gap) ? gap / 2 : base)));
        for (const t of sym.terms) {
          const c = doc.createElementNS(NS, 'circle');
          c.setAttribute('class', 'sch-pinhit');
          c.setAttribute('cx', String(t.x)); c.setAttribute('cy', String(t.y)); c.setAttribute('r', radius);
          c.setAttribute('data-pid', sym.id); c.setAttribute('data-pin', t.name);
          g.appendChild(c);
        }
      }
    }
    function markTargets() {
      svg.classList.toggle('sch-wiring', !!wiring);
      svg.querySelectorAll('.sch-pinhit').forEach((/** @type {any} */ c) => {
        c.classList.remove('ok', 'no', 'from');
        if (!wiring) return;
        const at = { pid: c.dataset.pid, pin: c.dataset.pin };
        if (at.pid === wiring.a.pid && at.pin === wiring.a.pin) c.classList.add('from');
        else c.classList.add(Ops.canConnect(app.proj, view.model, wiring.a, at).ok ? 'ok' : 'no');
      });
    }
    function drawBand() {
      const g = overlay();
      let band = g.querySelector('.sch-rubber');
      if (!wiring) { if (band) band.remove(); return; }
      const from = termAt(wiring.a);
      if (!from) { cancel(); return; }
      if (!band) { band = doc.createElementNS(NS, 'path'); band.setAttribute('class', 'sch-rubber'); g.appendChild(band); }
      let d = 'M' + from.x + ' ' + from.y;
      for (const p of [...wiring.pts, ...(wiring.at ? [wiring.at] : [])]) d += ' H' + p.x + ' V' + p.y;   // square corners
      band.setAttribute('d', d);
    }
    function markNet() {
      svg.querySelectorAll('.sch-hitnet').forEach((/** @type {any} */ el) => el.classList.toggle('sel', netSel !== null && String(netSel) === el.dataset.net));
    }

    // ---- a wire in progress ----
    /** @param {any} e */
    const follow = (e) => {
      if (!wiring) return;
      const pin = e.target && e.target.closest && e.target.closest('.sch-pinhit');
      const t = pin ? termAt({ pid: pin.dataset.pid, pin: pin.dataset.pin }) : null;
      const p = api.sheetAt(e);
      wiring.at = t ? { x: t.x, y: t.y } : { x: Model.snap(p.x), y: Model.snap(p.y) };
      drawBand();
    };
    /** @param {{ pid: string, pin: string }} at @param {any} [takes] a loose wire the new one replaces */
    function begin(at, takes) {
      if (!termAt(at)) return;
      netSel = null; markNet();
      api.select([], null);
      wiring = { a: at, pts: [], at: null, takes: takes || null };
      svg.addEventListener('pointermove', follow);
      setHint(HINT);
      markTargets(); drawBand();
      if (api.tell) api.tell('Wire started from pin ' + at.pin + ' of ' + at.pid + '. Choose another pin to connect. Escape cancels.');
      if (api.notify) api.notify();
    }
    function cancel() {
      if (!wiring) return;
      wiring = null;
      svg.removeEventListener('pointermove', follow);
      setHint(null);
      markTargets(); drawBand();
      if (api.notify) api.notify();
    }
    /** @param {{ pid: string, pin: string }} at */
    function finish(at) {
      if (!wiring) return;
      const a = wiring.a, corners = wiring.pts.slice(), takes = wiring.takes || null, verdict = Ops.canConnect(app.proj, view.model, a, at);
      if (!verdict.ok) { api.say(verdict.why); return; }
      cancel();
      const made = api.edit((/** @type {any} */ proj) => {
        const wire = Ops.connect(proj, a, at);
        if (wire && corners.length && root.SchEditRoute) root.SchEditRoute.setCorners(wire, corners);   // the wire is drawn through the corners that were clicked
        if (wire && takes) Ops.removeLoose(proj, takes);          // the loose wire's free end has been carried to this pin
        return wire ? 1 : 0;
      }, true);
      if (!made && !app.readOnly) api.say('That connection could not be made.');   // a read-only example has already asked to make a copy
      if (made && api.tell) api.tell('Connected pin ' + a.pin + ' of ' + a.pid + ' to pin ' + at.pin + ' of ' + at.pid + '.');
    }

    /** A press that is a click unless the pointer travels: then it pans the sheet, as a press on the empty sheet does.
     * @param {any} e @param {(ev: any) => void} click */
    function clickOrPan(e, click) {
      const start = { x: e.clientX, y: e.clientY, vx: view.view.x, vy: view.view.y };
      let moved = false;
      if (svg.setPointerCapture) { try { svg.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ } }
      const stop = () => { svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', stop); };
      /** @param {any} ev */
      function move(ev) {
        if (ev.pointerId !== e.pointerId) return;
        if (view._pinchLock) { stop(); return; }
        const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) <= DRAG_PX) return;
        moved = true;
        view.view.x = start.vx - dx / view.view.s; view.view.y = start.vy - dy / view.view.s;
        view.apply();
      }
      /** @param {any} ev */
      function up(ev) {
        if (ev.pointerId !== e.pointerId) return;
        stop();
        if (!moved && !view._pinchLock) click(ev);
      }
      svg.addEventListener('pointermove', move); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', stop);
    }

    /** The pin a finger meant: the nearest one within reach of the touch. Over a part's body the reach is short,
     * so the middle of the part still selects and drags it; with a wire in hand the full reach applies everywhere.
     * @param {any} e @returns {{ pid: string, pin: string } | null} */
    function nearPin(e) {
      if (e.pointerType !== 'touch') return null;
      const body = !wiring && !!(e.target && e.target.closest && e.target.closest('.sch-sym, .sch-hitnet, .sch-loose'));   // a tap on a part or a drawn wire is theirs unless it is right at a pin
      const p = api.sheetAt(e), reach = (body ? NEAR_BODY_PX : NEAR_PX) / (view.view.s || 1);
      let best = null, bd = reach;
      for (const sym of view.model ? view.model.symbols : []) for (const t of sym.terms) {
        const d = Math.hypot(t.x - p.x, t.y - p.y);
        if (d <= bd) { bd = d; best = { pid: String(sym.id), pin: String(t.name) }; }
      }
      return best;
    }

    /** @param {any} e @returns {boolean} whether the press was taken */
    function pointer(e) {
      if (view._pinchLock) return false;                          // two fingers zoom the sheet; they never start a wire
      const pin = e.target && e.target.closest && e.target.closest('.sch-pinhit');
      const at = pin ? { pid: pin.dataset.pid, pin: pin.dataset.pin } : nearPin(e);
      if (wiring) {
        if (at) { finish(at); return true; }
        if (e.target && e.target.closest && e.target.closest('.sch-sym')) return true;      // a part's body: neither a corner nor a move
        clickOrPan(e, (ev) => { if (!wiring) return; const p = api.sheetAt(ev); wiring.pts.push({ x: Model.snap(p.x), y: Model.snap(p.y) }); drawBand(); });
        return true;
      }
      if (at) { begin(at); return true; }
      const line = e.target && e.target.closest && e.target.closest('.sch-hitnet[data-net]');
      if (line) {
        const net = Number(line.dataset.net);
        clickOrPan(e, () => { api.select([], null); netSel = net; netPin = Ops.netPins(view.model, net)[0] || null; markNet(); if (api.notify) api.notify(); });
        return true;
      }
      if (netSel !== null) { netSel = null; markNet(); if (api.notify) api.notify(); }
      return false;
    }

    /** @param {any} e @returns {boolean} whether the key was used */
    function key(e) {
      if (e.key === 'Escape') {
        if (wiring) { cancel(); return true; }
        if (netSel !== null) { netSel = null; markNet(); if (api.notify) api.notify(); return true; }
        return false;
      }
      if (e.key !== 'Delete' && e.key !== 'Backspace') return false;
      if (wiring) {
        const at = wiring.a;
        cancel();
        if (!Ops.wiresAt(app.proj, at).length) { api.say('No wire ends on that pin. A joint made by a breadboard row is changed in the breadboard view.'); return true; }
        const n = api.edit((/** @type {any} */ proj) => Ops.disconnectPin(proj, at), true);
        if (n) { const msg = n === 1 ? '1 wire taken off the pin' : n + ' wires taken off the pin'; api.say(msg); if (api.tell) api.tell(msg + ' ' + at.pin + ' of ' + at.pid + '.'); }
        return true;
      }
      if (netSel !== null) {
        const net = netSel;
        netSel = null;
        if (api.notify) api.notify();
        if (!Ops.netWires(app.proj, view.model, net).length) { markNet(); api.say('These pins share a breadboard row. Move one of them in the breadboard view to separate them.'); return true; }
        let out = { removed: 0, stillJoined: false };
        api.edit((/** @type {any} */ proj) => { out = Ops.deleteNet(proj, view.model, net); return out.removed; }, true);
        if (out.removed && out.stillJoined && net !== 0) api.say('Wires removed. Some of these pins still share a breadboard row; move one in the breadboard view to separate them.');
        return true;
      }
      return false;
    }

    function painted() {
      if (!api.editable()) { if (wiring) cancel(); netSel = null; return; }
      addPinTargets();
      if (wiring && !termAt(wiring.a)) cancel();
      if (netSel !== null) { const t = netPin ? termAt(netPin) : null; netSel = t && t.net !== undefined ? t.net : null; if (netSel === null) netPin = null; }
      markTargets(); drawBand(); markNet();
    }
    function reset() { cancel(); if (netSel !== null) { netSel = null; markNet(); } }
    /** What a press on a pin does, for the keyboard: start a wire there, or end the one in hand. @param {{ pid: string, pin: string }} at */
    function activate(at) { if (!termAt(at)) return; if (wiring) finish(at); else begin(at); }
    /** Take the wires off a pin without starting a wire first. @param {{ pid: string, pin: string }} at */
    function disconnect(at) { if (!termAt(at)) return; if (!wiring || wiring.a.pid !== at.pid || wiring.a.pin !== at.pin) { cancel(); wiring = { a: at, pts: [], at: null }; } key({ key: 'Delete' }); }

    return { pointer: pointer, key: key, painted: painted, reset: reset, activate: activate, begin: begin, disconnect: disconnect, state: () => ({ wiring: wiring ? { a: wiring.a, pts: wiring.pts.slice() } : null, net: netSel }) };
  }

  root.SchEditWire = { attach: attach, HINT: HINT };
})(typeof window !== 'undefined' ? window : globalThis);
