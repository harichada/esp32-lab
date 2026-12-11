/* Schematic editing without a mouse: the keyboard, a screen reader, and a finger.
 *
 * Keyboard: every symbol is a Tab stop. Enter or Space selects it (Shift adds to the selection); the arrow keys,
 * R and Delete then act on it as they do after a click. The pins of a selected symbol are Tab stops too: Enter
 * on a pin starts a wire, Tab then walks the pins the wire may end on, Enter connects, Esc cancels, and Delete
 * on a pin takes its wires off. Focus is put back where it was when the sheet is redrawn.
 *
 * Screen reader: symbols and pins have names, and what happens is said in a polite live region.
 *
 * Touch: an action bar appears for what is selected or in hand (Turn, Duplicate, Delete, Select more, Cancel,
 * Disconnect), since a phone has no R, Delete, Shift or Esc. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const HINT = 'Drag a part to move it · click a pin, then another pin, to wire · R turns · Del removes';
  const HINT_TOUCH = 'Tap a pin, then another pin, to connect. Drag a part to move it.';

  /**
   * @param {any} app @param {any} view the SchematicView
   * @param {any} api js/schedit/view.js (with .wire and .parts, the other two page parts)
   */
  function attach(app, view, api) {
    const doc = root.document, svg = view.svg;
    /** What had focus on the sheet, to put it back after a redraw. @type {{ pid: string, pin: string | null } | null} */
    let focus = null;
    /** @type {HTMLElement | null} */ let bar = null;
    /** @type {HTMLElement | null} */ let live = null;

    const touch = () => {
      try { return !!(doc.body && doc.body.classList.contains('m')) || !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches); } catch (err) { return false; }
    };
    const state = () => ({ wiring: api.wire ? api.wire.state().wiring : null, net: api.wire ? api.wire.state().net : null, armed: api.parts ? api.parts.state().armed : null, sel: api.selection(), loose: api.loose ? api.loose.state().loose : null, stubs: api.loose ? api.loose.state().count : 0 });
    const symEl = (/** @type {string} */ pid) => { let hit = null; svg.querySelectorAll('.sch-sym[data-pid]').forEach((/** @type {any} */ g) => { if (!hit && g.dataset.pid === pid) hit = g; }); return /** @type {any} */ (hit); };

    // ---- saying what happened ----
    function mountLive() {
      if (live && live.isConnected) return;
      live = doc.createElement('div');
      live.id = 'schEditLive'; live.className = 'sr-only sch-live';
      live.setAttribute('aria-live', 'polite'); live.setAttribute('role', 'status');
      view.host.appendChild(live);
    }
    /** @param {string} msg */
    let said = 0;
    api.tell = (msg) => { mountLive(); if (live) live.textContent = String(msg) + (said++ % 2 ? '\u00a0' : ''); };   // the same words twice in a row are still a change, so they are read again

    // ---- names and Tab stops ----
    function label() {
      const s = state(), model = view.model;
      if (!model) return;
      const size = new Map(), terms = new Map();
      for (const sym of model.symbols) for (const t of sym.terms) { size.set(t.net, (size.get(t.net) || 0) + 1); terms.set(String(sym.id) + '\n' + String(t.name), t); }
      const selected = new Set(s.sel);
      svg.querySelectorAll('.sch-sym[data-pid]').forEach((/** @type {any} */ g) => {
        g.setAttribute('tabindex', '0');
        g.setAttribute('aria-roledescription', 'schematic part');
        if (selected.has(g.dataset.pid)) g.setAttribute('aria-current', 'true'); else g.removeAttribute('aria-current');
      });
      svg.querySelectorAll('.sch-pinhit').forEach((/** @type {any} */ c) => {
        const t = terms.get(c.dataset.pid + '\n' + c.dataset.pin) || null;
        const joined = !!t && (t.net === 0 || (size.get(t.net) || 0) > 1);
        c.setAttribute('role', 'button');
        c.setAttribute('aria-label', 'Pin ' + c.dataset.pin + ' of ' + c.dataset.pid + (t && t.net === 0 ? ', on ground' : joined ? ', connected' : ', not connected'));
        // The pins of a selected part, and while a wire is in hand every pin it may end on.
        const stop = s.wiring ? (c.classList.contains('ok') || c.classList.contains('from')) : selected.has(c.dataset.pid);
        c.setAttribute('tabindex', stop ? '0' : '-1');
      });
    }

    // ---- focus ----
    /** @param {any} el */
    const keyOf = (el) => {
      const pin = el && el.closest && el.closest('.sch-pinhit');
      if (pin) return { pid: String(pin.dataset.pid), pin: String(pin.dataset.pin) };
      const sym = el && el.closest && el.closest('.sch-sym[data-pid]');
      return sym ? { pid: String(sym.dataset.pid), pin: null } : null;
    };
    svg.addEventListener('focusin', (/** @type {any} */ e) => { focus = keyOf(e.target); });
    svg.addEventListener('focusout', (/** @type {any} */ e) => { if (e.relatedTarget) focus = keyOf(e.relatedTarget); });   // a redraw takes focus with no successor: keep the note
    function refocus() {
      if (!focus) return;
      const at = doc.activeElement;
      if (at && at !== doc.body && at !== svg && at.isConnected) return;       // focus is somewhere real: leave it
      refocusNow();
    }
    function refocusNow() {
      if (!focus) return;
      const g = symEl(focus.pid);
      if (!g) { focus = null; toSheet(); return; }                           // the part is gone (deleted, undone): go to one that is there
      let el = g;
      if (focus.pin) g.querySelectorAll('.sch-pinhit').forEach((/** @type {any} */ c) => { if (c.dataset.pin === focus.pin) el = c; });
      const keep = focus;
      try { el.focus({ preventScroll: true }); } catch (err) { /* an old browser without focus() on drawings */ }
      focus = keep;
    }

    /** Put focus on the sheet when the thing that had it has gone: the selected part, else the first one. */
    function toSheet() {
      const lead = api.primary && api.primary();
      const el = (lead && symEl(lead)) || svg.querySelector('.sch-sym[data-pid]');
      if (!el) return;
      try { el.focus({ preventScroll: true }); } catch (err) { /* an old browser without focus() on drawings */ }
    }

    // ---- keys on a focused symbol or pin ----
    svg.addEventListener('keydown', (/** @type {any} */ e) => {
      if (!api.editable() || e.ctrlKey || e.metaKey || e.altKey) return;
      const at = keyOf(e.target);
      if (!at) return;
      const enter = e.key === 'Enter' || e.key === ' ';
      if (at.pin) {
        const pin = { pid: at.pid, pin: at.pin };
        if (enter) { e.preventDefault(); e.stopPropagation(); if (api.wire) api.wire.activate(pin); return; }
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); if (api.wire) api.wire.disconnect(pin); return; }
        // A pin is a button, so the page's own key handler leaves it alone: pass Esc, arrows and R on.
        if (api.key(e)) { e.preventDefault(); e.stopPropagation(); }
        return;
      }
      if (!enter) return;
      e.preventDefault(); e.stopPropagation();
      const cur = new Set(api.selection());
      if (e.shiftKey) { if (cur.has(at.pid)) cur.delete(at.pid); else cur.add(at.pid); api.select(cur, cur.has(at.pid) ? at.pid : null); }
      else api.select([at.pid], at.pid);
      api.tell(at.pid + (api.selection().indexOf(at.pid) >= 0 ? ' selected. Arrow keys move it, R turns it, Delete removes it, Tab reaches its pins.' : ' taken out of the selection.'));
    });

    // ---- the action bar ----
    /** @param {string} id @param {string} text @param {string} name @param {() => void} run */
    function button(id, text, name, run) {
      const b = doc.createElement('button');
      b.type = 'button'; b.className = 'sch-act'; b.dataset.act = id; b.textContent = text;
      b.title = name;                                           // the name is the words on the button; this is its description
      b.addEventListener('click', () => { run(); sync(); });
      return b;
    }
    function mountBar() {
      if (bar && bar.isConnected) return;
      bar = doc.createElement('div');
      bar.id = 'schEditBar'; bar.className = 'sch-actbar'; bar.hidden = true;
      bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Schematic editing');
      const press = (/** @type {string} */ key) => () => { api.key({ key: key }); };
      bar.appendChild(button('turn', 'Turn', 'Turn the selected parts a quarter turn (R)', press('r')));
      bar.appendChild(button('dup', 'Duplicate', 'Duplicate the selected parts (Ctrl+D)', () => { if (api.parts) api.parts.duplicate(api.selection()); }));
      bar.appendChild(button('del', 'Delete', 'Delete the selected parts (Delete)', () => { if (api.parts) api.parts.remove(); }));
      const more = button('more', 'Multi-select', 'Each tap adds a part to the selection, or takes it out', () => { api.more = !api.more; });
      more.setAttribute('aria-pressed', 'false');
      bar.appendChild(more);
      bar.appendChild(button('off', 'Disconnect', 'Take the wires off this pin (Delete)', press('Delete')));
      bar.appendChild(button('delnet', 'Delete wires', 'Delete this connection\'s wires (Delete)', press('Delete')));
      bar.appendChild(button('join', 'Connect', 'Carry this loose wire to another pin (C)', () => { if (api.loose) api.loose.connect(); }));
      bar.appendChild(button('delloose', 'Delete wire', 'Delete this loose wire (Delete)', () => { if (api.loose) api.loose.remove(); }));
      bar.appendChild(button('cancel', 'Cancel', 'Cancel (Esc)', press('Escape')));
      view.host.appendChild(bar);
    }
    function sync() {
      if (!api.on()) return;                                    // switch off: nothing of this file is on the page
      mountBar(); mountLive();
      if (!bar) return;
      const on = !!(view.active && api.editable()), s = state();
      const mode = !on ? '' : s.armed ? 'armed' : s.wiring ? 'wiring' : s.net !== null ? 'net' : s.loose !== null ? 'loose' : s.sel.length ? 'sel' : '';
      if (mode !== 'sel') api.more = false;
      const held = !!(doc.activeElement && bar.contains(doc.activeElement));
      const show = { turn: mode === 'sel', dup: mode === 'sel', del: mode === 'sel', more: mode === 'sel', off: mode === 'wiring', delnet: mode === 'net', join: mode === 'loose', delloose: mode === 'loose', cancel: mode === 'armed' || mode === 'wiring' || mode === 'net' || mode === 'loose' };
      bar.querySelectorAll('.sch-act').forEach((/** @type {any} */ b) => { b.hidden = !show[/** @type {keyof typeof show} */ (b.dataset.act)]; });
      const more = bar.querySelector('[data-act="more"]');
      if (more) more.setAttribute('aria-pressed', String(!!api.more));
      bar.hidden = !mode;
      // The button that was pressed may have just gone (Cancel, Delete): focus goes back to the sheet, not to nowhere.
      if (held && (bar.hidden || /** @type {any} */ (doc.activeElement).hidden || doc.activeElement === doc.body)) { if (focus && symEl(focus.pid)) refocusNow(); else toSheet(); }
      seatBar();
      showHint();
      label();
    }
    api.onChange(sync);

    // ---- the hint line ----
    // The editor rewrites the hint whenever the selection changes; while the schematic is being edited it says
    // what can be done here, or what is in hand.
    function hintText() {
      if (!api.editable()) return '';
      const s = state();
      if (s.armed) return (touch() ? 'Tap' : 'Click') + ' the sheet to place the part' + (touch() ? '' : ' · Esc cancels');
      if (s.wiring) return touch() ? 'Tap another pin to connect, or the sheet for a corner.' : root.SchEditWire.HINT;
      if (s.net !== null) return touch() ? 'Connection selected.' : 'Connection selected · Del removes its wires · Esc deselects';
      if (s.loose !== null) return touch() ? 'Loose wire selected: connect it to a pin, or delete it.' : 'Loose wire selected · Del removes it · C connects it to a pin · Esc deselects';
      const note = s.stubs ? (s.stubs === 1 ? '1 loose wire' : s.stubs + ' loose wires') + ' shown in red: ' + (touch() ? 'tap' : 'click') + ' one to fix it' : '';
      if (note) return touch() ? note + '.' : note + ' · ' + HINT;   // first, so it is read before the line runs out of room
      return touch() ? HINT_TOUCH : HINT;
    }
    function showHint() {
      const el = view.host.querySelector('.hint'), text = view.active ? hintText() : '';
      if (el && text && el.textContent !== text) el.textContent = text;
    }
    view.hooks.hint = hintText;
    const ed = app.editor;
    if (ed && typeof ed.setHint === 'function') {
      const setHint = ed.setHint;
      ed.setHint = function (/** @type {any} */ t) { const out = setHint.call(this, t); showHint(); return out; };
    }
    /** On a phone the canvas tools sit along the bottom of the sheet: the bar goes just above them. */
    function seatBar() {
      if (!bar || bar.hidden) return;
      bar.style.bottom = '';
      if (!touch()) return;
      const tools = view.host.querySelector('.canvas-tools'), box = view.host.getBoundingClientRect();
      const t = tools ? tools.getBoundingClientRect() : null;
      if (t && t.height && t.top > box.top + box.height / 2) bar.style.bottom = Math.round(box.bottom - t.top + 8) + 'px';
    }
    // Leaving the schematic for another view: the bar and the hint go with it.
    const setActive0 = view.setActive.bind(view);
    view.setActive = (/** @type {any} */ on) => { const out = setActive0(on); if (api.on()) sync(); return out; };   // with the switch off nothing of this file is mounted
    function painted() { sync(); refocus(); }
    return { painted: painted, reset: () => { focus = null; api.more = false; sync(); }, sync: sync };
  }

  root.SchEditAccess = { attach: attach, HINT: HINT, HINT_TOUCH: HINT_TOUCH };
})(typeof window !== 'undefined' ? window : globalThis);
