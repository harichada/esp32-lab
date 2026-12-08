/* The home page's "all examples" dialog: every example for a board, grouped by level.
 * It only lists and reports the choice; opening the circuit is the caller's job. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const doc = root.document;
  /** @type {HTMLElement | null} */ let dlg = null;
  /** @type {HTMLElement | null} */ let opener = null;
  /** @type {((key: string) => void) | null} */ let onPick = null;
  let board = 'esp32';

  /** @param {any} s */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
  /** @param {string} key */
  const locked = (key) => !!(root.GuestParts && root.GuestParts.exampleLocked && root.GuestParts.exampleLocked(key));

  /** Groups of examples for one board, as plain data. @param {string} id */
  function groups(id) {
    const B = root.Boards;
    if (!B || !B.grouped) return [];
    try { return B.grouped(id) || []; } catch (e) { return []; }
  }
  function bodyHtml() {
    const B = root.Boards;
    const both = !!(B && B.picoEnabled && B.picoEnabled());
    const tabs = both ? '<div class="home-seg" role="group" aria-label="Board">' + ['esp32', 'pico'].map((id) =>
      '<button type="button" data-gboard="' + id + '" aria-pressed="' + (id === board) + '">' + esc(B.INFO[id].title) + '</button>').join('') + '</div>' : '';
    const list = groups(board).map((g) => '<h3>' + esc(g.level) + '</h3><ul class="home-gallery-grid">' + g.items.map((/** @type {any} */ it) =>
      '<li><button type="button" data-gex="' + esc(it.key) + '"><strong>' + esc(it.name) + '</strong>' +
      (locked(it.key) ? '<span class="home-card-meta">Sign in to open</span>' : '') + '</button></li>').join('') + '</ul>').join('');
    return tabs + (list || '<p>No examples are available for this board right now.</p>');
  }
  function paint() {
    if (!dlg) return;
    const body = dlg.querySelector('.home-dialog-body');
    if (body) body.innerHTML = bodyHtml();
  }
  function close() {
    if (!dlg || dlg.hidden) return;
    dlg.hidden = true;
    if (opener && opener.isConnected) opener.focus();
    opener = null;
  }
  /** @param {Event} e */
  function onClick(e) {
    const t = /** @type {HTMLElement} */ (e.target);
    if (t === dlg || (t.closest && t.closest('[data-gclose]'))) { close(); return; }
    const tab = t.closest ? t.closest('[data-gboard]') : null;
    if (tab) { board = tab.getAttribute('data-gboard') === 'pico' ? 'pico' : 'esp32'; paint(); const on = /** @type {HTMLElement | null} */ (dlg && dlg.querySelector('[data-gboard="' + board + '"]')); if (on) on.focus(); return; }
    const ex = t.closest ? t.closest('[data-gex]') : null;
    if (ex && onPick) { const key = String(ex.getAttribute('data-gex')); const pick = onPick; close(); pick(key); }
  }
  /** Keep Tab inside the dialog and let Escape close it. @param {KeyboardEvent} e */
  function onKey(e) {
    if (!dlg || dlg.hidden) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    const items = /** @type {HTMLElement[]} */ (Array.from(dlg.querySelectorAll('button')));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  /** @param {HTMLElement} host */
  function mount(host) {
    if (dlg) return;
    dlg = doc.createElement('div');
    dlg.id = 'homeGallery';
    dlg.className = 'home-dialog';
    dlg.hidden = true;
    dlg.innerHTML = '<div class="home-dialog-box" role="dialog" aria-modal="true" aria-labelledby="homeGalleryTitle">' +
      '<div class="home-dialog-head"><h2 id="homeGalleryTitle">All examples</h2><button type="button" data-gclose aria-label="Close examples">Close</button></div>' +
      '<div class="home-dialog-body"></div></div>';
    host.appendChild(dlg);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('keydown', onKey);
  }
  const api = {
    /** @param {string} forBoard @param {(key: string) => void} pick */
    open(forBoard, pick) {
      const host = doc.getElementById('home');
      if (!host) return;
      mount(host);
      if (!dlg) return;
      board = forBoard === 'pico' ? 'pico' : 'esp32';
      onPick = pick;
      opener = /** @type {HTMLElement | null} */ (doc.activeElement);
      paint();
      dlg.hidden = false;
      const first = /** @type {HTMLElement | null} */ (dlg.querySelector('[data-gclose]'));
      if (first) first.focus();
    },
    close: close,
    isOpen: () => !!dlg && !dlg.hidden,
  };
  root.HomeGallery = api;
})(typeof window !== 'undefined' ? window : globalThis);
