/* ESP32 and Pico comparison. Loaded only when ?compare=1 or <meta name="compare" content="1"> (SIM_COMPARE). */
(function (root) {
  const Facts = root.BoardFacts;
  if (!Facts) return;

  function open() {
    const boards = Facts.list();
    const rows = boards[0].specs.map(([label], i) => {
      return '<div class="learn-label">' + Facts.esc(label) + '</div>' +
        boards.map((b) => '<div>' + Facts.esc(b.specs[i][1]) + '</div>').join('');
    }).join('') +
      '<div class="learn-label">Pick this when</div>' +
      boards.map((b) => '<div>' + Facts.esc(b.pick) + '</div>').join('');
    const heads = '<div></div>' + boards.map((b) => '<div><button type="button" data-pick="' + b.id + '">' + Facts.esc(b.title) + '</button></div>').join('');
    const html = '<p>Tap a board name to use that board and open its examples. Tidy stays the schematic default.</p>' +
      '<div class="learn-compare" role="table" aria-label="ESP32 and Pico">' + heads + rows + '</div>';
    const panel = Facts.show('Compare boards', html);
    if (!panel) return;
    panel.querySelector('#learnBody').onclick = (e) => {
      const pick = e.target.closest && e.target.closest('[data-pick]');
      if (pick) Facts.pickBoard(pick.getAttribute('data-pick'));
    };
  }

  if (root.LearnHost) {
    root.LearnHost.contribute({
      bar() { return '<button type="button" class="learn-link" data-compare="1">Compare</button>'; },
    });
  }
  root.Compare = { open: open };
})(typeof window !== 'undefined' ? window : globalThis);
