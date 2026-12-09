/* Guest starter parts. The server injects <meta name="guestparts"> only when
 * the limit is on (sign-in on, and GUEST_PARTS_LIMIT not turned off). With
 * the tag absent this file, if it were loaded, would leave the lab open.
 * The page does not load this file when the limit is off. */
(function (root) {
  const SENTENCE = 'Sign in free to use this part';
  // pico covers Pico and Pico W (variant picow). key is the push button in the
  // Pico button example. The pot, LED, resistor, breadboard, and ground were
  // already in this list.
  const DEFAULTS = ['esp32', 'breadboard', 'led', 'resistor', 'pushbutton', 'potentiometer', 'buzzer', 'ground', 'vcc33', 'vcc5', 'label', 'pico', 'key'];
  let signedIn = false;
  const exampleCache = new Map();

  function docOf(doc) {
    return doc || (typeof document !== 'undefined' ? document : null);
  }
  function metaContent(doc) {
    const d = docOf(doc);
    if (!d || typeof d.querySelector !== 'function') return '';
    const meta = d.querySelector('meta[name="guestparts"]');
    if (!meta || typeof meta.getAttribute !== 'function') return '';
    return String(meta.getAttribute('content') || '').trim();
  }
  function enabled(doc) {
    const raw = metaContent(doc).toLowerCase();
    if (!raw || raw === '0' || raw === 'false' || raw === 'no' || raw === 'off') return false;
    return true;
  }
  function allowList(doc) {
    const raw = metaContent(doc);
    const names = raw.split(',').map((s) => s.trim()).filter(Boolean);
    return names.length ? names : DEFAULTS.slice();
  }
  function allowed(type, doc) {
    return allowList(doc).indexOf(type) >= 0;
  }
  function noteSession(session) {
    signedIn = !!(session && session.signed_in);
    if (root.app && typeof root.app.refreshGuestParts === 'function') root.app.refreshGuestParts();
  }
  function guest(doc) {
    return enabled(doc) && !signedIn;
  }
  function blocks(type, doc) {
    return guest(doc) && !allowed(type, doc);
  }
  function partTypes(proj) {
    const out = [];
    const seen = new Set();
    const parts = proj && proj.parts;
    if (!Array.isArray(parts)) return out;
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i] && parts[i].type;
      if (!name || seen.has(name)) continue;
      seen.add(name);
      out.push(String(name));
    }
    return out;
  }
  function projectBlocked(proj, doc) {
    if (!guest(doc)) return false;
    const types = partTypes(proj);
    for (let i = 0; i < types.length; i++) if (!allowed(types[i], doc)) return true;
    return false;
  }
  function exampleParts(key) {
    if (exampleCache.has(key)) return exampleCache.get(key);
    let types = null;
    try {
      const factory = root.Examples && root.Examples.EX && root.Examples.EX[key];
      const made = typeof factory === 'function' ? factory() : null;
      types = partTypes(made);
    } catch (e) {
      types = null;
    }
    exampleCache.set(key, types);
    return types;
  }
  function exampleLocked(key, doc) {
    if (!guest(doc)) return false;
    const types = exampleParts(key);
    if (!types) return true;
    for (let i = 0; i < types.length; i++) if (!allowed(types[i], doc)) return true;
    return false;
  }
  function labelOf(type) {
    const d = root.Parts && root.Parts.T && root.Parts.T[type];
    return (d && d.label) || type || '';
  }
  function firstLockedLabel(types) {
    const list = types || [];
    for (let i = 0; i < list.length; i++) if (!allowed(list[i])) return labelOf(list[i]);
    return '';
  }
  function prompt(label) {
    const auth = root.clAuth;
    const opts = { part: label || '' };
    if (auth && typeof auth.openWindow === 'function' && auth.openWindow(opts)) return;
    if (auth && typeof auth.openMenu === 'function' && auth.openMenu(opts)) return;
    const header = typeof document !== 'undefined' && document.getElementById && document.getElementById('bSignIn');
    if (header && typeof header.click === 'function') { header.click(); return; }
  }
  function promptType(type) { prompt(labelOf(type)); }
  function promptExample(key) { prompt(firstLockedLabel(exampleParts(key))); }
  function promptProject(proj) { prompt(firstLockedLabel(partTypes(proj))); }
  function lockSvg() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'lock');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const body = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    body.setAttribute('x', '3'); body.setAttribute('y', '7');
    body.setAttribute('width', '10'); body.setAttribute('height', '7');
    body.setAttribute('rx', '1');
    const shackle = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    shackle.setAttribute('d', 'M5 7V5a3 3 0 0 1 6 0v2');
    shackle.setAttribute('fill', 'none');
    shackle.setAttribute('stroke', 'currentColor');
    shackle.setAttribute('stroke-width', '1.6');
    svg.append(body, shackle);
    return svg;
  }
  function markPart(el) {
    if (!el || el.getAttribute('data-guest-locked') === '1') return;
    el.setAttribute('data-guest-locked', '1');
    el.classList.add('pitem-locked');
    el.draggable = false;
    // A Parts library row is already a button; remember that so unlocking leaves it one.
    if (el.getAttribute('role') === 'button') el.setAttribute('data-guest-button', '1');
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-disabled', 'true');
    if (el.getAttribute('data-guest-title') == null) el.setAttribute('data-guest-title', el.getAttribute('title') || '');
    // The thumbnail is decorative. Hiding it keeps the accessible name equal
    // to the part name plus the sign-in sentence (axe: label-content-name-mismatch).
    // The thumbnail's own text stays in the accessible name. A separate
    // aria-label that left that text out failed label-content-name-mismatch.
    el.setAttribute('title', SENTENCE);
    const note = document.createElement('span');
    note.className = 'pitem-lock';
    note.appendChild(lockSvg());
    const text = document.createElement('span');
    text.textContent = SENTENCE;
    note.appendChild(text);
    el.appendChild(note);
  }
  function unmarkPart(el) {
    if (!el || el.getAttribute('data-guest-locked') !== '1') return;
    el.removeAttribute('data-guest-locked');
    el.classList.remove('pitem-locked');
    el.draggable = true;
    if (el.getAttribute('data-guest-button') === '1') el.removeAttribute('data-guest-button');
    else { el.removeAttribute('role'); el.removeAttribute('tabindex'); }
    el.removeAttribute('aria-disabled');
    const kept = el.getAttribute('data-guest-title');
    if (kept != null) {
      el.setAttribute('title', kept);
      el.removeAttribute('data-guest-title');
    }
    const note = el.querySelector && el.querySelector('.pitem-lock');
    if (note && note.remove) note.remove();
  }
  function syncPalette(scope) {
    // Lock state only. Rebuilding the list after the phone strip has moved
    // the first set out of #palList leaves that set in place and adds another,
    // and the new click listener is bound onto both.
    const rootEl = scope || (typeof document !== 'undefined' ? document : null);
    if (!rootEl || !rootEl.querySelectorAll) return;
    const locking = guest();
    rootEl.querySelectorAll('.pitem').forEach((el) => {
      if (locking && blocks(el.dataset && el.dataset.type)) markPart(el);
      else unmarkPart(el);
    });
  }
  function markPalette(scope) {
    syncPalette(scope);
  }
  const api = {
    SENTENCE: SENTENCE,
    DEFAULTS: DEFAULTS,
    enabled: enabled,
    allowList: allowList,
    allowed: allowed,
    noteSession: noteSession,
    signedIn: function () { return signedIn; },
    guest: guest,
    blocks: blocks,
    partTypes: partTypes,
    projectBlocked: projectBlocked,
    exampleLocked: exampleLocked,
    prompt: prompt,
    promptType: promptType,
    promptExample: promptExample,
    promptProject: promptProject,
    markPalette: markPalette,
    syncPalette: syncPalette,
    markPart: markPart,
    unmarkPart: unmarkPart,
  };
  root.GuestParts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
