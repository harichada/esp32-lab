/* Board lesson pages. Loaded only when ?lessons=1 or <meta name="lessons" content="1"> (SIM_LESSONS). */
(function (root) {
  const Facts = root.BoardFacts;
  if (!Facts) return;

  function open(id) {
    const board = Facts.get(id) || Facts.get('esp32');
    const specs = board.specs.map(([k, v]) => '<li><span>' + Facts.esc(k) + '</span><strong>' + Facts.esc(v) + '</strong></li>').join('');
    const pitfalls = board.pitfalls.map((p) => '<li>' + Facts.esc(p) + '</li>').join('');
    const groups = board.groups.map((g) => '<button type="button" data-group="' + g.id + '">' + Facts.esc(g.name) + '</button>').join('');
    const notes = board.groups.map((g) => '<p data-note="' + g.id + '" hidden><strong>' + Facts.esc(g.name) + '.</strong> ' + Facts.esc(g.text) + '</p>').join('');
    const examples = board.examples.map(([key, name]) => '<button type="button" data-ex="' + Facts.esc(key) + '">' + Facts.esc(name) + '</button>').join('');
    const missions = (root.Missions ? board.missions : []).map(([mid, name]) => '<button type="button" data-mission-open="' + Facts.esc(mid) + '">' + Facts.esc(name) + '</button>').join('');
    const html = '<p class="learn-kicker">In short</p><p>' + Facts.esc(board.summary) + '</p>' +
      '<h3>Specifications</h3><ul class="learn-specs">' + specs + '</ul>' +
      '<h3>On the board</h3><div class="learn-figure">' + Facts.diagram(board.id) + '</div>' +
      '<h3>Pin guide</h3><div class="learn-groups" role="toolbar" aria-label="Pin groups">' + groups + '</div>' + notes +
      '<h3>Common pitfalls</h3><ul class="learn-pitfalls">' + pitfalls + '</ul>' +
      '<h3>First code</h3><pre class="learn-code"><code>' + Facts.esc(board.code) + '</code></pre><p>' + Facts.esc(board.codeNote) + '</p>' +
      '<h3>Try it</h3><div class="learn-links">' + examples + missions + '</div>';
    const panel = Facts.show(board.title, html);
    if (!panel) return;
    const body = panel.querySelector('#learnBody');
    body.onclick = (e) => {
      const group = e.target.closest('[data-group]');
      if (group) {
        const id = group.getAttribute('data-group');
        const on = group.getAttribute('aria-pressed') !== 'true';
        body.querySelectorAll('[data-group]').forEach((b) => b.setAttribute('aria-pressed', b === group && on ? 'true' : 'false'));
        body.querySelectorAll('.learn-spot').forEach((spot) => {
          const groups = (spot.getAttribute('data-groups') || '').split(/\s+/);
          spot.classList.toggle('is-hot', on && groups.indexOf(id) >= 0);
        });
        body.querySelectorAll('[data-note]').forEach((p) => { p.hidden = p.getAttribute('data-note') !== id || !on; });
        return;
      }
      const ex = e.target.closest('[data-ex]');
      if (ex && root.app && root.app.cmd && root.app.cmd.loadExample) {
        Facts.close();
        if (root.Boards && root.Boards.remember) root.Boards.remember(board.id);
        root.app.cmd.loadExample(ex.getAttribute('data-ex'));
        return;
      }
      const mission = e.target.closest('[data-mission-open]');
      if (mission && root.Missions && root.Missions.open) {
        Facts.close();
        root.Missions.open(mission.getAttribute('data-mission-open'));
      }
    };
  }

  if (root.LearnHost) {
    root.LearnHost.contribute({
      card(id) { return '<button type="button" class="learn-link" data-learn="' + id + '">Learn this board</button>'; },
    });
  }
  root.Lessons = { open: open };
})(typeof window !== 'undefined' ? window : globalThis);
