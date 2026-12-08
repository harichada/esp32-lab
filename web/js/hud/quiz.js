/* Quiz & Assemble (?ui=6#quiz). Two exercises on the procedural boards:
 *   Find the part: fault-finding scenarios answered on the live 3D board in the explorer.
 *   Assemble and solder: the bare board, built up by hand (js/hud/assemble.js).
 * Rounds, hints, and explanations come from Lab3D.quizbank, which reads only the board schema. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = /** @type {Document} */ (root.document);
  const EMERALD = 0x10b981, CRIMSON = 0xef4444, AMBER = 0xf59e0b;

  /** @type {HTMLElement | null} */ let stage = null;     // #hudBoards
  /** @type {HTMLElement | null} */ let panel = null;
  /** @type {HTMLElement | null} */ let asmView = null;
  let active = false, mode = 'find', board = /** @type {Lab.BoardId} */ ('esp32'), seed = 0;
  /** @type {any[]} */ let rounds = [];
  let index = 0, score = 0, streak = 0, best = 0, wrong = 0, hintsUsed = 0, answered = false, firstTries = 0;
  /** @type {(() => void)[]} */ const offs = [];

  const L = () => root.Lab3D;
  const X = () => root.HudExplorer;
  const bridge = () => /** @type {Lab.Bridge | null} */ (root.LabStateBridge || null);
  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ ((/** @type {HTMLElement} */ (panel)).querySelector(sel));
  const schema = () => /** @type {Lab.Board3DSchema | null} */ (L() && L().schema ? L().schema.get(board) : null);

  function emit() {
    const b = bridge();
    if (b) b.emit('quiz', { board: board, round: Math.min(index + 1, rounds.length), total: rounds.length, score: score, streak: streak, done: index >= rounds.length });
  }

  /** The Assemble & solder exercise is offered only when its feature switch is on and its scripts loaded. */
  const asmOn = () => !!(root.Features && root.Features.on('assemble') && root.HudAssemble);

  function markup() {
    if (!asmOn()) return '<h3 id="hudQuizTitle">Quiz: find the part</h3>' + findMarkup();
    return '<h3 id="hudQuizTitle">Quiz &amp; Assemble</h3>' +
      '<div class="hud-seg" role="group" aria-label="Exercise">' +
        '<button type="button" data-qmode="find" aria-pressed="true">Find the part</button>' +
        '<button type="button" data-qmode="build" aria-pressed="false">Assemble &amp; solder</button>' +
      '</div>' + findMarkup();
  }
  function findMarkup() {
    return '' +
      '<div id="hudFind">' +
        '<p class="hud-quiz-meta"><span id="hudQuizRound"></span> · Score <output id="hudQuizScore">0</output> · Streak <output id="hudQuizStreak">0</output></p>' +
        '<p id="hudQuizPrompt" class="hud-quiz-prompt" tabindex="-1"></p>' +
        '<p id="hudQuizFeedback" class="hud-quiz-feedback" role="status" aria-live="polite"></p>' +
        '<p id="hudQuizHint" class="hud-quiz-hint"></p>' +
        '<div class="hud-stim-actions">' +
          '<button type="button" class="hud-chip" id="hudQuizHintBtn">Hint</button>' +
          '<button type="button" class="hud-chip" id="hudQuizSkip">Show me</button>' +
          '<button type="button" class="hud-chip" id="hudQuizNext" hidden>Next</button>' +
          '<button type="button" class="hud-chip" id="hudQuizRestart">Start over</button>' +
        '</div>' +
        '<p class="hud-quiz-note">Answer by clicking the part or pin on the board, or by choosing it from the Parts and Pins lists beside it.</p>' +
      '</div>' +
      (asmOn() ? '<div id="hudBuild" hidden></div>' : '');
  }

  // ---------------- find the part ----------------
  function paintRound() {
    if (!panel) return;
    const done = index >= rounds.length, r = rounds[index];
    $('#hudQuizScore').textContent = String(score);
    $('#hudQuizStreak').textContent = String(streak);
    $('#hudQuizRound').textContent = done ? 'Finished' : 'Round ' + (index + 1) + ' of ' + rounds.length;
    $('#hudQuizPrompt').textContent = done
      ? 'You scored ' + score + ' of ' + rounds.length * 100 + '. ' + firstTries + ' of ' + rounds.length + ' on the first try, best streak ' + best + '.'
      : r.prompt;
    (/** @type {HTMLButtonElement} */ ($('#hudQuizHintBtn'))).disabled = done || answered || hintsUsed >= 3;
    $('#hudQuizHintBtn').textContent = hintsUsed ? 'Another hint (' + hintsUsed + ' of 3 used)' : 'Hint';
    (/** @type {HTMLButtonElement} */ ($('#hudQuizSkip'))).disabled = done || answered;
    $('#hudQuizNext').hidden = !answered || done;
    $('#hudQuizNext').textContent = index === rounds.length - 1 ? 'See the result' : 'Next';
  }
  function startFind(/** @type {number} */ withSeed) {
    const s = schema();
    if (!s) return;
    seed = withSeed;
    rounds = L().quizbank.build(s, { seed: seed, count: 8 });
    index = 0; score = 0; streak = 0; best = 0; firstTries = 0;
    beginRound();
  }
  function beginRound() {
    wrong = 0; hintsUsed = 0; answered = false;
    if (panel) { $('#hudQuizFeedback').textContent = ''; $('#hudQuizHint').textContent = ''; delete $('#hudQuizFeedback').dataset.state; }
    if (X()) X().mark(null);
    paintRound(); emit();
  }
  /** @param {{ kind: 'pin' | 'component', id: string }} t */
  function answer(t) {
    const s = schema(), r = rounds[index];
    if (!active || mode !== 'find' || !s || !r || answered || !panel) return;
    const fb = $('#hudQuizFeedback'), bank = L().quizbank;
    if (bank.isRight(r, t)) {
      const pts = bank.points(wrong, hintsUsed), first = wrong === 0 && hintsUsed === 0;
      score += pts;
      if (first) { streak++; firstTries++; best = Math.max(best, streak); } else streak = 0;
      answered = true;
      fb.dataset.state = 'right';
      fb.textContent = (first ? 'Correct, first try. +' + pts + '. ' : 'Correct. +' + pts + '. ') + bank.describe(s, t).replace(/^That is/, 'It is');
      if (X()) { X().mark(t, true); X().burst(t, EMERALD); }
      paintRound(); emit();
      $('#hudQuizNext').focus();
      return;
    }
    wrong++; streak = 0;
    fb.dataset.state = 'wrong';
    fb.textContent = 'Not that one. ' + bank.describe(s, t) + ' Look again.';
    if (X()) X().burst(t, CRIMSON);
    paintRound(); emit();
  }
  function hint() {
    const s = schema(), r = rounds[index];
    if (!s || !r || answered || hintsUsed >= 3 || !panel) return;
    const list = L().quizbank.hints(s, r);
    hintsUsed++;
    streak = 0;
    $('#hudQuizHint').textContent = list.slice(0, hintsUsed).join(' ');
    if (hintsUsed >= 3 && X()) { X().mark(r.accept[0], true); X().burst(r.accept[0], AMBER); }   // the last hint points at it
    paintRound(); emit();
  }
  function reveal() {
    const s = schema(), r = rounds[index];
    if (!s || !r || answered || !panel) return;
    answered = true; streak = 0;
    const fb = $('#hudQuizFeedback');
    fb.dataset.state = 'shown';
    fb.textContent = 'No points for this one. ' + L().quizbank.describe(s, r.accept[0]).replace(/^That is/, 'The answer is');
    if (X()) { X().mark(r.accept[0], true); X().burst(r.accept[0], AMBER); }
    paintRound(); emit();
    $('#hudQuizNext').focus();
  }
  function next() {
    if (!answered) return;
    index++;
    if (index >= rounds.length) { answered = true; if (X()) X().mark(null); paintRound(); emit(); $('#hudQuizPrompt').focus(); return; }
    beginRound();
    $('#hudQuizPrompt').focus();
  }

  // ---------------- mode switch ----------------
  /** @param {string} next find or build */
  function setMode(next) {
    if (!panel || !stage || (next !== 'find' && next !== 'build')) return;
    mode = asmOn() ? next : 'find';
    panel.querySelectorAll('[data-qmode]').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-qmode') === mode)));
    $('#hudFind').hidden = mode !== 'find';
    const build = $('#hudBuild');
    if (build) build.hidden = mode !== 'build';
    stage.classList.toggle('is-build', mode === 'build');
    const A = root.HudAssemble, E = X();
    if (mode === 'build') {
      if (E) { E.setChallenge(null); E.hide(); }
      if (A && asmView) A.enter(asmView, $('#hudBuild'), board);
    } else {
      if (A) A.leave();                 // releases the assembly view's meshes, buffers, context, and listeners
      if (E) { E.setBoard(board); E.setChallenge(answer); E.show(); }
      startFind(seed || 1);
    }
  }

  function onClick(/** @type {MouseEvent} */ e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (!t.closest) return;
    const m = t.closest('[data-qmode]');
    if (m) { setMode(String(m.getAttribute('data-qmode'))); return; }
    if (t.closest('#hudQuizHintBtn')) hint();
    else if (t.closest('#hudQuizSkip')) reveal();
    else if (t.closest('#hudQuizNext')) next();
    else if (t.closest('#hudQuizRestart')) startFind((seed || 1) + 1);
  }

  const api = {
    /** @param {HTMLElement} el the #hudBoards section */
    mount(el) {
      if (panel) return;
      stage = el;
      if (asmOn()) {
        asmView = doc.createElement('div');
        asmView.id = 'hudAssemble';
        asmView.hidden = true;
      }
      panel = doc.createElement('div');
      panel.id = 'hudQuiz';
      panel.className = 'hud-panel hud-quiz';
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-labelledby', 'hudQuizTitle');
      panel.hidden = true;
      panel.innerHTML = markup();
      if (asmView) el.appendChild(asmView);
      el.appendChild(panel);
      panel.addEventListener('click', onClick);
      offs.push(() => { if (panel) panel.removeEventListener('click', onClick); });
    },
    /** Open the quiz for a board. @param {Lab.BoardId} id @param {{ seed?: number, mode?: string }} [o] */
    enter(id, o) {
      if (!panel || !stage) return;
      board = id === 'pico' ? 'pico' : 'esp32';
      active = true;
      seed = (o && o.seed) || seed || (Date.now() % 100000) + 1;
      panel.hidden = false;
      stage.classList.add('is-quizmode');
      setMode((o && o.mode) || mode);
    },
    /** Close it. Ends the challenge and releases everything the assembly view made. */
    leave() {
      if (!active) return;
      active = false;
      if (root.HudAssemble) root.HudAssemble.leave();
      if (X()) X().setChallenge(null);
      if (panel) panel.hidden = true;
      if (stage) stage.classList.remove('is-quizmode', 'is-build');
    },
    /** @param {Lab.BoardId} id */
    setBoard(id) { if (active && id !== board) { board = id === 'pico' ? 'pico' : 'esp32'; setMode(mode); } },
    /** Restart Find the Part with a known order. @param {number} withSeed */
    restart(withSeed) { if (active && mode === 'find') startFind(withSeed); },
    setMode: setMode,
    answer: answer,
    state: () => ({
      active: active, mode: mode, board: board, seed: seed, round: index, total: rounds.length, score: score, streak: streak, best: best,
      wrong: wrong, hints: hintsUsed, answered: answered, done: index >= rounds.length && rounds.length > 0,
      current: rounds[index] ? { id: rounds[index].id, prompt: rounds[index].prompt, accept: rounds[index].accept } : null,
    }),
    dispose() { api.leave(); for (const off of offs.splice(0)) off(); if (panel) panel.remove(); if (asmView) asmView.remove(); panel = null; asmView = null; stage = null; },
  };
  root.HudQuiz = api;
})(typeof window !== 'undefined' ? window : globalThis);
