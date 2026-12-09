/* Support button and social links. Shown only when the "sponsor" switch is on (SPONSOR_UI on the server, or
 * an admin's choice), or when the address says ?sponsor=1; ?sponsor=0 hides them. The address applies to
 * that page load only and nothing is stored.
 *
 * To add a link (Instagram, Discord, GitHub, ...), add one entry to LINKS: { id, label, href } and,
 * if you want its own drawing, icon: the inside of a 24x24 SVG drawn with strokes. Nothing else changes.
 * Only https: and mailto: addresses are linked. No scripts, images or requests to other sites. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const NEW_TAB = ' (opens in a new tab)';
  const FILL = ' fill="currentColor" stroke="none"';

  /** @typedef {{ id: string, label: string, href: string, icon?: string, name?: string }} SponsorLink */

  const HEART = '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>';
  const CHAIN = '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>';

  /** @type {Readonly<SponsorLink>} */
  const SUPPORT = Object.freeze({
    id: 'support', label: 'Support', name: 'Support Open Source Box',
    href: 'https://buymeacoffee.com/opensourcebox', icon: HEART,
  });

  /** The one list every footer is drawn from. @type {ReadonlyArray<Readonly<SponsorLink>>} */
  const LINKS = Object.freeze([
    { id: 'youtube', label: 'YouTube', href: 'https://www.youtube.com/@opensourceboxhq',
      icon: '<rect x="3" y="6" width="18" height="12" rx="4"/><path d="M10.5 9.5v5l4.5-2.5z"' + FILL + '/>' },
    { id: 'x', label: 'X', href: 'https://x.com/opensourceboxla',
      icon: '<path d="M5 5l14 14M19 5L5 19"/>' },
    { id: 'reddit', label: 'Reddit', href: 'https://www.reddit.com/user/opensourcebox',
      icon: '<ellipse cx="12" cy="14.5" rx="7.5" ry="5"/><path d="M12 9.5l1-4.5 4 1"/><circle cx="18.2" cy="6.2" r="1.2"/>' +
        '<circle cx="9.3" cy="14" r="1"' + FILL + '/><circle cx="14.7" cy="14" r="1"' + FILL + '/>' },
    { id: 'hackster', label: 'Hackster', href: 'https://www.hackster.io/opensourcebox',
      icon: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 8v8M15 8v8M9 12h6"/>' },
    { id: 'contact', label: 'Contact', name: 'Email hello@opensourcebox.com', href: 'mailto:hello@opensourcebox.com',
      icon: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M4 8l8 6 8-6"/>' },
  ].map(Object.freeze));

  const ON = { '1': 1, 'true': 1, 'yes': 1, 'on': 1 };
  const OFF = { '0': 1, 'false': 1, 'no': 1, 'off': 1 };
  /** @param {unknown} v */
  const word = (v) => String(v == null ? '' : v).trim().toLowerCase();
  const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  /** @param {unknown} s */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ENTITY[/** @type {keyof typeof ENTITY} */ (c)]);
  /** @param {unknown} href */
  const safeHref = (href) => /^(https:\/\/|mailto:)[^\s]+$/i.test(String(href || ''));

  /** Is the Support button and social row shown? The address wins, then the switch from the server.
   * @param {any} [doc] @param {string} [search] the address's query; defaults to this page's */
  function enabled(doc, search) {
    let q = search;
    if (q == null) {
      try { q = (root.location && root.location.search) || ''; } catch (err) { q = ''; }
    }
    let param = '';
    try { param = word(new URLSearchParams(String(q || '')).get('sponsor')); } catch (err) { param = ''; }
    if (ON[param]) return true;
    if (OFF[param]) return false;
    const d = doc || root.document;
    const meta = d && d.querySelector ? d.querySelector('meta[name="features"]') : null;
    const content = meta ? String(meta.getAttribute('content') || '') : '';
    return content.split(',').some((pair) => pair.trim() === 'sponsor=1');
  }

  /** @param {string} inner */
  const svg = (inner) => '<svg class="sp-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';

  /** One link. Returns '' for an address that is not https: or mailto:.
   * @param {SponsorLink} link @param {string} [extra] extra attributes, already safe */
  function linkHtml(link, extra) {
    if (!link || !safeHref(link.href)) return '';
    const web = /^https:/i.test(link.href);
    const name = (link.name || link.label) + (web ? NEW_TAB : '');
    return '<a class="sp-link sp-' + esc(link.id) + '" data-sponsor="' + esc(link.id) + '" href="' + esc(link.href) + '"' +
      (web ? ' target="_blank" rel="noopener"' : '') + ' aria-label="' + esc(name) + '" title="' + esc(link.name || link.label) + '"' +
      (extra || '') + '>' + svg(link.icon || CHAIN) + '<span class="sp-t">' + esc(link.label) + '</span></a>';
  }

  /** The Support link followed by every social link. @param {string} kind where it sits: foot, phone or home */
  function rowHtml(kind) {
    return '<span class="sp-row sp-' + esc(kind) + '" data-sponsor-row="' + esc(kind) + '">' +
      linkHtml(SUPPORT) + LINKS.map((l) => linkHtml(l)).join('') + '</span>';
  }

  /** The heart button for the Glass HUD's top bar. */
  function buttonHtml() {
    const name = SUPPORT.name + NEW_TAB;
    return '<a id="hudSupport" class="hud-btn hud-icon sp-btn" data-sponsor="support-button" href="' + esc(SUPPORT.href) +
      '" target="_blank" rel="noopener" aria-label="' + esc(name) + '" title="' + esc(name) + '">' + svg(HEART) + '</a>';
  }

  /** Add the row to the page footer. Does nothing, and touches nothing, while the switch is off.
   * @param {any} [doc] @param {string} [search] @returns {boolean} whether the links are shown */
  function mount(doc, search) {
    const d = doc || root.document;
    if (!d || !enabled(d, search)) return false;
    const foot = d.getElementById ? d.getElementById('legalFoot') : null;
    const links = foot && foot.querySelector ? foot.querySelector('.lf-links') : null;
    if (links && !links.querySelector('[data-sponsor-row]')) links.insertAdjacentHTML('afterbegin', rowHtml('foot'));
    return true;
  }

  const api = {
    SUPPORT: SUPPORT, LINKS: LINKS, enabled: enabled, linkHtml: linkHtml, rowHtml: rowHtml, buttonHtml: buttonHtml, mount: mount,
    /** The row for a part of the page that is built by script, or '' while the switch is off. @param {string} kind */
    row: (kind) => (enabled() ? rowHtml(kind) : ''),
    /** The top-bar button, or '' while the switch is off. */
    button: () => (enabled() ? buttonHtml() : ''),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Sponsor = api;
  const page = root.document;
  if (page && page.addEventListener) {
    if (page.readyState === 'loading') page.addEventListener('DOMContentLoaded', () => mount(page));
    else mount(page);
  }
})(typeof window !== 'undefined' ? window : globalThis);
