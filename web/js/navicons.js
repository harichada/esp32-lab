/* Small line drawings for menu items: the Glass HUD's mode tabs and the home page's menu.
 * One list, so the same item wears the same drawing everywhere. Each is the inside of a 24x24 SVG
 * drawn with strokes in the text colour; the icon is decoration, the label beside it is the name. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  /** @type {Readonly<Record<string, string>>} */
  const PATHS = Object.freeze({
    // a house
    home: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 10v9.5h11V10"/><path d="M10 19.5v-5h4v5"/>',
    // a chip with pins
    boards: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 4v3M14 4v3M10 17v3M14 17v3M4 10h3M4 14h3M17 10h3M17 14h3"/>',
    // a breadboard with a jumper wire
    workbench: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h.01M17 14h.01"/><path d="M11 14c0-3 4-3 4 0"/>',
    // an open book
    learn: '<path d="M12 7c-2-1.6-4.6-2-8-2v13c3.4 0 6 .4 8 2 2-1.6 4.6-2 8-2V5c-3.4 0-6 .4-8 2z"/><path d="M12 7v13"/>',
    // a ticked answer
    quiz: '<circle cx="12" cy="12" r="8.5"/><path d="M8.3 12.3l2.6 2.6 4.9-5.3"/>',
    // two boards side by side
    compare: '<rect x="3.5" y="5" width="6.5" height="14" rx="1.5"/><rect x="14" y="5" width="6.5" height="14" rx="1.5"/><path d="M11.3 10h1.4M11.3 14h1.4"/>',
    // a grid of example cards
    examples: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    // a folder
    projects: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    // three dots
    more: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.6"/>',
  });

  /** The drawing for a menu item, or '' when there is none. @param {string} name @param {string} [cls] */
  function svg(name, cls) {
    const inner = Object.prototype.hasOwnProperty.call(PATHS, name) ? PATHS[name] : '';
    if (!inner) return '';
    return '<svg class="' + (cls || 'nav-ic') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" ' +
      'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
  }

  const api = { NAMES: Object.keys(PATHS), svg: svg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NavIcons = api;
})(typeof window !== 'undefined' ? window : globalThis);
