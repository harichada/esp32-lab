/* Mobile shell (<=820px): full-screen canvas, slim top bar, bottom tab bar, bottom sheets, touch gestures.
   Everything here is gated on body.m, which is only set while the viewport is <=820px; desktop is untouched. */
(function () {
  const MQ = window.matchMedia('(max-width: 820px), (pointer: coarse) and (max-height: 520px)');   // phones in portrait, and phones in landscape
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const ic = (id) => `<svg class="ic"><use href="#${id}"/></svg>`;
  const ICONS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' +
    '<symbol id="m-circuit" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M10 6.5h4a2.5 2.5 0 0 1 2.5 2.5v5"/><circle cx="6.5" cy="17.5" r="2.5"/><path d="M6.5 10v5"/></symbol>' +
    '<symbol id="m-code" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4l-3 16"/></symbol>' +
    '<symbol id="m-parts" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><path d="M17.25 14v6.5M14 17.25h6.5"/></symbol>' +
    '<symbol id="m-serial" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="19" height="16" rx="2.5"/><path d="M6.5 9l3 3-3 3M12 15h5"/></symbol>' +
    '<symbol id="m-more" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></symbol>' +
    '<symbol id="m-scope" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="19" height="16" rx="2"/><path d="M5 14h3l2-6 3 9 2-5h4"/></symbol>' +
    '<symbol id="m-sliders" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></symbol>' +
    '</svg>';
  let built = false, app, ed, sheet = null;
  // Set false to hide the phone fit icon. html[data-fit-pill=off] does the same. The % tap still fits.
  const PHONE_FIT_BUTTON = true;

  function installProbeHooks() {
    if (!window.Instruments) return;
    Instruments.onArm = () => {
      // In UI2 phone mode the scope is in the dock sheet ('dock'), not a standalone 'scope' sheet.
      if (document.body.classList.contains('m') && (sheet === 'scope' || sheet === 'dock')) {
        setSheet(null);
        app && app.cmd && app.cmd.toast('Tap a pin or wire to probe');
      }
    };
    Instruments.onProbed = () => {
      if (!document.body.classList.contains('m')) return;
      // In UI2 phone mode, click the dock's Scope tab button to reopen it correctly.
      const ui2Btn = document.querySelector('#ui2PhoneDock [data-tab=scope]');
      if (ui2Btn) ui2Btn.click(); else setSheet('scope');
    };
  }

  function setSheet(name) {
    sheet = name || null; document.body.dataset.msheet = sheet || '';
    const menu = $('#mMenu');
    if (menu) menu.setAttribute('aria-expanded', sheet === 'more' ? 'true' : 'false');
    $$('.m-tab').forEach((b) => b.classList.toggle('on', b.dataset.m === (sheet === 'dock' ? 'more' : sheet || 'circuit')));
    const si = $('#scopeInst'), ms = $('#mScope');
    if (si && ms) { if (sheet === 'scope') { if (si.parentNode !== ms) ms.appendChild(si); } else if (si.parentNode === ms) $('#tab-scope').appendChild(si); }
    const cur = { scope: ['m-scope', 'SCOPE'], code: ['m-code', 'CODE'], parts: ['m-parts', 'PARTS'], serial: ['m-serial', 'SERIAL'], insp: ['m-sliders', 'INSPECT'], more: ['m-more', 'MORE'], dock: ['m-more', 'PANEL'] }[sheet] || ['m-circuit', 'CIRCUIT'];
    const hub = $('#mHub'); if (hub) { hub.querySelector('use').setAttribute('href', '#' + cur[0]); hub.querySelector('.m-hub-t').textContent = cur[1]; hub.setAttribute('aria-label', cur[1] + ', open mode dial'); }
    if (sheet === 'code') dockTab('code'); else if (sheet === 'serial') dockTab('serial');
    if (sheet === 'parts' && window.Mobile_orbit) setTimeout(window.Mobile_orbit, 30);
    if (sheet === 'code') setTimeout(() => app.codeView && app.codeView.refresh && app.codeView.refresh(), 0);
    if (!sheet) $$('.m-sheet input, #dock textarea, #palSearch').forEach((x) => x.blur());
    setTimeout(() => ed && ed.applyView(), 260);
  }
  function dockTab(t) { const b = $(`#tabs [data-tab=${t}]`); if (b && !b.classList.contains('on')) b.click(); const h = $('#dock .m-sh-t'); if (h) h.textContent = b ? b.textContent : t; }
  function openDock(t) { setSheet('dock'); dockTab(t); }

  // drag-to-dismiss on a sheet's handle/header
  function dragClose(el, handle) {
    let y0 = null, dy = 0;
    handle.addEventListener('pointerdown', (e) => { if (e.target.closest('button,input,select')) return; y0 = e.clientY; dy = 0; el.style.transition = 'none'; handle.setPointerCapture(e.pointerId); });
    handle.addEventListener('pointermove', (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); el.style.transform = `translateY(${dy}px)`; });
    const end = () => { if (y0 == null) return; y0 = null; el.style.transition = ''; el.style.transform = ''; if (dy > 70) setSheet(null); };
    handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
  }
  // Phone-only nodes inserted into the desktop panels. Leaving the phone layout
  // takes them back out, so the close buttons do not stay on the desktop headers.
  const phoneChrome = [];
  function trackPhoneChrome(el) {
    if (!el || phoneChrome.some((n) => n.el === el)) return;
    phoneChrome.push({ el, parent: el.parentNode, next: el.nextSibling });
  }
  function syncPhoneChrome(m) {
    for (const rec of phoneChrome) {
      if (m) {
        if (rec.el.parentNode !== rec.parent) rec.parent.insertBefore(rec.el, rec.next && rec.next.parentNode === rec.parent ? rec.next : null);
      } else if (rec.el.parentNode) rec.el.remove();
    }
    if (!m) {
      for (const id of ['palette', 'dock', 'side']) {
        const el = document.getElementById(id); if (!el) continue;
        el.classList.remove('m-sheet');
        el.style.height = ''; el.style.top = ''; el.style.transform = ''; el.style.transition = '';
      }
    } else {
      for (const id of ['palette', 'dock', 'side']) { const el = document.getElementById(id); if (el) el.classList.add('m-sheet'); }
    }
  }
  function sheetHead(el, title, extra) {
    const h = document.createElement('div'); h.className = 'm-sh-h';
    h.innerHTML = `<i class="m-grab"></i><div class="m-sh-row"><span class="m-sh-t">${title}</span>${extra || ''}<button class="m-x" aria-label="Close">${ic('i-x')}</button></div>`;
    el.prepend(h); trackPhoneChrome(h); h.querySelector('.m-x').onclick = () => setSheet(null); dragClose(el, h); return h;
  }

  function build() {
    built = true; app = window.app; ed = app.editor;
    document.body.insertAdjacentHTML('afterbegin', ICONS);
    // top bar: overflow + compact stop
    const top = $('header#top');
    top.insertAdjacentHTML('beforeend', `<button id="mMenu" class="iconbtn m-only" type="button" aria-label="More options" aria-haspopup="dialog" aria-expanded="false" aria-controls="mMore">${ic('m-more')}</button>`);
    $('#mMenu').onclick = () => setSheet(sheet === 'more' ? null : 'more');
    // orbital command dial (bottom centre) + ignition (bottom right) + telemetry ticker
    const modes = [['circuit', 'Circuit', 'm-circuit'], ['code', 'Code', 'm-code'], ['parts', 'Parts', 'm-parts'], ['serial', 'Serial', 'm-serial'], ['insp', 'Inspect', 'm-sliders'], ['scope', 'Scope', 'm-scope'], ['more', 'More', 'm-more']];
    document.body.insertAdjacentHTML('beforeend', `<div id="mScrim" class="m-only"></div>
      <nav id="mDial" class="m-only" aria-label="Mode dial"><div class="m-orbit">${modes.map(([k, n, i], j) => `<button class="m-tab" data-m="${k}" style="--j:${j}" aria-label="${n}">${ic(i)}<span>${n}</span></button>`).join('')}</div>
        <button id="mHub" aria-label="CIRCUIT, open mode dial"><svg class="m-ring" viewBox="0 0 80 80"><circle cx="40" cy="40" r="36"/><circle cx="40" cy="40" r="30" class="m-ring2"/></svg><span class="m-hub-i">${ic('m-circuit')}</span><span class="m-hub-t">CIRCUIT</span></button></nav>
      <button id="mIgnite" class="m-only" aria-label="Run"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" class="m-ig-bg"/><circle cx="40" cy="40" r="34" class="m-ig-p" pathLength="100"/></svg><span class="m-ig-i">${ic('i-play')}</span><span class="m-ig-t">RUN</span></button>
      <div id="mTicker" class="m-only" role="region" aria-label="Status"><div id="mTickT"></div></div><div id="mCount" class="m-only"></div><div id="mFlash" class="m-only"></div>`);
    const dial = $('#mDial'); let dialOpen = false;
    const openDial = (v) => { dialOpen = v; dial.classList.toggle('open', v); document.body.classList.toggle('m-dial', v); haptic(6); };
    $('#mHub').onclick = () => openDial(!dialOpen);
    dial.querySelector('.m-orbit').onclick = (e) => { const b = e.target.closest('.m-tab'); if (!b) return; const k = b.dataset.m; openDial(false); haptic(10);
      if (k === 'insp' && !(ed.sel && ed.sel.part)) { app.cmd.toast('Select a part first, then Inspect'); return; } setSheet(k === 'circuit' || k === sheet ? null : k); };
    $('#mScrim').onclick = () => { if (dialOpen) openDial(false); setSheet(null); };
    $('#mMenu').onclick = () => setSheet(sheet === 'more' ? null : 'more');
    ignition();
    $('#stageWrap').insertAdjacentHTML('beforeend', `<button id="mParts" class="m-only" aria-label="Add parts">${ic('i-plus')}<span>PARTS</span></button>`);
    $('#mParts').onclick = () => { haptic(6); setSheet(sheet === 'parts' ? null : 'parts'); setTimeout(() => window.Mobile_orbit && window.Mobile_orbit(), 350); };
    telemetry();
    // sheets: parts (palette), code/serial/other (dock), inspector (side), more (new)
    const pal = $('#palette'); pal.classList.add('m-sheet'); sheetHead(pal, 'Parts');
    const chips = document.createElement('div'); chips.className = 'm-chips';
    const cats = $$('.pcat', pal).map((c) => c.dataset.cat);
    chips.innerHTML = ['All', ...cats].map((c, i) => `<button class="m-chip${i ? '' : ' on'}" data-c="${c}">${c}</button>`).join('');
    $('.pal-search', pal).after(chips); trackPhoneChrome(chips);
    chips.onclick = (e) => { const b = e.target.closest('.m-chip'); if (!b) return; $$('.m-chip', chips).forEach((x) => x.classList.toggle('on', x === b)); filterCat(b.dataset.c); track.scrollLeft = 0; requestAnimationFrame(() => window.Mobile_orbit()); b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); };
    function filterCat(c) { $$('.pitem', track).forEach((it) => it.classList.toggle('m-off', c !== 'All' && it.dataset.cat !== c)); $$('.pcat', pal).forEach((h) => { const on = c === 'All' || h.dataset.cat === c; h.classList.toggle('m-off', !on); h.nextElementSibling.classList.toggle('m-off', !on); if (on) { h.classList.remove('closed'); h.nextElementSibling.classList.remove('closed'); } }); }
    $('#palSearch').setAttribute('enterkeyhint', 'search');
    const pl = $('#palList'); let cr = 0;
    const track = document.createElement('div'); track.id = 'mTrack'; track.className = 'm-only'; pl.before(track);
    $$('.pgrid', pl).forEach((g) => [...g.children].forEach((it) => { it.dataset.cat = g.dataset.cat; }));
    window.Mobile_track = (on) => { if (on) $$('.pitem', pl).forEach((it) => track.appendChild(it)); else { $$('.pitem', track).forEach((it) => { const g = pl.querySelector(`.pgrid[data-cat="${CSS.escape(it.dataset.cat)}"]`); if (g) g.appendChild(it); it.style.transform = ''; it.style.opacity = ''; }); } };
    const orbit = () => { cr = 0; if (!document.body.classList.contains('m') || sheet !== 'parts') return; const r = track.getBoundingClientRect(), cx = r.left + r.width / 2;
      for (const it of track.querySelectorAll('.pitem')) { if (it.offsetParent === null) continue; const b = it.getBoundingClientRect(); const d = Math.max(-1.6, Math.min(1.6, (b.left + b.width / 2 - cx) / (r.width / 2)));
        const flat = pal.classList.contains('plib');   // the Parts library keeps every card upright and fully lit
        it.style.transform = RM.matches || flat ? '' : `perspective(700px) translateZ(${(-Math.abs(d) * 70).toFixed(1)}px) rotateY(${(-d * 32).toFixed(1)}deg)`; it.style.opacity = flat ? '' : (1 - Math.min(0.65, Math.abs(d) * 0.4)).toFixed(2); it.classList.toggle('m-focus', Math.abs(d) < 0.22); } };
    track.addEventListener('scroll', () => { if (!cr) cr = requestAnimationFrame(orbit); }, { passive: true });
    window.Mobile_orbit = () => requestAnimationFrame(orbit);
    $('#palSearch').addEventListener('input', () => { track.scrollLeft = 0; const any = $$('.pitem', track).some((x) => !x.hidden && !x.classList.contains('m-off')); track.classList.toggle('m-empty', !any); requestAnimationFrame(orbit); });
    track.addEventListener('click', (e) => {
      const it = e.target.closest('.pitem'); if (!it) return;
      if (it.getAttribute('data-guest-locked') === '1' || (window.GuestParts && GuestParts.blocks(it.dataset.type))) {
        e.preventDefault(); e.stopPropagation();
        if (window.GuestParts) GuestParts.promptType(it.dataset.type);
        return;
      }
      setSheet(null); app.cmd.toast('Added ' + (it.querySelector('.pitem-name') || it.querySelector('span')).textContent + ' · drag to place');
    }, true);
    const dock = $('#dock'); dock.classList.add('m-sheet'); sheetHead(dock, 'Code');
    const side = $('#side'); side.classList.add('m-sheet'); sheetHead(side, 'Properties');
    // symbol bar for the code editor
    const syms = ['Tab', '{', '}', '(', ')', ';', '=', '"', '<', '>', '[', ']', '&', '|', '!', '+', '-', '*', '/', '#', "'", '_', ':', ','];
    const sb = document.createElement('div'); sb.className = 'm-symbar m-only'; sb.innerHTML = syms.map((s) => `<button data-s="${s.replace(/"/g, '&quot;')}">${s.replace(/</g, '&lt;')}</button>`).join('');
    $('#codeWrap').after(sb); trackPhoneChrome(sb);
    sb.addEventListener('pointerdown', (e) => e.preventDefault());   // keep the keyboard up
    sb.onclick = (e) => { const b = e.target.closest('[data-s]'); if (!b) return; const ta = $('#code'); const t = b.dataset.s === 'Tab' ? '  ' : b.dataset.s;
      ta.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: t, bubbles: true, cancelable: true }));
      const s = ta.selectionStart; ta.setRangeText(t, s, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus(); };
    $('#code').setAttribute('autocorrect', 'off');
    // More sheet
    const more = document.createElement('section'); more.id = 'mMore'; more.className = 'panel m-sheet m-only';
    more.innerHTML = `<div class="m-more-b">${window.SupportCta ? window.SupportCta.menuItem('phone') : ''}
      <div class="m-grp"><div class="m-lbl">Interface</div><div class="m-list"><button type="button" id="mTryUi" data-a="ui3">Try new UI (Studio Dark)</button></div></div>
      <div class="m-grp"><label class="m-lbl" for="mSelExample">Examples</label><div class="m-selwrap" id="mExWrap"></div></div>
      <div class="m-grp"><div class="m-lbl">Project</div><div class="m-grid">
        <button data-a="projects">${ic('i-folder')}<span>My projects</span></button><button data-a="save">${ic('i-save')}<span>Save</span></button>
        <button data-a="download">${ic('i-download')}<span>Download</span></button><button data-a="import">${ic('i-upload')}<span>Import</span></button></div></div>
      <div class="m-grp"><div class="m-lbl">Simulation</div><div class="m-grid">
        <button data-a="restart">${ic('i-restart')}<span>Restart</span></button><button data-a="reset">${ic('i-reset')}<span>Reset state</span></button>
        <button data-a="fit">${ic('i-fit')}<span>Fit to view</span></button><button data-a="theme">${ic('i-sun')}<span>Theme</span></button></div></div>
      <div class="m-grp"><div class="m-lbl">Panels</div><div class="m-list">
        <button data-d="code">Code</button><button data-d="serial">Serial</button><button data-d="bom">Parts list (BOM)</button><button data-d="net">Network</button><button data-d="dev">Devices</button><button data-d="scope">Scope</button><button data-d="build">Build log</button><button data-d="about">About</button></div></div>
      <div class="m-grp"><div class="m-lbl">Wiring</div><div class="m-wire" id="mWire"><p class="m-wire-cap">New wire colour. This does not change a selected part.</p></div></div>
      <div class="m-grp"><div class="m-lbl">Feedback</div><div class="m-wire"><label class="m-sw"><input type="checkbox" id="mHap"><span>Haptics</span></label><label class="m-sw"><input type="checkbox" id="mSnd"><span>Sound effects</span></label></div></div>
      <div class="m-legal"><span id="mConn" class="conn"><i></i><span>backend</span></span><a href="help/index.html" target="_blank" rel="noopener">Help</a><a href="notices.html" target="_blank" rel="noopener">Open-source notices</a><small>Open Source Box · © 2026 Hari Kishore Chada. Not affiliated with Espressif, Raspberry Pi, Arduino or Wokwi.</small>${window.Sponsor ? window.Sponsor.row('phone') : ''}</div></div>`;
    document.body.appendChild(more); sheetHead(more, 'More');
    if (window.clAuth && window.clAuth.mountMobile) window.clAuth.mountMobile();
    // full-screen oscilloscope HUD sheet (the instrument DOM moves here while open)
    const msc = document.createElement('section'); msc.id = 'mScope'; msc.className = 'panel m-sheet m-only'; document.body.appendChild(msc); sheetHead(msc, 'Oscilloscope', '<span class="m-sc-tag">MSO-4 · LIVE</span>');
    installProbeHooks();
    more.onclick = (e) => { const b = e.target.closest('[data-a],[data-d]'); if (!b) return; const a = b.dataset.a;
      if (b.dataset.d === 'scope' || b.dataset.d === 'code' || b.dataset.d === 'serial') { setSheet(b.dataset.d); return; }
      if (b.dataset.d) { openDock(b.dataset.d); return; }
      if (a === 'ui3') { const sw = document.getElementById('uiSwitch'); if (sw) sw.click(); return; }
      if (a === 'projects') { setSheet(null); app.cmd.projects(); } else if (a === 'save') { app.cmd.save(); } else if (a === 'download') app.cmd.download();
      else if (a === 'import') $('#fileIn').click(); else if (a === 'restart') { setSheet(null); app.cmd.restart(); } else if (a === 'reset') $('#bReset').click();
      else if (a === 'fit') { setSheet(null); fitActive(); } else if (a === 'theme') $('#bTheme').click(); };
    // examples select: a mobile copy that drives the real one
    const ex = $('#selExample').cloneNode(true); ex.id = 'mSelExample'; ex.value = ''; $('#mExWrap').appendChild(ex);
    ex.onchange = () => { const v = ex.value; ex.value = ''; if (!v) return; const s = $('#selExample'); s.value = v; s.dispatchEvent(new Event('change')); setSheet(null); };
    $('#mWire').append($('#selWireColor').cloneNode(true)); const wc = $('#mWire select'); wc.id = 'mWireColor'; wc.value = $('#selWireColor').value; wc.onchange = () => { const s = $('#selWireColor'); s.value = wc.value; s.dispatchEvent(new Event('change')); };
    for (const id of ['cbOrtho', 'cbFlow']) { const src = $('#' + id), l = document.createElement('label'); l.className = 'm-sw'; l.innerHTML = `<input type="checkbox"><span>${id === 'cbOrtho' ? 'Right-angle wires' : 'Animate current flow'}</span>`; const c = l.firstChild; c.checked = src.checked; c.onchange = () => { if (src.checked !== c.checked) src.click(); }; $('#mWire').append(l); }
    $('#mHap').checked = clStorage.local.getItem('esp32lab.haptics') !== '0'; $('#mHap').onchange = (e) => clStorage.local.setItem('esp32lab.haptics', e.target.checked ? '1' : '0');
    $('#mSnd').checked = clStorage.local.getItem('esp32lab.sound') === '1'; $('#mSnd').onchange = (e) => { clStorage.local.setItem('esp32lab.sound', e.target.checked ? '1' : '0'); sound(660); };
    new MutationObserver(() => { $('#mConn').className = $('#connDot').className; $('#mConn').title = $('#connDot').title; }).observe($('#connDot'), { attributes: true });
    $('#mConn').className = $('#connDot').className;
    // selection actions floating over the canvas
    const sel = document.createElement('div'); sel.id = 'mSel'; sel.className = 'm-only';
    sel.innerHTML = `<button data-a="rot" aria-label="Rotate">${ic('i-rotate')}</button><button data-a="flip" aria-label="Flip">Flip</button><button data-a="flipH" aria-label="Flip horizontal" hidden>Flip H</button><button data-a="flipV" aria-label="Flip vertical" hidden>Flip V</button><button data-a="props" aria-label="Properties">${ic('m-sliders')}<span>Properties</span></button><button data-a="del" class="danger" aria-label="Delete">${ic('i-trash')}</button>`;
    $('#stageWrap').appendChild(sel);
    sel.onclick = (e) => { const b = e.target.closest('[data-a]'); if (!b || b.getAttribute('aria-disabled') === 'true') return; if (document.body.classList.contains('viewsch') && (b.dataset.a === 'rot' || b.dataset.a === 'del')) return; if (b.dataset.a === 'rot') ed.rotateSel(); else if (b.dataset.a === 'flip' || b.dataset.a === 'flipH') ed.flipSel('x'); else if (b.dataset.a === 'flipV') ed.flipSel('y'); else if (b.dataset.a === 'del') ed.deleteSel(); else setSheet('insp'); };
    const hs = ed.hooks.selected; ed.hooks.selected = (s) => {
      hs(s);
      const has = !!(s && (s.part || s.wire));
      document.body.classList.toggle('m-has-sel', has);
      sel.querySelector('[data-a=rot]').hidden = !(s && s.part);
      const sch = document.body.classList.contains('viewsch');
      const part = s && s.part && ed.part(s.part);
      const physical = !!(part && window.Parts && Parts.canPhysicalFlip(part));
      const tip = (window.Parts && Parts.NO_FLIP_TIP) || "Real parts can't be mirrored; rotate instead";
      const show = !!(s && s.part);
      const one = sel.querySelector('[data-a=flip]');
      one.hidden = !show || sch;
      one.setAttribute('aria-disabled', physical ? 'false' : 'true');
      one.title = physical ? 'Turn end for end' : tip;
      const fh = sel.querySelector('[data-a=flipH]'), fv = sel.querySelector('[data-a=flipV]');
      fh.hidden = !show || !sch; fv.hidden = !show || !sch;
      fh.setAttribute('aria-disabled', 'false'); fv.setAttribute('aria-disabled', 'false');
      fh.title = 'Mirror the symbol (drawing only)'; fv.title = 'Mirror the symbol (drawing only)';
      // A wire used to leave only the trash button: Properties was part-only, and nothing opened the sheet.
      sel.querySelector('[data-a=props]').hidden = !(s && (s.part || s.wire));
      if (s && s.wire && document.body.classList.contains('m')) setSheet('insp');
      else if (!has && sheet === 'insp') setSheet(null);
    };
    // wiring state -> highlight valid targets, larger hit radius while wiring
    const pn = ed.pinNear.bind(ed);
    ed.pinNear = function (w, ev, maxR) { if (document.body.classList.contains('m') && this.mode && this.mode.k === 'wire') maxR = Math.max(maxR || 14, Math.min(30, 30 / this.view.s)); return pn(w, ev, maxR); };
    setInterval(() => { const on = !!(ed.mode && ed.mode.k === 'wire'); if (on !== document.body.classList.contains('m-wiring')) { document.body.classList.toggle('m-wiring', on); $('#mWireBar').hidden = !on; } }, 100);
    $('#stageWrap').insertAdjacentHTML('beforeend', `<div id="mWireBar" class="m-only" hidden><span>Tap a highlighted pin to connect</span><button id="mWireX">Cancel</button></div>`);
    $('#mWireX').onclick = () => ed.cancelWire();
    touch();
    const fw = ed._finishWire.bind(ed); ed._finishWire = function (b, pin) { const n = this.proj.wires.length; fw(b, pin); if (this.proj.wires.length > n && document.body.classList.contains('m')) { haptic([8, 30, 14]); sound(880); } };
    const ap = ed.addPart.bind(ed); ed.addPart = function (...a) { const r = ap(...a); if (document.body.classList.contains('m')) { haptic(10); sound(660); } return r; };
    const dw = ed._down.bind(ed); ed._down = function (ev) { if (this._pinchLock) return; const was = this.mode && this.mode.k; dw(ev); if (document.body.classList.contains('m') && was !== 'wire' && this.mode && this.mode.k === 'wire') { haptic(6); sound(520); } };
    const mv = ed._move.bind(ed); ed._move = function (ev) { if (this._pinchLock) return; return mv(ev); };
    const up = ed._up.bind(ed); ed._up = function (ev) { if (this._pinchLock) return; return up(ev); };
    const av = ed.applyView.bind(ed); ed.applyView = function () { av(); const w = $('#stageWrap'); if (w) { w.style.setProperty('--px', (-this.view.x * 0.08 % 400).toFixed(1) + 'px'); w.style.setProperty('--py', (-this.view.y * 0.08 % 400).toFixed(1) + 'px'); } };
    // hint text for phones
    ed.setHint = function (t) { if (!this.hintEl) return; if (document.body.classList.contains('viewsch')) { this.hintEl.textContent = window.Pinch.schematicHint(); return; } this.hintEl.textContent = t || (document.body.classList.contains('m') ? 'Tap a part to select it. Tap a pin, then another pin, to wire' : this.defaultHint()); };
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet && document.body.classList.contains('m')) setSheet(null); });
  }

  const RM = window.matchMedia('(prefers-reduced-motion: reduce)');
  function haptic(p) { try { if (navigator.vibrate && clStorage.local.getItem('esp32lab.haptics') !== '0') navigator.vibrate(p); } catch (e) { /* */ } }
  let actx = null;
  function sound(f) { if (clStorage.local.getItem('esp32lab.sound') !== '1') return; try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); const o = actx.createOscillator(), g = actx.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.05, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.12); o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.13); } catch (e) { /* */ } }
  function ignition() {
    // The round control used to say HOLD: a 650 ms press, then a T−3 countdown, before it
    // clicked the real Run button (which is hidden on a phone). A tap did nothing useful.
    const b = $('#mIgnite');
    bindIgnite(b);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    new MutationObserver(syncIgnite).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    syncIgnite();
  }
  function telemetry() {
    const el = $('#mTickT'), wrap = $('#stageWrap'); let burned0 = 0, t = 0;
    const f = (v, u) => { const a = Math.abs(v); return a >= 1 ? a.toFixed(2) + u : a >= 1e-3 ? (a * 1e3).toFixed(1) + 'm' + u : (a * 1e6).toFixed(0) + 'µ' + u; };
    setInterval(() => {
      if (!document.body.classList.contains('m') || !app.proj || !app.sim) return;
      let I = 0, lit = 0, burned = 0; const hi = [];
      for (const q of app.proj.parts) { const s = app.sim.state[q.id]; if (!s) continue; if (s.i) I += Math.abs(s.i); if (s.bright > 0.01) lit++; if (s.burned) burned++; }
      const esp = app.proj.parts.find((q) => q.type === 'esp32');
      if (esp && app.run) { try { for (const pin of window.Parts.T.esp32.pins(esp)) if (/^D\d+$/.test(pin.name) && app.sim.pinVoltage(esp, pin.name) > 2) hi.push(pin.name.slice(1)); } catch (e) { /* */ } }
      const st = ($('#stText') || {}).textContent || '', tm = ($('#stTime') || {}).textContent || '';
      el.innerHTML = [['SYS', st.toUpperCase()], tm && ['T+', tm], ['I', f(I, 'A')], ['LIT', lit], hi.length && ['GPIO↑', hi.slice(0, 6).join(',')], ...(window.Instruments ? Instruments.tickerItems().map(([k, v]) => ['◉ ' + k, v]) : []), ['PARTS', app.proj.parts.length], ['TRACES', app.proj.wires.length], burned && ['BURN', burned]].filter(Boolean).map(([k, v]) => `<span><b>${k}</b>${window.Parts.esc(String(v))}</span>`).join('');
      // energy traces: brighter and faster with more current
      const k = Math.min(1, I / 0.04); wrap.style.setProperty('--flowDur', (1.6 - 1.2 * k).toFixed(2) + 's'); wrap.style.setProperty('--flowGlow', (0.35 + 0.65 * k).toFixed(2));
      if (burned > burned0) { const fl = $('#mFlash'); fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on'); haptic([30, 20, 60]); sound(120); }
      burned0 = burned;
    }, 250);
  }
  function fitActive() {
    if (document.body.classList.contains('view3d') && app.view3d && app.view3d.fit) app.view3d.fit();
    else if (document.body.classList.contains('viewsch') && app.schematic) app.schematic.fit();
    else ed.fit();
  }
  function touch() {
    const st = $('#stage'); const pts = new Map(); let g = null, lp = null, gestureSel = null, swallowClick = false;
    const P = () => window.Pinch;
    const book = P().createPointerBook();
    const on = () => document.body.classList.contains('m');
    const showZoom = (s) => { const z = $('#zoomPct'); if (z && !document.body.classList.contains('viewsch') && !document.body.classList.contains('view3d')) z.textContent = Math.round(s * 100) + '%'; };
    const kind = () => (document.body.classList.contains('view3d') && app.view3d && app.view3d.active) ? '3d'
      : (document.body.classList.contains('viewsch') && app.schematic && app.schematic.active) ? 'sch' : '2d';
    const viewBox = () => kind() === 'sch' && app.schematic ? app.schematic.svg : st;
    const view = () => kind() === 'sch' && app.schematic ? app.schematic.view : ed.view;
    const mid = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; };
    const unlock = () => { if (pts.size) return; ed._pinchLock = false; if (app.schematic) app.schematic._pinchLock = false; };
    const begin = (e) => {
      e.stopPropagation(); e.preventDefault();
      swallowClick = true; clearTimeout(lp && lp.t); lp = null;
      const k = kind();
      if (k === 'sch' && app.schematic && app.schematic.cancelTouch) app.schematic.cancelTouch();
      else if (k !== '3d') {
        ed._pinchLock = true;
        if (P()) P().cancelEditorGesture(ed, gestureSel);
        else { if (ed.mode && ed.mode.k === 'wire') ed.cancelWire(); ed.mode = null; }
      }
      const m = mid(), r = viewBox().getBoundingClientRect(), v = view();
      const w = P() ? P().worldAt(v, m, r) : { x: v.x + (m.x - r.left) / v.s, y: v.y + (m.y - r.top) / v.s };
      g = { dist: Math.max(m.d, 1), s: v.s, wx: w.x, wy: w.y, k: k, last: Math.max(m.d, 1) };
    };
    // Capture on document, not only #stage. The selection toolbar, the properties
    // sheet and the scrim are outside the SVG, and a finger landing there used to
    // be ignored — the other finger then panned, or the browser scaled the page.
    document.addEventListener('pointerdown', (e) => {
      if (!on() || e.pointerType !== 'touch' || !P()) return;
      const el = e.target;
      if (document.body.classList.contains('view3d') && el.closest && el.closest('#stage3d, canvas.stage3d')) return;
      const track = P().isPinchSurface(el);
      const ghosts = P().notePointerDown(book, e.pointerId, { isPrimary: !!e.isPrimary });
      for (const id of ghosts) pts.delete(id);
      // The selection tap never pointerup'd, so its drag or wire is still the editor's
      // current mode. Clear that before this swipe, and keep the selection.
      if (ghosts.length && ed.mode) P().cancelEditorGesture(ed, ed.sel);
      P().expireQuiet(book, pts, Date.now(), e.pointerId, 1000);
      const hit = P().trackPinchPointer({ pts: pts, anchorSel: gestureSel }, { id: e.pointerId, x: e.clientX, y: e.clientY, track: track, sel: ed.sel, now: Date.now() });
      gestureSel = hit.anchorSel;
      if (!track) return;
      if (pts.size === 1 && st.contains(el)) {
        const pg = el.closest && el.closest('.part'); clearTimeout(lp && lp.t);
        if (pg) lp = { x: e.clientX, y: e.clientY, id: pg.dataset.id, t: setTimeout(() => longPress(lp), 480) }; else lp = null;
      }
      if (hit.start) begin(e);
    }, true);
    document.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY, t: Date.now() });
      P().expireQuiet(book, pts, Date.now(), e.pointerId, 1000);
      if (pts.size < 2) g = null;
      if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) {
        clearTimeout(lp.t); lp = null;
        const menu = $('#mPartMenu'); if (menu) menu.remove();
      }
      if (!(g && pts.size >= 2)) return;
      e.stopPropagation(); e.preventDefault();
      const m = mid();
      if (g.k === '3d' && app.view3d && app.view3d.zoomBy) {
        const step = m.d / Math.max(g.last, 1); g.last = m.d;
        if (Math.abs(step - 1) > 0.001) app.view3d.zoomBy(step);
        return;
      }
      const r = viewBox().getBoundingClientRect();
      const next = P().applyView(g, m, m.d, r, g.k === 'sch' ? { min: 0.12, max: 4 } : { min: 0.15, max: 4 });
      if (g.k === 'sch' && app.schematic) { app.schematic.view.s = next.s; app.schematic.view.x = next.x; app.schematic.view.y = next.y; app.schematic.apply(); }
      else { ed.markUserView && ed.markUserView(); ed.view.s = next.s; ed.view.x = next.x; ed.view.y = next.y; ed.applyView(); showZoom(next.s); }
    }, true);
    const up = (e) => {
      P().notePointerUp(book, e.pointerId);
      if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId);
      if (lp) { clearTimeout(lp.t); lp = null; }
      if (pts.size < 2) g = null;
      unlock();
      // The click that follows the last finger is the toolbar button under it.
      // Swallow that one, then arm the buttons again.
      if (!pts.size && swallowClick) setTimeout(() => { swallowClick = false; }, 0);
    };
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    document.addEventListener('lostpointercapture', up, true);
    document.addEventListener('click', (e) => { if (!swallowClick) return; e.preventDefault(); e.stopPropagation(); }, true);
    const remember = (e) => {
      if (!on() || !e.touches || !P()) return;
      const changed = e.type === 'touchstart' ? [...e.changedTouches].map((t) => ({ identifier: t.identifier })) : [];
      P().syncPointers(book, pts, [...e.touches].map((t) => ({ identifier: t.identifier })), changed);
      if (pts.size < 2) g = null;
      unlock();
      if (!e.touches.length && swallowClick) setTimeout(() => { swallowClick = false; }, 0);
    };
    document.addEventListener('touchstart', remember, true);
    document.addEventListener('touchmove', remember, true);
    document.addEventListener('touchend', remember, true);
    document.addEventListener('touchcancel', remember, true);
    st.addEventListener('contextmenu', (e) => { if (on() && e.target.closest('.part')) e.preventDefault(); });
    // iOS Safari pinch-zooms the page unless the gesture is cancelled. The canvas zoom is our own.
    ['gesturestart', 'gesturechange', 'gestureend'].forEach((n) => document.addEventListener(n, (e) => e.preventDefault(), { passive: false }));
    document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length >= 2) e.preventDefault(); }, { passive: false });
  }
  function longPress(l) {
    if (!l || ed.mode && ed.mode.k === 'wire') return; const p = ed.part(l.id); if (!p) return;
    // An unmoved drag stays armed. Holding still, then moving, must drag the part.
    if (ed.mode && ed.mode.k === 'drag' && ed.mode.moved) return;
    ed.select({ part: p.id }); if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) { /* */ }
    $('#mPartMenu') && $('#mPartMenu').remove();
    const P = window.Parts, label = (P.T[p.type] && P.T[p.type].label) || p.type;
    const m = document.createElement('div'); m.id = 'mPartMenu'; m.className = 'm-only';
    const flipOk = P.canPhysicalFlip(p);
    const tip = P.NO_FLIP_TIP;
    m.innerHTML = `<div class="m-pm-t">${P.esc(label)} <small>${P.esc(p.id)}</small></div><button data-a="rot">${ic('i-rotate')}<span>Rotate 90°</span></button><button data-a="flip" aria-disabled="${flipOk ? 'false' : 'true'}" title="${P.esc(flipOk ? 'Turn end for end' : tip)}"><span>↔ Flip</span></button><button data-a="props">${ic('m-sliders')}<span>Properties</span></button><button data-a="del" class="danger">${ic('i-trash')}<span>Delete</span></button>`;
    document.body.appendChild(m);
    const close = () => { m.remove(); document.removeEventListener('pointerdown', away, true); };
    const away = (e) => { if (!m.contains(e.target)) close(); }; setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
    m.onclick = (e) => { const b = e.target.closest('[data-a]'); if (!b || b.getAttribute('aria-disabled') === 'true') return; close(); if (b.dataset.a === 'rot') ed.rotateSel(); else if (b.dataset.a === 'flip') ed.flipSel('x'); else if (b.dataset.a === 'del') ed.deleteSel(); else setSheet('insp'); };
  }

  // sheets must live at <body> level on phones (so they stack above the canvas and scrim); put them back for desktop
  const homes = new Map();
  function relocate(m) {
    for (const id of ['palette', 'dock', 'side']) { const el = document.getElementById(id); if (!el) continue;
      if (m) { if (!homes.has(id)) homes.set(id, { parent: el.parentNode, next: el.nextSibling }); if (el.parentNode !== document.body) document.body.appendChild(el); }
      else if (homes.has(id)) { const h = homes.get(id); h.parent.insertBefore(el, h.next && h.next.parentNode === h.parent ? h.next : null); } }
  }
  // Phone layout schedules a fit on load. Remote examples fetch their sketch
  // before setProject, so the editor exists with no circuit yet.
  function fitIfReady(ed, forceFit) {
    if (!ed || !ed.proj) return false;
    if (forceFit) ed.fit(); else ed.applyView();
    return true;
  }
  // Same dispatch as the zoom % tap (ui.js fitActive). No project: do nothing,
  // matching fitIfReady, including while a 3D or schematic view is open.
  function fitFromPill() {
    const a = window.app, ed = a && a.editor;
    if (!ed || !ed.proj) return;
    if (a.view3d && a.view3d.active && typeof a.view3d.fit === 'function') { a.view3d.fit(); return; }
    if (a.schematic && a.schematic.active) { a.schematic.fit(); return; }
    ed.fit();
  }
  function fitPillOn() {
    if (PHONE_FIT_BUTTON === false) return false;
    const root = document.documentElement;
    if (root && root.getAttribute && root.getAttribute('data-fit-pill') === 'off') return false;
    return true;
  }
  function applyFitPillFlag() {
    const on = fitPillOn();
    const root = document.documentElement;
    if (!on && PHONE_FIT_BUTTON === false && root && root.setAttribute && (!root.getAttribute || root.getAttribute('data-fit-pill') !== 'off')) root.setAttribute('data-fit-pill', 'off');
    const b = document.getElementById && document.getElementById('bFitPill');
    if (!b) return on;
    b.hidden = !on;
    if (!on) {
      b.setAttribute('aria-hidden', 'true');
      b.tabIndex = -1;
    } else {
      if (typeof b.removeAttribute === 'function') b.removeAttribute('aria-hidden');
      else b.setAttribute('aria-hidden', 'false');
      if (!(b.tabIndex >= 0)) b.tabIndex = 0;
    }
    return on;
  }
  function bindFitPill() {
    applyFitPillFlag();
    const b = document.getElementById && document.getElementById('bFitPill');
    if (!b || b._fitBound) return;
    b._fitBound = true;
    const go = (e) => {
      if (!fitPillOn()) return;
      if (e && e.preventDefault) e.preventDefault();
      fitFromPill();
    };
    b.addEventListener('click', go);
    b.addEventListener('keydown', (e) => {
      if (!e || e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
      go(e);
    });
  }
  function ignitePress(e) {
    if (e && e.preventDefault) e.preventDefault();
    const b = $('#mIgnite');
    if (!b || b.classList.contains('compiling') || b.getAttribute('aria-disabled') === 'true') return;
    if (b.classList.contains('live')) { haptic(20); const stop = $('#bStop'); if (stop && stop.click) stop.click(); return; }
    haptic(12); sound(440); const run = $('#bRun'); if (run && run.click) run.click();
  }
  function bindIgnite(b) {
    if (!b || b._igBound) return;
    b._igBound = true;
    b.addEventListener('click', ignitePress);
    b.addEventListener('keydown', (e) => {
      if (!e || e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
      ignitePress(e);
    });
  }
  // Grey, disabled, spinner, labelled Compiling… while a compile is in flight.
  // STOP once the run is actually up (body.running, or a live session that is
  // not busy). A compile error clears app.run and the busy flag, so this
  // returns to Run.
  function syncIgnite() {
    const b = document.querySelector && document.querySelector('#mIgnite');
    if (!b) return;
    const body = document.body;
    const live = !!(body && body.classList.contains('running'));
    const busy = !!(body && body.classList.contains('busy'));
    const runBtn = document.querySelector('#bRun');
    const spinning = !!(runBtn && runBtn.classList && runBtn.classList.contains('spinning'));
    const hasRun = !!(window.app && window.app.run);
    const phase = (window.app && window.app.compilePhase) || 'idle';
    const compiling = phase === 'queued' || phase === 'building' || (phase !== 'running' && !live && (spinning || (hasRun && busy)));
    const on = !compiling && (phase === 'running' || live || hasRun);
    b.classList.toggle('compiling', compiling);
    b.classList.toggle('live', on);
    // Stay in the tab order so the compiling name can be read. Activation is ignored.
    b.disabled = false;
    if (!(b.tabIndex >= 0)) b.tabIndex = 0;
    b.setAttribute('aria-busy', compiling ? 'true' : 'false');
    b.setAttribute('aria-disabled', compiling ? 'true' : 'false');
    const label = compiling ? (phase === 'queued' ? 'Queued' : 'Building…') : on ? 'Stop' : 'Run';
    b.setAttribute('aria-label', label);
    b.setAttribute('title', label);
    b.title = label;
    const use = b.querySelector && b.querySelector('use');
    if (use && use.setAttribute) use.setAttribute('href', on ? '#i-stop' : '#i-play');
    const t = b.querySelector && b.querySelector('.m-ig-t');
    if (t) t.textContent = compiling ? '' : on ? 'STOP' : 'RUN';
  }
  // Widen Editor.fit so the picture, not only the pin box, sits 16px inside the
  // clear area. Phone chrome still comes from Pinch.frameOf. Remove this to
  // restore the editor's own fit.
  function installFitMargin() {
    const Ed = window.Editor;
    if (!Ed || !Ed.prototype || Ed.prototype._fitMargin) return;
    const bounds0 = Ed.prototype.bounds;
    const pad = 16;
    const boxOk = (b) => !!(b && [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w > 0 && b.h > 0 && b.w <= 1e6 && b.h <= 1e6);
    Ed.prototype.bounds = function () {
      let base = null;
      try { base = bounds0.call(this); } catch (e) { base = null; }
      if (!this.proj || !Array.isArray(this.proj.parts)) return boxOk(base) ? base : null;
      const seed = boxOk(base) ? base : null;
      let x0 = seed ? seed.x : 1e9, y0 = seed ? seed.y : 1e9, x1 = seed ? seed.x + seed.w : -1e9, y1 = seed ? seed.y + seed.h : -1e9;
      const add = (x, y) => { if (!Number.isFinite(x) || !Number.isFinite(y)) return; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
      const P = window.Parts;
      if (P && P.gfxBox) for (const p of this.proj.parts) {
        if (!p || !Number.isFinite(+p.x) || !Number.isFinite(+p.y)) continue;
        let box = null;
        try { box = P.gfxBox(p); } catch (e) { box = null; }
        if (!boxOk(box)) continue;
        add(box.x, box.y); add(box.x + box.w, box.y + box.h);
      }
      const wires = Array.isArray(this.proj.wires) ? this.proj.wires : [];
      for (const w of wires) for (const q of [w && w.a, w && w.b, ...((w && w.pts) || [])]) if (q && Number.isFinite(+q.x) && Number.isFinite(+q.y)) { add(q.x - 2, q.y - 2); add(q.x + 2, q.y + 2); }
      const out = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      return boxOk(out) ? out : (seed || null);
    };
    Ed.prototype.fit = function () {
      if (!this.proj) return;
      let bb = null;
      try { bb = this.bounds(); } catch (e) { return; }
      if (!boxOk(bb)) return;
      const r = this.svg && this.svg.getBoundingClientRect ? this.svg.getBoundingClientRect() : null;
      const vw = r ? +r.width : NaN, vh = r ? +r.height : NaN;
      if (!Number.isFinite(vw) || !Number.isFinite(vh) || vw < 2 || vh < 2) return;
      const frame = window.Pinch.frameOf(this.svg);
      const limits = { min: 0.15, max: 3 };
      const clear = window.Pinch.resolveClear(frame, bb, pad, limits);
      const fit = window.Pinch.fitView(bb, frame.stage, clear, pad, limits);
      if (!fit || ![fit.x, fit.y, fit.s].every(Number.isFinite)) return;
      const s = Math.min(limits.max, Math.max(limits.min, fit.s));
      if (!(s > 0) || !Number.isFinite(s)) return;
      this.view = { s: s, x: fit.x, y: fit.y };
      this._autoFit = true; this._fitSize = Math.round(vw) + 'x' + Math.round(vh); this.applyView();
      const z = document.getElementById('zoomPct');
      const pct = Math.round(s * 100);
      if (z && Number.isFinite(pct) && !document.body.classList.contains('viewsch') && !document.body.classList.contains('view3d')) z.textContent = pct + '%';
    };
    Ed.prototype._fitMargin = true;
  }
  installFitMargin();
  function apply() {
    if (document.documentElement.getAttribute('data-ui') === '3') {
      document.body.classList.remove('m');
      if (built) { syncPhoneChrome(false); setSheet(null); }
      setTimeout(() => {
        const ed = window.app && window.app.editor;
        if (ed) fitIfReady(ed, true);
      }, 60);
      return;
    }
    const m = MQ.matches, entered = m && !document.body.classList.contains('m');
    document.body.classList.toggle('m', m);
    if (m && !built && window.app && window.app.editor) build();
    if (built) { syncPhoneChrome(m); relocate(m); window.Mobile_track && window.Mobile_track(m); }
    if (!m) setSheet(null);
    // Entering the phone layout (or opening on one) refits. A desktop fit near 177%
    // otherwise stays put and clips the breadboard once the canvas is ~500px wide.
    setTimeout(() => {
      const ed = window.app && window.app.editor; if (!ed) return;
      fitIfReady(ed, entered || ed._autoFit || !ed._fitSize);
    }, 60);
    if (window.app && window.app.editor) window.app.editor.setHint();
    if (window.app && window.app.syncExampleTip) window.app.syncExampleTip();
  }
  window.addEventListener('DOMContentLoaded', () => { bindFitPill(); apply(); if (MQ.addEventListener) MQ.addEventListener('change', apply); else MQ.addListener(apply); if (document.body.classList.contains('m')) setTimeout(() => fitIfReady(window.app && window.app.editor, true), 200); });
  bindFitPill();
  window.Mobile = { setSheet, openDock, fitIfReady, fitFromPill, bindFitPill, applyFitPillFlag, ignitePress, bindIgnite, syncIgnite, sheetHead, syncPhoneChrome, installProbeHooks };
})();
