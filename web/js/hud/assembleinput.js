/* Assemble and Solder: the pointer and the keyboard. Picking a part up from the tray, carrying it,
 * dropping it on the board, putting it back, holding the iron on a pad, and the panel's buttons.
 * It decides nothing: every gesture ends in one of the actions js/hud/assemble.js hands in, and those
 * ask Lab3D.assembly. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);
  const CLICK_PX = 5;      // a press that moves further than this is a drag, not a click

  /** Aim the ray through the pointer. Returns false when the pointer is outside the canvas. @param {any} c @param {PointerEvent} e */
  function aim(c, e) {
    const r = c.engine().canvas.getBoundingClientRect(), q = c.ray();
    q.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    q.raycaster.setFromCamera(q.ndc, c.engine().camera);
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }
  /** @param {any} c @param {PointerEvent} e */
  function padAt(c, e) {
    aim(c, e);
    const hits = c.ray().raycaster.intersectObjects(c.picks().pads, false);
    if (!hits.length) return null;
    // Pads sit close together, so the ray can cross more than one hit area. A pad that is waiting for solder wins.
    for (const hit of hits) {
      const pad = hit.object.userData.pad, s = c.model().stateOf(pad.id);
      if (s && s.placed && !s.soldered[pad.pad]) return pad;
    }
    return hits[0].object.userData.pad;
  }
  /** The part lying in the tray under the pointer, if it can still be picked. @param {any} c @param {PointerEvent} e */
  function trayItemAt(c, e) {
    aim(c, e);
    for (const hit of c.ray().raycaster.intersectObjects(c.picks().tray, false)) {
      const id = String(hit.object.userData.item), s = c.model().stateOf(id);
      if (s && !s.placed) return id;
    }
    return null;
  }
  /** @param {any} c @param {PointerEvent} e */
  function overTray(c, e) { aim(c, e); return c.ray().raycaster.intersectObject(c.picks().floor, false).length > 0; }
  /** Where the pointer's ray meets the plane of the board's top face. @param {any} c @param {PointerEvent} e */
  function boardPoint(c, e) {
    if (!aim(c, e)) return null;
    const q = c.ray();
    return q.raycaster.ray.intersectPlane(q.plane, q.v3) ? { x: q.v3.x, z: q.v3.z } : null;
  }
  /** @param {any} c @param {{ x: number, z: number }} at */
  function onBoard(c, at) {
    const s = c.schema(), slack = root.Lab3D.assembly.DROP_MM + 2;
    return Math.abs(at.x) <= s.pcb.w / 2 + slack && Math.abs(at.z) <= s.pcb.d / 2 + slack;
  }

  /** The 3D view. @param {any} c */
  function wire(c) {
    const canvas = c.engine().canvas, act = c.act;
    let downX = 0, downY = 0, pressed = false, carried = false;
    c.on(canvas, 'pointerdown', (/** @type {PointerEvent} */ e) => {
      downX = e.clientX; downY = e.clientY; pressed = true; carried = false;
      if (e.button !== 0 || c.qcRunning()) return;
      if (c.model().picked()) return;         // the release decides: a click drops, a drag orbits
      const id = trayItemAt(c, e);            // picking up a part ends the unpacking, wherever the others have got to
      if (id) { act.pick(id); carried = true; c.rig().controls.enabled = false; e.preventDefault(); return; }
      const pad = padAt(c, e);
      if (pad && act.startHeat(pad.id, pad.pad, 'view')) { c.rig().controls.enabled = false; e.preventDefault(); }
    });
    c.on(canvas, 'pointermove', (/** @type {PointerEvent} */ e) => {
      const model = c.model();
      if (!model) return;
      if (model.picked()) {
        const at = boardPoint(c, e);
        if (at) {
          const b = c.bench().bounds, hand = c.hand;
          hand.x = Math.max(b.min.x, Math.min(b.max.x, at.x)); hand.z = Math.max(b.min.z, Math.min(b.max.z, at.z)); hand.set = true;
          const rec = c.pieces.get(model.picked());
          if (rec) rec.to = c.handPose(rec.it);
        }
        canvas.style.cursor = 'grabbing';
        return;
      }
      if (pressed) return;
      canvas.style.cursor = trayItemAt(c, e) ? 'grab' : (padAt(c, e) ? 'crosshair' : '');
    });
    const lift = (/** @type {PointerEvent} */ e) => {
      const wasPressed = pressed, wasCarried = carried;
      pressed = false; carried = false;
      const rig = c.rig();
      if (c.heat() === 'view') { act.stopHeat(); if (rig) rig.controls.enabled = true; return; }
      if (rig) rig.controls.enabled = true;
      if (!wasPressed || e.type !== 'pointerup' || e.button !== 0 || !c.model().picked()) return;
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY) > CLICK_PX;
      if (wasCarried) {
        // Picked up on this press. Carried to the board and let go: a drop. Let go anywhere else: it stays in hand.
        const at = moved ? boardPoint(c, e) : null;
        if (at && onBoard(c, at) && !overTray(c, e)) act.dropAt(at.x, at.z);
        return;
      }
      if (moved) return;                      // that was an orbit
      if (overTray(c, e)) { act.pick(null); act.say('Put back in the tray.'); return; }
      const at = boardPoint(c, e);
      if (at && onBoard(c, at)) act.dropAt(at.x, at.z);
      else act.say('Click the board to place the part, or the tray to put it back.');
    };
    c.on(canvas, 'pointerup', lift);
    c.on(canvas, 'pointercancel', lift);
    c.on(canvas, 'pointerleave', (/** @type {PointerEvent} */ e) => { if (c.heat() === 'view') lift(e); });
    c.on(canvas, 'keydown', (/** @type {KeyboardEvent} */ e) => {
      const step = 0.12, rig = c.rig();
      if (!rig) return;
      if (e.key === 'ArrowLeft') rig.nudge(-step, 0, 1);
      else if (e.key === 'ArrowRight') rig.nudge(step, 0, 1);
      else if (e.key === 'ArrowUp') rig.nudge(0, -step, 1);
      else if (e.key === 'ArrowDown') rig.nudge(0, step, 1);
      else if (e.key === '+' || e.key === '=') rig.nudge(0, 0, 0.88);
      else if (e.key === '-' || e.key === '_') rig.nudge(0, 0, 1.14);
      else if (e.key === 'Home') rig.preset('bench');
      else return;
      e.preventDefault(); e.stopPropagation();
    });
  }

  /** The panel: the kit list, the buttons, and hold-to-solder. @param {any} c @param {HTMLElement} p */
  function wireDom(c, p) {
    const act = c.act;
    const near = (/** @type {Event} */ e, /** @type {string} */ sel) => { const t = /** @type {HTMLElement} */ (e.target); return t && t.closest ? /** @type {HTMLElement | null} */ (t.closest(sel)) : null; };
    c.on(p, 'click', (/** @type {MouseEvent} */ e) => {
      const item = near(e, '#hudAsmKit [data-item]');
      if (item) { act.pick(c.model().picked() === item.dataset.item ? null : String(item.dataset.item)); return; }
      if (near(e, '#hudAsmRotate')) act.rotate();
      else if (near(e, '#hudAsmPlace')) act.place();
      else if (near(e, '#hudAsmHint')) act.hint();
      else if (near(e, '#hudAsmAuto')) act.auto();
      else if (near(e, '#hudAsmChallenge')) act.toggleChallenge();
      else if (near(e, '#hudAsmQc')) act.runQc();
      else if (near(e, '#hudAsmReset')) act.reset();
    });
    // Joints: hold with the pointer, or hold Enter or Space. The button always means that part's next joint.
    const padOf = (/** @type {Event} */ e) => { const b = near(e, '[data-pad]'); if (!b) return null; const id = String(b.dataset.pad); return { id: id, pad: c.model().nextPad(id) }; };
    const liftPanel = () => { if (c.heat() === 'panel') act.stopHeat(); };
    c.on(p, 'pointerdown', (/** @type {PointerEvent} */ e) => { const pad = padOf(e); if (pad && e.button === 0) act.startHeat(pad.id, pad.pad, 'panel'); });
    c.on(p, 'pointerup', liftPanel);
    c.on(p, 'pointerleave', liftPanel);
    c.on(p, 'pointercancel', liftPanel);
    c.on(p, 'keydown', (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const pad = padOf(e);
      if (!pad) return;
      e.preventDefault();
      if (!e.repeat) act.startHeat(pad.id, pad.pad, 'panel');
    });
    c.on(p, 'keyup', (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter' || e.key === ' ') liftPanel(); });
    c.on(p, 'focusout', liftPanel);
    c.on(doc, 'keydown', (/** @type {KeyboardEvent} */ e) => {
      const model = c.model();
      if (!c.alive() || !model || !model.picked() || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = /** @type {HTMLElement} */ (e.target);
      if (e.defaultPrevented || (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName || ''))) return;
      // A dialog (sign-in, the command palette) or an editable field owns its own keys, Escape above all.
      if (t && t.closest && t.closest('[role="dialog"],[aria-modal="true"],.modal,[contenteditable]:not([contenteditable="false"])')) return;
      if (doc.querySelector('.modal:not([hidden]),[aria-modal="true"]:not([hidden])')) return;
      if (e.key === 'r' || e.key === 'R') { act.rotate(); e.preventDefault(); e.stopPropagation(); }
      else if (e.key === 'Escape') { act.pick(null); act.say('Put back in the tray.'); e.stopPropagation(); }
    }, true);
  }

  root.HudAssembleInput = { wire: wire, wireDom: wireDom };
})(typeof window !== 'undefined' ? window : globalThis);
