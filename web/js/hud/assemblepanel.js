/* The Assemble and Solder panel: progress, the step card, what the part in hand is for, the kit list,
 * and the buttons. It only shows what Lab3D.assembly says; js/hud/assemble.js owns the exercise and
 * calls paint() after every change. The kit list and the buttons are the whole exercise for a
 * keyboard or a screen reader, and for a browser with no WebGL2. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);
  const esc = (/** @type {unknown} */ s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => (/** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }))[c]);
  /** @param {number} seconds */
  const clock = (seconds) => { const s = Math.max(0, Math.floor(seconds)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const plain = (/** @type {string} */ name) => name.replace(/\.\d+$/, '');

  /** @param {HTMLElement} el @param {string} text */
  function setText(el, text) { if (el && el.textContent !== text) el.textContent = text; }

  /** @param {HTMLElement} host @param {HTMLElement} panel @param {Lab.Board3DSchema} schema @param {any} model */
  function build(host, panel, schema, model) {
    host.innerHTML =
      '<canvas id="hudAsmCanvas" tabindex="0" role="application" aria-label="3D bench with the bare ' + esc(schema.title) + ' board in a holder and the kit parts in a tray. Arrow keys orbit, plus and minus zoom. Every action here is also a button in the panel: the kit list, Rotate, Place, and the solder buttons."></canvas>' +
      '<p id="hudAsmLoading" class="hud-loading">Setting up the bench…</p>';
    panel.innerHTML =
      '<div class="hud-asm-head"><span id="hudAsmCount"></span><span id="hudAsmTimer" role="timer" aria-label="Time on this board">0:00</span></div>' +
      '<progress id="hudAsmBar" class="hud-asm-bar" max="1" value="0" aria-label="Joints soldered"></progress>' +
      '<p id="hudAsmProgress" class="hud-quiz-meta"></p>' +
      '<div class="hud-asm-step"><p id="hudAsmStepNo" class="hud-asm-stepno"></p><p id="hudAsmStep" class="hud-quiz-prompt"></p></div>' +
      '<p id="hudAsmPicked"></p>' +
      '<div class="hud-stim-actions">' +
        '<button type="button" class="hud-chip" id="hudAsmRotate" aria-keyshortcuts="R">Rotate</button>' +
        '<button type="button" class="hud-chip" id="hudAsmPlace">Place on footprint</button>' +
      '</div>' +
      '<p id="hudAsmSay" class="hud-quiz-feedback" role="status" aria-live="polite"></p>' +
      '<ul id="hudAsmPads" class="hud-asm-pads" aria-label="Joints to solder"></ul>' +
      '<div class="hud-stim-actions">' +
        '<button type="button" class="hud-chip" id="hudAsmHint">Hint</button>' +
        '<button type="button" class="hud-chip" id="hudAsmAuto">Auto-place next</button>' +
        '<button type="button" class="hud-chip" id="hudAsmChallenge" aria-pressed="false">Challenge</button>' +
        '<button type="button" class="hud-chip hud-asm-qc" id="hudAsmQc" disabled>Power On QC</button>' +
        '<button type="button" class="hud-chip" id="hudAsmReset">Start over</button>' +
      '</div>' +
      '<p id="hudAsmQcText" class="hud-quiz-feedback" role="status" aria-live="polite"></p>' +
      '<div class="hud-asm-what"><p id="hudAsmWhatTitle" class="hud-asm-stepno"></p><p id="hudAsmWhat"></p></div>' +
      '<p class="hud-asm-stepno" id="hudAsmKitTitle">Kit parts · low parts first</p>' +
      '<ol id="hudAsmKit" class="hud-asm-kit" aria-labelledby="hudAsmKitTitle">' +
        model.items.map((/** @type {any} */ it, /** @type {number} */ i) => '<li><button type="button" class="hud-kit-item" data-item="' + esc(it.id) + '" aria-pressed="false">' +
          '<span class="hud-kit-no" aria-hidden="true">' + (i + 1) + '</span><span class="hud-kit-name">' + esc(it.title) + '</span><span class="hud-kit-state"></span></button></li>').join('') +
      '</ol>' +
      '<p class="hud-quiz-note">The small capacitors and resistors come pre-soldered, like a real kit. This is an assembly exercise: Power On QC is a scripted check of your work and does not run firmware.</p>';
  }

  /** What the step card says. In a challenge it does not name the next part. @param {any} model @param {boolean} intro @param {boolean} challenge */
  function stepText(model, intro, challenge) {
    const now = model.step(), it = now.item;
    if (challenge && it && !intro) return { no: 'Challenge', text: 'Build the board. No part is named for you: choose the order yourself.' };
    if (intro) return { no: 'Unpacking', text: 'Taking the finished board apart. Every kit part goes to the tray.' };
    if (!it) return now.phase === 'done' ? { no: 'Complete', text: 'The board is built and passed its power-on check.' } : { no: 'Final check', text: 'Every part is soldered. Run Power On QC.' };
    const no = 'Step ' + (now.index + 1) + ' of ' + now.total;
    if (now.phase === 'pick') return { no: no, text: 'Pick the ' + it.title + ' from the tray.' };
    if (now.phase === 'place') return { no: no, text: 'Place the ' + it.title + ' on its outlined footprint.' };
    const s = model.stateOf(it.id), made = s.soldered.filter(Boolean).length;
    return { no: no, text: 'Solder the ' + it.title + ': ' + made + ' of ' + s.soldered.length + ' joints made.' };
  }

  /** @param {any} model @param {any} it */
  function padLabel(model, it) {
    const s = model.stateOf(it.id), next = model.nextPad(it.id), made = s.soldered.filter(Boolean).length;
    if (it.kind === 'header') return it.title + ', pin ' + plain(it.pads[next].pins[0]) + ' (' + (made + 1) + ' of ' + it.pads.length + ')';
    return it.title + ', pad ' + (made + 1) + ' of ' + it.pads.length;
  }

  /**
   * @param {HTMLElement} panel @param {any} model
   * @param {{ intro: boolean, challenge: boolean, qcRunning: boolean, qcText: string, seconds: number }} view
   */
  function paint(panel, model, view) {
    const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (panel.querySelector('#' + id));
    const p = model.progress(), picked = model.picked(), state = model.qcState(), now = model.step();
    // Noted before anything is disabled: a browser drops focus from a button the moment it is disabled.
    const focused = /** @type {HTMLButtonElement | null} */ (doc.activeElement && panel.contains(doc.activeElement) ? doc.activeElement : null);
    setText($('hudAsmCount'), p.complete + ' / ' + p.parts + ' parts soldered');
    setText($('hudAsmTimer'), clock(view.seconds));
    const bar = /** @type {HTMLProgressElement} */ ($('hudAsmBar'));
    bar.max = p.pads; bar.value = p.soldered;
    setText($('hudAsmProgress'), 'Placed ' + p.placed + ' of ' + p.parts + ' · Soldered ' + p.soldered + ' of ' + p.pads + (p.mistakes ? ' · ' + p.mistakes + (p.mistakes === 1 ? ' slip' : ' slips') : ''));
    const card = stepText(model, view.intro, view.challenge);
    setText($('hudAsmStepNo'), card.no); setText($('hudAsmStep'), card.text);
    const hold = picked ? model.item(picked) : null;
    setText($('hudAsmPicked'), hold ? 'Holding: ' + hold.title + ', turned ' + model.stateOf(hold.id).rot + '°.' + (hold.polar ? ' It only fits one way round.' : '') : 'Nothing in hand.');
    for (const id of ['hudAsmRotate', 'hudAsmPlace']) (/** @type {HTMLButtonElement} */ ($(id))).disabled = !picked;
    // What the part being worked on is for: the one in hand, else the one the step is about.
    const about = hold || (view.challenge ? null : now.item);
    (/** @type {HTMLElement} */ (panel.querySelector('.hud-asm-what'))).hidden = !about || !about.about;
    if (about && about.about) { setText($('hudAsmWhatTitle'), 'What this part does · ' + about.title); setText($('hudAsmWhat'), about.about); }
    (/** @type {HTMLButtonElement} */ ($('hudAsmHint'))).disabled = view.challenge || now.phase === 'done';
    (/** @type {HTMLButtonElement} */ ($('hudAsmAuto'))).disabled = view.challenge || !now.item;
    $('hudAsmChallenge').setAttribute('aria-pressed', String(view.challenge));
    const qc = /** @type {HTMLButtonElement} */ ($('hudAsmQc'));
    qc.disabled = state === 'locked' || view.qcRunning;
    setText(qc, view.qcRunning ? 'Testing…' : (state === 'passed' ? 'QC passed. Run it again' : 'Power On QC'));
    setText($('hudAsmQcText'), view.qcText);

    // Kit list: one button per part, in build order.
    panel.querySelectorAll('#hudAsmKit [data-item]').forEach((el) => {
      const b = /** @type {HTMLButtonElement} */ (el), id = String(b.dataset.item), s = model.stateOf(id);
      const done = s.placed && s.soldered.every(Boolean);
      b.disabled = s.placed;
      b.setAttribute('aria-pressed', String(picked === id));
      b.classList.toggle('is-next', !view.challenge && !!now.item && now.item.id === id);
      b.dataset.state = done ? 'soldered' : (s.placed ? 'placed' : (picked === id ? 'hand' : 'tray'));
      setText(/** @type {HTMLElement} */ (b.querySelector('.hud-kit-state')), done ? 'Soldered' : (s.placed ? 'Placed' : (picked === id ? 'In hand' : 'Tray')));
    });

    // Joints: one hold-to-solder button per part that is placed and not finished. It always means that part's next joint.
    const pads = $('hudAsmPads'), open = model.items.filter((/** @type {any} */ q) => model.nextPad(q.id) >= 0);
    const sig = open.map((/** @type {any} */ q) => q.id).join('|');
    if (pads.dataset.sig !== sig) {
      const had = doc.activeElement && pads.contains(doc.activeElement);
      pads.dataset.sig = sig;
      pads.innerHTML = open.map((/** @type {any} */ q) => '<li><button type="button" class="hud-chip hud-pad" data-pad="' + esc(q.id) + '"></button></li>').join('');
      if (had) { const first = /** @type {HTMLElement | null} */ (pads.querySelector('button') || panel.querySelector('#hudAsmKit button:not([disabled])') || $('hudAsmQc')); if (first) first.focus(); }
    }
    pads.hidden = !open.length;
    pads.querySelectorAll('[data-pad]').forEach((el) => {
      const it = model.item(String((/** @type {HTMLElement} */ (el)).dataset.pad));
      if (!it) return;
      const label = 'Hold to solder: ' + padLabel(model, it);
      setText(/** @type {HTMLElement} */ (el), label);
    });
    // A button that has just been disabled cannot keep the keyboard: move on to what comes next.
    if (focused && (focused.disabled || !focused.isConnected)) {
      const next = /** @type {HTMLElement | null} */ (pads.querySelector('button') || panel.querySelector('#hudAsmKit .is-next:not([disabled])') ||
        panel.querySelector('#hudAsmQc:not([disabled])') || panel.querySelector('#hudAsmKit button:not([disabled])') || $('hudAsmReset'));
      if (next) next.focus();
    }
  }

  root.HudAssemblePanel = { build: build, paint: paint, clock: clock };
})(typeof window !== 'undefined' ? window : globalThis);
