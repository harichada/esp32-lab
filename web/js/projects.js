/* User projects ("My Projects"): examples stay pristine; editing one makes a copy that is saved here.
 * Storage: localStorage (always) + optional server copy (/api/projects, token-gated) when enabled. Pure logic, no DOM.
 * A project the visitor deletes is archived first: it stays in the same blob with an `archived` date. */
function notifyStorageFull(root, err) {
  try { if (root && typeof root.onStorageFull === 'function') root.onStorageFull(err); }
  catch (e) { /* the page notice is best-effort; the failed write still throws */ }
}
(function (root) {
  const KEY = 'esp32lab.projects.v1', CUR = 'esp32lab.current.v1', SRV = 'esp32lab.serverSync';
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const DAY_MS = 24 * 60 * 60 * 1000;
  const NAME_MAX = 80;
  /** Archived projects are kept this many days, and the archive holds at most this many. */
  const ARCHIVE = Object.freeze({ days: 30, max: 50 });
  /** When a stored entry was archived, or null for a live one. A damaged date counts as live. */
  const archivedAt = (e) => (e && typeof e.archived === 'number' && isFinite(e.archived) && e.archived >= 0 ? e.archived : null);
  const live = (e) => archivedAt(e) === null;
  /** A live entry with a project body: one the visitor can copy or archive. */
  const canArchive = (e) => live(e) && !!e && !!e.proj && typeof e.proj === 'object';
  /** "Name (copy)", then "(copy 2)", "(copy 3)": the first one not in `names`. */
  function copyName(name, names) {
    // Cut to length first and trim separately: a very long run of spaces must not stall the pattern.
    const base = String(name || 'Project').slice(0, NAME_MAX).replace(/\(copy(?: \d+)?\)$/, '').trimEnd() + ' (copy)';
    let n = base, i = 2;
    while (names.has(n)) n = base.replace(/\)$/, ` ${i++})`);
    return n;
  }
  class ProjectStore {
    constructor(ls, fetchFn) {
      this.ls = ls || root.clStorage.local;
      this.fetch = fetchFn || (root.fetch && root.fetch.bind(root));
      this._notBefore = 0;
      this._chain = Promise.resolve();
    }
    // Retry-After is seconds or an HTTP date. A 429 with no usable value waits one second.
    _retryMs(header) {
      if (header == null || String(header).trim() === '') return 1000;
      const text = String(header).trim();
      const secs = Number(text);
      if (Number.isFinite(secs) && secs >= 0) return secs * 1000;
      const when = Date.parse(text);
      if (Number.isFinite(when)) return Math.max(0, when - Date.now());
      return 1000;
    }
    _noteRetry(r) {
      if (!r || r.status !== 429) return;
      const header = r.headers && typeof r.headers.get === 'function' ? r.headers.get('Retry-After') : null;
      const until = Date.now() + this._retryMs(header);
      if (until > this._notBefore) this._notBefore = until;
    }
    async _gate() {
      const wait = this._notBefore - Date.now();
      if (wait > 0) await new Promise((res) => setTimeout(res, wait));
    }
    // One projects request at a time. A 429 holds every later call until Retry-After has passed.
    _ask(url, opts) {
      const run = this._chain.then(async () => {
        await this._gate();
        const r = await this.fetch(url, opts);
        this._noteRetry(r);
        return r;
      });
      this._chain = run.then(() => {}, () => {});
      return run;
    }
    _all() { try { return JSON.parse(this.ls.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } }
    _put(all) { this.ls.setItem(KEY, JSON.stringify(all)); }
    // One write for a bulk change. A full store leaves the previous blob in place and the caller is told.
    _commit(all) {
      try { this._put(all); }
      catch (e) { notifyStorageFull(root, e); throw e; }
    }
    list() { return Object.values(this._all()).filter(live).map((e) => ({ id: e.id, name: e.name, updated: e.updated, from: e.from || '' })).sort((a, b) => b.updated - a.updated); }
    snapshot() {
      return Object.values(this._all()).filter((e) => e && e.id && e.proj && live(e)).map((e) => ({ id: e.id, name: e.name || '', updated: e.updated || 0, proj: e.proj }));
    }
    // An archived project is not there to open: it comes back only through restoreMany, or a save of it.
    get(id) { const all = this._all(); const e = typeof id === 'string' && own(all, id) ? all[id] : null; return e && live(e) ? clone(e.proj) : null; }
    // Plain "board"/"tidy", or {"mode","lastSeen"} on a draft. Anything else is unset.
    _layoutMode(raw) {
      if (raw === 'board' || raw === 'tidy') return raw;
      try {
        const o = JSON.parse(raw);
        if (o && (o.mode === 'board' || o.mode === 'tidy')) return o.mode;
      } catch (e) { /* plain text */ }
      return '';
    }
    _layoutOf(id) {
      if (id == null || String(id) === '') return '';
      let v = '';
      try { v = this.ls.getItem('esp32lab.schLayout.' + String(id)) || ''; } catch (e) { v = ''; }
      return this._layoutMode(v);
    }
    _setLayout(id, mode) {
      if (id == null || String(id) === '' || (mode !== 'board' && mode !== 'tidy')) return;
      try { this.ls.setItem('esp32lab.schLayout.' + String(id), mode); }
      catch (e) { notifyStorageFull(root, e); }
    }
    _readLayout(proj) {
      if (!proj) return '';
      if (proj.id != null && String(proj.id) !== '') {
        const saved = this._layoutOf(proj.id);
        if (saved) return saved;
      }
      if (proj.draftId && /^[A-Za-z0-9_-]{1,40}$/.test(String(proj.draftId))) {
        let v = '';
        try { v = this.ls.getItem('esp32lab.schLayout.draft.' + proj.draftId) || ''; } catch (e) { v = ''; }
        const mode = this._layoutMode(v);
        if (mode) return mode;
      }
      return proj.schLayout === 'board' || proj.schLayout === 'tidy' ? proj.schLayout : '';
    }
    // strip runtime-only fields; returns the stored project id.
    // setItem is all-or-nothing: a quota error leaves the previous blob and the
    // on-screen project id untouched, then the caller is told.
    save(proj) {
      if (!proj) throw new Error('no project');
      const draftId = proj.draftId;
      const id = proj.id || newId();
      const all = this._all();
      const p = clone(proj);
      p.id = id;
      delete p.readOnly; delete p.draftId; delete p.schLayout;
      all[id] = { id: id, name: p.name || 'Untitled', updated: Date.now(), from: p.copiedFrom || '', proj: p };
      const prevKey = this.ls.getItem(KEY);
      const prevCur = this.ls.getItem(CUR);
      let wroteKey = false;
      try {
        this._put(all);
        wroteKey = true;
        this.ls.setItem(CUR, id);
      } catch (e) {
        if (wroteKey) {
          try {
            if (prevKey == null) this.ls.removeItem(KEY);
            else this.ls.setItem(KEY, prevKey);
          } catch (_) { /* the new blob did not fit; the previous one still does */ }
          try {
            if (this.ls.getItem(CUR) !== prevCur) {
              if (prevCur == null) this.ls.removeItem(CUR);
              else this.ls.setItem(CUR, prevCur);
            }
          } catch (_) { /* current pointer stays where the failed write left it */ }
        }
        notifyStorageFull(root, e);
        throw e;
      }
      if (!proj.id) proj.id = id;
      if (draftId && root.Schematic && root.Schematic.migrateDraftLayout) {
        try { root.Schematic.migrateDraftLayout(proj, this.ls); }
        catch (e) { notifyStorageFull(root, e); }
      }
      if (this.serverSync) this.pushServer(p).catch(() => {});
      return id;
    }
    // copy any project (example or user project) into a new user project
    copy(proj, name) {
      const mode = this._readLayout(proj);
      const p = clone(proj); p.id = newId(); p.copiedFrom = proj.example || proj.copiedFrom || proj.id || '';
      delete p.example; delete p.readOnly; delete p.draftId; delete p.schLayout;
      const names = new Set(this.list().map((e) => e.name));
      let n = name || copyName(proj.name, names), i = 2;
      if (name) while (names.has(n)) n = name.replace(/\)$/, ` ${i++})`);
      p.name = n; this.save(p);
      if (mode) this._setLayout(p.id, mode);
      return p;
    }
    duplicate(id) { const p = this.get(id); return p ? this.copy(p) : null; }
    rename(id, name) { const all = this._all(); if (!all[id] || !name) return false; all[id].name = all[id].proj.name = String(name).slice(0, 80); all[id].updated = Date.now(); this._put(all); if (this.serverSync) this.pushServer(all[id].proj).catch(() => {}); return true; }
    remove(id) { const all = this._all(); delete all[id]; this._put(all); if (this.ls.getItem(CUR) === id) this.ls.removeItem(CUR); if (this.serverSync && this.fetch) this._ask('api/projects/' + encodeURIComponent(id), { method: 'DELETE' }).catch(() => {}); }
    current() { return this.ls.getItem(CUR); }
    /* ---- archive: "delete" moves a project here; it is removed for good after ARCHIVE.days ---- */
    _ids(ids, all, want) {
      const out = [];
      for (const id of new Set(Array.isArray(ids) ? ids : [])) {
        if (typeof id === 'string' && own(all, id) && want(all[id])) out.push(id);
      }
      return out;
    }
    // The archived ids beyond the newest `keep`, never one of `spare`. Keys, not entry ids: a damaged entry can lie.
    _oldestPast(all, keep, spare) {
      return Object.keys(all).filter((id) => !live(all[id]) && spare.indexOf(id) === -1)
        .sort((a, b) => all[b].archived - all[a].archived).slice(Math.max(0, keep));
    }
    // After a project is gone for good: its layout choice, the current pointer and the server copy.
    _afterGone(ids) {
      for (const id of ids) {
        try { this.ls.removeItem('esp32lab.schLayout.' + id); } catch (e) { /* a leftover choice is harmless */ }
        if (this.ls.getItem(CUR) === id) this.ls.removeItem(CUR);
        if (this.serverSync && this.fetch) this._ask('api/projects/' + encodeURIComponent(id), { method: 'DELETE' }).catch(() => {});
      }
    }
    /** Archived projects, newest first, each with the days left before it is removed. */
    listArchived(now) {
      const at = finite(now) ? now : Date.now();
      const all = this._all();
      return Object.keys(all).map((id) => Object.assign({}, all[id], { id: id })).filter((e) => e.proj && !live(e))
        .sort((a, b) => b.archived - a.archived)
        .map((e) => ({ id: e.id, name: e.name || '', updated: e.updated || 0, from: e.from || '', archived: e.archived, daysLeft: Math.min(ARCHIVE.days, Math.max(0, Math.ceil((e.archived + ARCHIVE.days * DAY_MS - at) / DAY_MS))), proj: e.proj }));
    }
    /** The archived projects that archiving `ids` would push out for good, oldest last. */
    wouldDrop(ids) {
      const all = this._all();
      const picked = this._ids(ids, all, canArchive).slice(0, ARCHIVE.max);
      return this._oldestPast(all, ARCHIVE.max - picked.length, picked).map((id) => ({ id: id, name: all[id].name || '' }));
    }
    /** Move live projects to the archive. Past the limit the oldest ones archived earlier are removed for
     * good; a project archived by this call never is. More than ARCHIVE.max at once: the rest stay live (`skipped`). */
    archiveMany(ids, now) {
      const at = finite(now) ? now : Date.now();
      const all = this._all();
      const picked = this._ids(ids, all, canArchive);
      const archived = picked.slice(0, ARCHIVE.max), skipped = picked.slice(ARCHIVE.max);
      if (!archived.length) return { archived: [], dropped: [], skipped: [] };
      const dropped = this._oldestPast(all, ARCHIVE.max - archived.length, archived);
      for (const id of archived) all[id] = Object.assign({}, all[id], { archived: at });
      for (const id of dropped) delete all[id];
      this._commit(all);
      for (const id of archived) if (this.ls.getItem(CUR) === id) this.ls.removeItem(CUR);
      this._afterGone(dropped);
      return { archived: archived, dropped: dropped, skipped: skipped };
    }
    restoreMany(ids) {
      const all = this._all();
      const back = this._ids(ids, all, (e) => !live(e));
      if (!back.length) return [];
      for (const id of back) { const e = Object.assign({}, all[id]); delete e.archived; all[id] = e; }
      this._commit(all);
      return back;
    }
    _purge(all, gone, quiet) {
      if (!gone.length) return [];
      for (const id of gone) delete all[id];
      if (quiet) this._put(all); else this._commit(all);
      this._afterGone(gone);
      return gone;
    }
    /** Delete archived projects for good. A live project is never removed here. */
    purgeMany(ids) {
      const all = this._all();
      return this._purge(all, this._ids(ids, all, (e) => !live(e)));
    }
    /** Remove what has been archived for ARCHIVE.days or longer. Never throws: it runs unasked. */
    purgeExpired(now) {
      const at = finite(now) ? now : Date.now();
      try {
        const all = this._all();
        const old = Object.keys(all).filter((id) => !live(all[id]) && at - all[id].archived >= ARCHIVE.days * DAY_MS);
        return this._purge(all, old, true);
      } catch (e) { return []; }
    }
    /** Copy several live projects in one write. The current project stays the current one. */
    duplicateMany(ids) {
      const all = this._all();
      const wanted = this._ids(ids, all, canArchive);
      if (!wanted.length) return [];
      const names = new Set(Object.values(all).map((e) => (e ? e.name : '')));
      const made = wanted.map((from) => {
        const src = all[from].proj;
        const p = clone(src);
        let id = newId();
        while (own(all, id)) id = newId();
        p.id = id; p.copiedFrom = src.example || src.copiedFrom || from;
        delete p.example; delete p.readOnly; delete p.draftId; delete p.schLayout;
        p.name = copyName(src.name || all[from].name, names);
        names.add(p.name);
        all[id] = { id: id, name: p.name, updated: Date.now(), from: p.copiedFrom, proj: p };
        return { from: from, proj: p };
      });
      this._commit(all);
      for (const m of made) {
        const mode = this._layoutOf(m.from);
        if (mode) this._setLayout(m.proj.id, mode);
        if (this.serverSync) this.pushServer(m.proj).catch(() => {});
      }
      return made.map((m) => clone(m.proj));
    }
    exportJson(id) {
      const p = this.get(id); if (!p) return null;
      const mode = this._layoutOf(id);
      if (mode) p.schLayout = mode;
      return JSON.stringify(p, null, 1);
    }
    // Same schLayout field as Export, for the open project (Download). The field is
    // only on this JSON copy. Pass mode when the choice lives in another store.
    downloadJson(proj, mode) {
      if (!proj) return null;
      const p = clone(proj);
      delete p.readOnly;
      delete p.draftId;
      const chosen = mode === 'board' || mode === 'tidy' ? mode : this._readLayout(proj);
      if (chosen) p.schLayout = chosen;
      else delete p.schLayout;
      return JSON.stringify(p, null, 1);
    }
    // A project from the signed-in account becomes a new local copy. The same
    // id and body opens the local one. A different body, or the same name on
    // another project, keeps both: the local project is not replaced.
    adoptAccount(proj) {
      if (!proj || !Array.isArray(proj.parts)) throw new Error('not a project JSON (no parts)');
      const incoming = clone(proj);
      delete incoming.example; delete incoming.readOnly; delete incoming.draftId; delete incoming.schLayout;
      const id = typeof incoming.id === 'string' ? incoming.id : '';
      const local = id ? this.get(id) : null;
      const ordered = (value) => {
        if (Array.isArray(value)) return value.map(ordered);
        if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, ordered(value[key])]));
        return value;
      };
      const shape = (p) => {
        const body = clone(p);
        for (const key of ['id', 'example', 'readOnly', 'draftId', 'schLayout', 'copiedFrom']) delete body[key];
        Object.assign(body, { name: p.name || '', code: p.code || '', wires: p.wires || [], files: p.files || {}, defines: p.defines || [], mode: p.mode || 'qemu' });
        return JSON.stringify(ordered(body));
      };
      if (local && shape(local) === shape(incoming)) return local;
      const names = new Set(this.list().map((e) => e.name));
      let n = incoming.name || 'Untitled';
      if (names.has(n)) {
        const base = n.replace(/\s*\(copy( \d+)?\)$/, '') + ' (copy)';
        n = base; let i = 2; while (names.has(n)) n = base.replace(/\)$/, ` ${i++})`);
      }
      incoming.name = n;
      incoming.id = newId();
      this.save(incoming);
      return this.get(incoming.id);
    }
    importJson(text) {
      const o = typeof text === 'string' ? JSON.parse(text) : text;
      if (!o || !Array.isArray(o.parts)) throw new Error('not a project JSON (no parts)');
      const mode = o.schLayout === 'board' || o.schLayout === 'tidy' ? o.schLayout : '';
      delete o.example; delete o.draftId; delete o.schLayout;
      o.id = newId(); o.name = o.name || 'Imported project'; this.save(o);
      if (mode) this._setLayout(o.id, mode);
      return o;
    }
    /** The shared server copy. The page sets serverAllowed to false when the server has it turned off (SIM_PUBLIC_PROJECTS). */
    get serverSync() { return this.serverAllowed !== false && this.ls.getItem(SRV) === '1'; }
    set serverSync(v) { this.ls.setItem(SRV, v ? '1' : '0'); }
    async pushServer(p) { if (!this.fetch) return false; const r = await this._ask('api/projects/' + encodeURIComponent(p.id), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) }); return r.ok; }
    async listServer() { const r = await this._ask('api/projects'); return r.ok ? r.json() : []; }
    async pullServer(id, beforeSave) { const r = await this._ask('api/projects/' + encodeURIComponent(id)); if (!r.ok) throw new Error('server: ' + r.status); const p = await r.json(); if (beforeSave && !beforeSave()) throw new Error('Current project is not saved. Export it or free browser storage before opening another project.'); p.id = id; const all = this._all(); all[id] = { id, name: p.name || id, updated: Date.now(), from: p.copiedFrom || '', proj: p }; this._put(all); return p; }
  }
  /* Limits for a project file a visitor imports. They are far above any circuit the lab's examples use
   * (the largest has under 40 parts), and low enough that a damaged or hostile file cannot freeze the
   * editor or the solver. */
  const IMPORT_LIMITS = { bytes: 5 * 1024 * 1024, parts: 400, wires: 1000, bends: 64, code: 512 * 1024, text: 200, props: 64, propText: 20000, depth: 4, files: 24 };
  const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'];
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const unsafe = (o) => UNSAFE_KEYS.some((k) => own(o, k));
  /** A part's settings: a small, shallow record of numbers, booleans, and short strings. */
  function propsOk(v, depth) {
    if (v == null || typeof v === 'boolean') return true;
    if (typeof v === 'number') return isFinite(v);
    if (typeof v === 'string') return v.length <= IMPORT_LIMITS.propText;
    if (typeof v !== 'object' || depth >= IMPORT_LIMITS.depth) return false;
    const keys = Object.keys(v);
    if (keys.length > IMPORT_LIMITS.props || (!Array.isArray(v) && unsafe(v))) return false;
    return keys.every((k) => propsOk(v[k], depth + 1));
  }
  const finite = (v) => typeof v === 'number' && isFinite(v);
  const point = (p) => !!p && typeof p === 'object' && finite(p.x) && finite(p.y) && Math.abs(p.x) <= 1e6 && Math.abs(p.y) <= 1e6;
  /** Check a parsed project file before it is imported. Returns '' when it is acceptable, or a sentence saying why not. */
  function checkImport(o) {
    const L = IMPORT_LIMITS;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return 'This file is not a project.';
    if (unsafe(o)) return 'This file is not a project.';
    if (!Array.isArray(o.parts)) return 'This file is not a project: it has no parts list.';
    if (o.parts.length > L.parts) return 'This project has ' + o.parts.length + ' parts. The most that can be imported is ' + L.parts + '.';
    // A diagram.json from another simulator lists connections instead of wires; it is converted after this check.
    const links = Array.isArray(o.wires) ? o.wires : Array.isArray(o.connections) ? o.connections : [];
    if (o.wires != null && !Array.isArray(o.wires)) return 'This file is not a project: its wire list is damaged.';
    if (links.length > L.wires) return 'This project has ' + links.length + ' wires. The most that can be imported is ' + L.wires + '.';
    const ids = new Set();
    for (let i = 0; i < o.parts.length; i++) {
      const p = o.parts[i];
      if (!p || typeof p !== 'object' || typeof p.type !== 'string' || p.type.length > L.text) return 'Part ' + (i + 1) + ' in this file is damaged.';
      if (p.id != null) {
        if (typeof p.id !== 'string' || p.id.length > L.text) return 'Part ' + (i + 1) + ' in this file has a damaged name.';
        if (ids.has(p.id)) return 'Two parts in this file share the name ' + p.id + '.';
        ids.add(p.id);
      }
      if (unsafe(p)) return 'Part ' + (i + 1) + ' in this file is damaged.';
      for (const k of ['x', 'y', 'rot']) if (p[k] != null && (!finite(p[k]) || Math.abs(p[k]) > 1e6)) return 'Part ' + (i + 1) + ' in this file has a damaged position.';
      if (p.props != null && (typeof p.props !== 'object' || Array.isArray(p.props) || !propsOk(p.props, 0))) return 'Part ' + (i + 1) + ' in this file has damaged settings.';
    }
    if (Array.isArray(o.wires)) {
      for (let i = 0; i < o.wires.length; i++) {
        const w = o.wires[i];
        if (!w || typeof w !== 'object' || !point(w.a) || !point(w.b)) return 'Wire ' + (i + 1) + ' in this file is damaged.';
        if (w.pts != null) {
          if (!Array.isArray(w.pts) || w.pts.length > L.bends) return 'Wire ' + (i + 1) + ' in this file has too many bends.';
          for (const q of w.pts) if (!point(q)) return 'Wire ' + (i + 1) + ' in this file is damaged.';
        }
      }
    }
    if (o.code != null && (typeof o.code !== 'string' || o.code.length > L.code)) return 'The sketch in this file is too large to import.';
    if (o.files != null) {
      if (typeof o.files !== 'object' || Array.isArray(o.files) || unsafe(o.files)) return 'The extra source files in this file are damaged.';
      const names = Object.keys(o.files);
      if (names.length > L.files) return 'This project has ' + names.length + ' extra source files. The most that can be imported is ' + L.files + '.';
      let total = 0;
      for (const n of names) {
        if (n.length > L.text || typeof o.files[n] !== 'string') return 'An extra source file in this file is damaged.';
        total += o.files[n].length;
      }
      if (total > L.code) return 'The extra source files in this file are too large to import.';
    }
    if (o.name != null && (typeof o.name !== 'string' || o.name.length > L.text)) return 'The project name in this file is too long.';
    return '';
  }
  const api = { ProjectStore, newId, checkImport, IMPORT_LIMITS, ARCHIVE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Projects = api;
})(typeof window !== 'undefined' ? window : globalThis);
