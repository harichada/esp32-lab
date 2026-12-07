/* Presentation-only adapters for the original mobile shell. All actions keep
   using the existing editor, runtime, panels, and project commands. */
(function () {
  function boot() {
    const root = document.documentElement;
    if (root.dataset.ui === '2' || root.dataset.ui === '3' || !window.Mobile) return;
    document.body.classList.add('bench-nav');
    const menu = document.getElementById('tbMore');
    for (const [id, label] of [['bRestart', 'Restart simulation'], ['bReset', 'Reset simulation state']]) {
      const button = document.getElementById(id);
      if (!menu || !button) continue;
      const text = document.createElement('span');
      text.className = 'tb-lab'; text.textContent = label;
      button.appendChild(text);
      menu.appendChild(button);
    }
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

    function mountMoreLinks() {
      const more = document.getElementById('mMore');
      if (!more) return false;
      if (more.querySelector('#benchExamples')) return true;
      const shortcuts = document.createElement('div');
      shortcuts.className = 'bench-more-shortcuts';
      const boards = document.createElement('button');
      boards.type = 'button'; boards.id = 'benchHome'; boards.className = 'bench-board-link';
      boards.textContent = 'Home & boards';
      boards.onclick = () => { Mobile.setSheet(null); if (window.Boards) Boards.mount(); };
      const examples = document.createElement('button');
      examples.type = 'button';
      examples.id = 'benchExamples';
      examples.className = 'bench-board-link';
      examples.textContent = 'Browse examples';
      examples.onclick = () => {
        Mobile.setSheet(null);
        Boards.openExamples(nav.querySelector('[data-bench="more"]'));
      };
      shortcuts.append(boards, examples);
      const heading = more.querySelector('.m-sh-h');
      if (heading) heading.after(shortcuts); else more.prepend(shortcuts);
      const quickLabel = more.querySelector('label[for="mSelExample"]');
      if (quickLabel) quickLabel.textContent = 'Quick open';
      return true;
    }
    if (!mountMoreLinks()) {
      const pendingMore = new MutationObserver(() => {
        if (mountMoreLinks()) pendingMore.disconnect();
      });
      pendingMore.observe(document.body, { childList: true });
    }

    const minimap = document.getElementById('minimap'), side = document.getElementById('side');
    const medium = window.matchMedia('(min-width:901px) and (max-width:1180px)');
    let overview, mapAnchor;
    if (minimap && side) {
      mapAnchor = document.createComment('Circuit overview canvas');
      minimap.before(mapAnchor);
    }
    function placeOverview() {
      if (!mapAnchor) return;
      const compact = medium.matches && !document.body.classList.contains('m');
      if (compact) {
        if (!overview) {
          overview = document.createElement('section');
          overview.className = 'bench-overview';
          overview.setAttribute('aria-label', 'Circuit overview');
          overview.innerHTML = '<h3>Viewport overview</h3>';
          side.appendChild(overview);
        }
        if (minimap.parentElement !== overview) overview.appendChild(minimap);
      } else if (minimap.parentNode !== mapAnchor.parentNode) mapAnchor.after(minimap);
      if (overview) overview.hidden = !compact || minimap.classList.contains('off') ||
        document.body.classList.contains('view3d') || document.body.classList.contains('viewsch');
    }
    window.addEventListener('resize', placeOverview);
    if (minimap) new MutationObserver(placeOverview).observe(minimap, { attributes: true, attributeFilter: ['class'] });

    const original = document.getElementById('bRun');
    function sync() {
      placeOverview();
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
      if (sheet && sheet !== 'more' && window.Boards) Boards.hideHome();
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
