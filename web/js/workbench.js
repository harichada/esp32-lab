/* Presentation-only adapters for the original mobile shell. All actions keep
   using the existing editor, runtime, panels, and project commands. */
(function () {
  function boot() {
    const root = document.documentElement;
    if (root.dataset.ui === '2' || root.dataset.ui === '3' || !window.Mobile) return;
    document.body.classList.add('bench-nav');
    const nav = document.createElement('nav');
    nav.id = 'benchPhone';
    nav.setAttribute('aria-label', 'Workbench');
    nav.innerHTML = [
      ['circuit', 'i-chip', 'Circuit'], ['parts', 'i-plus', 'Parts'],
      ['run', 'i-play', 'Run'], ['code', 'i-keyboard', 'Code'], ['more', 'i-more', 'More'],
    ].map(([action, icon, label]) => '<button type="button" data-bench="' + action + '">' +
      '<svg class="ic" aria-hidden="true"><use href="#' + icon + '"/></svg><span>' + label + '</span></button>').join('');
    document.body.appendChild(nav);
    nav.addEventListener('click', e => {
      const button = e.target.closest('[data-bench]');
      if (!button) return;
      const action = button.dataset.bench;
      if (action === 'run') {
        document.getElementById(document.body.classList.contains('running') ? 'bStop' : 'bRun').click();
      } else if (action === 'code') Mobile.openDock('code');
      else Mobile.setSheet(action === 'circuit' || document.body.dataset.msheet === action ? null : action);
    });

    const output = document.createElement('div');
    output.id = 'benchOutputTabs';
    output.setAttribute('role', 'toolbar');
    output.setAttribute('aria-label', 'Output panels');
    output.innerHTML = ['code', 'serial', 'net', 'scope'].map(tab =>
      '<button type="button" data-output="' + tab + '">' +
      ({ code: 'Code', serial: 'Serial', net: 'Network', scope: 'Scope' }[tab]) + '</button>').join('');
    const dock = document.getElementById('dock');
    const heading = dock.querySelector('.m-sh-h');
    if (heading) heading.after(output); else dock.prepend(output);
    output.addEventListener('click', e => {
      const button = e.target.closest('[data-output]');
      if (button) Mobile.openDock(button.dataset.output);
    });

    const more = document.getElementById('mMore');
    if (more) {
      const boards = document.createElement('button');
      boards.type = 'button';
      boards.className = 'bench-board-link';
      boards.textContent = 'Boards & examples';
      boards.onclick = () => { Mobile.setSheet(null); if (window.Boards) Boards.mount(); };
      more.appendChild(boards);
    }

    const original = document.getElementById('bRun');
    function sync() {
      const running = document.body.classList.contains('running');
      const building = original.disabled && !running;
      const button = nav.querySelector('[data-bench="run"]');
      const label = running ? 'Stop' : building ? 'Building…' : 'Run';
      button.querySelector('span').textContent = label;
      button.querySelector('use').setAttribute('href', running ? '#i-stop' : '#i-play');
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-busy', building ? 'true' : 'false');
      button.disabled = building || !window.app || !window.app.proj;
      const sheet = document.body.dataset.msheet;
      nav.querySelectorAll('[data-bench]:not([data-bench="run"])').forEach(item => {
        const selected = item.dataset.bench === (sheet === 'dock' ? 'code' : sheet || 'circuit');
        item.setAttribute('aria-pressed', selected ? 'true' : 'false');
      });
      output.querySelectorAll('[data-output]').forEach(item => {
        const pane = document.getElementById('tab-' + item.dataset.output);
        item.setAttribute('aria-pressed', pane && pane.classList.contains('on') ? 'true' : 'false');
      });
    }
    new MutationObserver(sync).observe(document.body, {
      attributes: true, attributeFilter: ['class', 'data-msheet'],
    });
    new MutationObserver(sync).observe(original, { attributes: true, attributeFilter: ['disabled', 'class'] });
    window.addEventListener('projectchange', sync);
    dock.querySelectorAll('.tab').forEach(tab => {
      new MutationObserver(sync).observe(tab, { attributes: true, attributeFilter: ['class'] });
    });
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
