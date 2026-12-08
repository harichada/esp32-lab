/* Admin page: lists the feature switches and saves a change the moment a switch is flipped.
 * Everything shown comes from /api/admin/features; nothing is trusted from the page itself. */
(function () {
  'use strict';
  const API = 'api/admin/features';
  const $ = (id) => document.getElementById(id);
  let csrf = '';

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text != null) node.textContent = text;
    return node;
  }
  function say(text, kind) {
    const s = $('status');
    s.textContent = text;
    if (kind) s.dataset.kind = kind; else delete s.dataset.kind;
  }
  const word = (v) => (v ? 'on' : 'off');

  function row(f) {
    const wrap = el('div', { class: 'row' });
    const left = el('div');
    left.appendChild(el('label', { for: 'f-' + f.key }, f.label));
    left.appendChild(el('p', { class: 'desc', id: 'd-' + f.key }, f.desc));
    const state = el('p', { class: 'state' });
    if (f.note) state.appendChild(el('b', null, f.note + ' '));
    state.appendChild(document.createTextNode(f.overridden ? 'Changed by an admin. Default is ' + word(f.default) + '.' : 'At its default (' + word(f.default) + ').'));
    left.appendChild(state);
    const ctl = el('div', { class: 'ctl' });
    const sw = el('input', { type: 'checkbox', role: 'switch', class: 'sw', id: 'f-' + f.key, 'aria-describedby': 'd-' + f.key });
    sw.checked = !!f.value;
    sw.addEventListener('change', () => save(f.key, sw.checked, f.label));
    const reset = el('button', { type: 'button', 'aria-label': 'Reset ' + f.label + ' to its default' }, 'Reset');
    reset.disabled = !f.overridden;
    reset.addEventListener('click', () => save(f.key, null, f.label));
    ctl.appendChild(sw); ctl.appendChild(reset);
    wrap.appendChild(left); wrap.appendChild(ctl);
    return wrap;
  }

  function paint(data) {
    csrf = data.csrf || '';
    const who = $('who');
    who.textContent = 'Signed in as ' + (data.admin || 'an admin') + '.';
    if (data.staging) who.appendChild(el('span', { class: 'staging' }, 'Staging copy'));
    const host = $('groups');
    host.replaceChildren();
    const groups = new Map();
    for (const f of data.features || []) {
      if (!groups.has(f.group)) groups.set(f.group, []);
      groups.get(f.group).push(f);
    }
    for (const [name, list] of groups) {
      const set = el('fieldset');
      set.appendChild(el('legend', null, name));
      for (const f of list) set.appendChild(row(f));
      host.appendChild(set);
    }
    host.setAttribute('aria-busy', 'false');
    const log = $('log');
    log.replaceChildren();
    if (!(data.log || []).length) { log.appendChild(el('p', { class: 'muted' }, 'No changes yet.')); return; }
    const labels = new Map((data.features || []).map((f) => [f.key, f.label]));
    const table = el('table'), head = el('thead'), hr = el('tr'), body = el('tbody');
    for (const h of ['When', 'Who', 'Feature', 'Set to']) hr.appendChild(el('th', { scope: 'col' }, h));
    head.appendChild(hr); table.appendChild(head);
    for (const r of data.log) {
      const tr = el('tr');
      tr.appendChild(el('td', null, new Date(r.at * 1000).toLocaleString()));
      tr.appendChild(el('td', null, r.by));
      tr.appendChild(el('td', null, labels.get(r.key) || r.key));
      tr.appendChild(el('td', null, r.value === null ? 'default' : word(r.value)));
      body.appendChild(tr);
    }
    table.appendChild(body); log.appendChild(table);
  }

  async function call(options) {
    let res;
    try { res = await fetch(API, Object.assign({ credentials: 'same-origin', cache: 'no-store' }, options || {})); }
    catch (err) { throw new Error('The server could not be reached. Check your connection and try again.'); }
    let body = null;
    try { body = await res.json(); } catch (err) { body = null; }
    if (res.status === 404) throw new Error('You are signed out, or this account is not an admin. Sign in on the lab, then reload this page.');
    if (!body || !body.ok) throw new Error((body && body.error) || 'The server answered with an error (' + res.status + ').');
    return body.data;
  }

  async function load() {
    try { paint(await call()); say(''); }
    catch (err) { $('groups').setAttribute('aria-busy', 'false'); say(err.message, 'error'); }
  }

  async function save(key, value, label) {
    document.querySelectorAll('#groups input, #groups button').forEach((n) => { n.disabled = true; });
    say('Saving…');
    try {
      const data = await call({ method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify({ key: key, value: value }) });
      paint(data);
      const now = (data.features || []).find((f) => f.key === key);
      say(label + ' is now ' + word(now && now.value) + (value === null ? ' (its default).' : '.') + ' Visitors get it on their next page load.', 'ok');
      const back = $('f-' + key); if (back) back.focus();
    } catch (err) {
      say(err.message, 'error');
      await load().catch(() => {});
      say(err.message, 'error');
    }
  }

  load();
})();
