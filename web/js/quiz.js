/* Find-the-part quiz. Loaded only when ?quiz=1 or <meta name="quiz" content="1"> (SIM_QUIZ). */
(function (root) {
  const Facts = root.BoardFacts;
  if (!Facts) return;
  const state = { board: 'esp32', index: 0, score: 0, clean: true, answered: 0 };

  function question() {
    const board = Facts.get(state.board);
    return board.quiz[state.index] || null;
  }
  function paint() {
    const board = Facts.get(state.board);
    const q = question();
    const done = !q;
    const progress = done ? '' : '<p class="learn-kicker">Question ' + (state.index + 1) + ' of ' + board.quiz.length + '</p><p id="quizPrompt">' + Facts.esc(q.prompt) + '</p>';
    const actions = done ? '' : '<div class="learn-links"><button type="button" id="quizHint">Hint</button><button type="button" id="quizSkip">Skip</button></div><p id="quizNote" role="status"></p>';
    const score = '<p id="quizScore">First try: ' + state.score + ' of ' + board.quiz.length + '</p>';
    const html = '<div class="learn-figure">' + Facts.diagram(board.id) + '</div>' + progress + actions + (done ? '<p>That is the end of this board.</p>' + score : score);
    const panel = Facts.show(board.title + ' quiz', html);
    if (!panel) return;
    const body = panel.querySelector('#learnBody');
    body.onclick = onClick;
    body.onkeydown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const spot = e.target.closest && e.target.closest('[data-spot]');
      if (!spot) return;
      e.preventDefault();
      choose(spot.getAttribute('data-spot'));
    };
  }
  function choose(id) {
    const q = question();
    if (!q) return;
    const body = root.document.getElementById('learnBody');
    const note = body && body.querySelector('#quizNote');
    if (q.accept.indexOf(id) >= 0) {
      if (state.clean) state.score += 1;
      state.answered += 1;
      state.index += 1;
      state.clean = true;
      paint();
      return;
    }
    state.clean = false;
    if (note) note.textContent = 'Not that one. You can still find it, and this question will not count as a first try.';
  }
  function onClick(e) {
    const spot = e.target.closest && e.target.closest('[data-spot]');
    if (spot) { choose(spot.getAttribute('data-spot')); return; }
    if (e.target.closest && e.target.closest('#quizHint')) {
      const q = question();
      state.clean = false;
      const body = root.document.getElementById('learnBody');
      if (body && q) {
        body.querySelectorAll('.learn-spot').forEach((el) => {
          el.classList.toggle('is-hint', q.accept.indexOf(el.getAttribute('data-spot')) >= 0);
        });
        const note = body.querySelector('#quizNote');
        if (note) note.textContent = q.hint;
      }
      return;
    }
    if (e.target.closest && e.target.closest('#quizSkip')) {
      state.clean = false;
      state.index += 1;
      state.clean = true;
      paint();
    }
  }
  function open(id) {
    state.board = Facts.get(id) ? id : 'esp32';
    state.index = 0;
    state.score = 0;
    state.clean = true;
    state.answered = 0;
    paint();
  }

  if (root.LearnHost) {
    root.LearnHost.contribute({
      card(id) { return '<button type="button" class="learn-link" data-quiz="' + id + '">Quiz</button>'; },
    });
  }
  root.Quiz = { open: open, state: state };
})(typeof window !== 'undefined' ? window : globalThis);
