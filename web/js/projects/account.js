/* The projects saved in the visitor's account, for the Projects screen. The server is asked through
 * `net` (js/auth.js owns sign-in and the request token), and this file keeps what came back: the two
 * lists, and each project's body once its page of pictures has been fetched.
 *
 * Requests are scarce: the account service allows a few dozen a minute. So a list is one request,
 * pictures come a page at a time and only for tiles that scroll into view, and every action's answer
 * carries the new counts, which saves asking again. */
(function (globalRoot) {
  'use strict';
  const root = /** @type {any} */ (globalRoot);
  const PAGE = 24;          // the most projects with bodies the server puts in one answer
  const BATCH = 100;        // the most ids it takes in one action
  const WAIT_MAX = 30;      // seconds: the longest a picture request waits when told to slow down

  /** @typedef {{ id: string, name: string, updated: number, proj: any, archived?: number, daysLeft?: number }} Row */
  /** @param {any} net  { list(query), act(action, ids, confirm), zip(ids) }, each returning a promise
   *  @param {{ wait?: (seconds: number) => Promise<void> }} [opts] */
  function create(net, opts) {
    const wait = (opts && opts.wait) || ((/** @type {number} */ s) => new Promise((done) => setTimeout(done, s * 1000)));
    /** @type {{ [view: string]: Row[] | null }} */ const lists = { live: null, archive: null };
    const totals = { live: 0, kept: 0 };
    /** Bodies by id: a project, or false when the server has none that can be drawn. @type {Map<string, any>} */
    const bodyOf = new Map();
    /** Page requests under way, by view and offset. @type {Map<string, Promise<void>>} */
    const pages = new Map();
    /** List requests under way, by view: a second asker shares the first one's answer. @type {Map<string, Promise<void>>} */
    const loads = new Map();
    /** Rows that left the live list for the archive, so a restore can put them back without asking again. @type {Map<string, Row>} */
    const moved = new Map();

    /** @param {any} data */
    function count(data) {
      if (data && Number.isFinite(data.live_total)) totals.live = Number(data.live_total);
      if (data && Number.isFinite(data.archived_total)) totals.kept = Number(data.archived_total);
    }
    /** The server counts in seconds; the screen in milliseconds. @param {any} r @returns {Row} */
    function row(r) {
      /** @type {Row} */ const out = { id: String(r.id), name: String(r.name || 'Untitled'), updated: Number(r.updated) * 1000 || 0, proj: null };
      if (r.archived != null) { out.archived = Number(r.archived) * 1000 || 0; out.daysLeft = Number(r.days_left) || 0; }
      return out;
    }
    /** @param {string[]} ids */
    function checked(ids) {
      if (ids.length > BATCH) throw new Error('Choose at most ' + BATCH + ' projects at once.');
      return ids.slice();
    }
    /** @param {string} view @param {string[]} ids */
    function drop(view, ids) {
      const list = lists[view];
      if (!list) return;
      for (const r of list) if (ids.indexOf(r.id) !== -1) moved.set(r.id, r);
      lists[view] = list.filter((r) => ids.indexOf(r.id) === -1);
    }
    /** Read a list from the server. A project saved again since (a newer date) loses its old body: the
     * picture and any download must be of the version now in the account. @param {string} view */
    async function fetchList(view) {
      const data = await net.list({ archived: view === 'archive' });
      if (!data || !Array.isArray(data.projects)) throw new Error('The account service returned an unreadable list. Try again.');
      count(data);
      const before = new Map((lists[view] || []).map((r) => [r.id, r.updated]));
      const next = data.projects.filter((/** @type {any} */ r) => r && typeof r.id === 'string').map(row);
      for (const r of next) if (before.has(r.id) && before.get(r.id) !== r.updated) bodyOf.delete(r.id);
      lists[view] = next;
    }

    /** Fetch one page of bodies. Told to slow down, it waits as long as asked and tries once more.
     * @param {string} view @param {number} offset */
    async function page(view, offset) {
      const query = { archived: view === 'archive', bodies: true, offset: offset, limit: PAGE };
      let data;
      try { data = await net.list(query); }
      catch (e) {
        const err = /** @type {any} */ (e);
        if (!err || err.status !== 429) throw e;
        await wait(Math.min(WAIT_MAX, Math.max(1, Number(err.retryAfter) || 5)));
        data = await net.list(query);
      }
      count(data);
      const got = data && Array.isArray(data.projects) ? data.projects : [];
      for (const r of got) if (r && typeof r.id === 'string') bodyOf.set(r.id, r.proj && typeof r.proj === 'object' ? r.proj : false);
    }

    return {
      PAGE: PAGE,
      /** @param {string} view */
      ready(view) { return !!lists[view]; },
      counts() { return { live: totals.live, kept: totals.kept }; },
      /** @param {string} view @returns {Row[]} */
      rows(view) {
        return (lists[view] || []).map((r) => Object.assign({}, r, { proj: bodyOf.get(r.id) || null }));
      },
      /** Fetch a list (names and dates only). A list already here is kept unless `again`; askers that
       * arrive while it is on its way share the one request.
       * @param {string} view @param {boolean} [again] */
      load(view, again) {
        if (lists[view] && !again) return Promise.resolve();
        let going = loads.get(view);
        if (!going) {
          going = fetchList(view);
          loads.set(view, going);
          const done = () => { loads.delete(view); };
          going.then(done, done);
        }
        return going;
      },
      /** The body of one project, for its picture: null when there is none to draw.
       * @param {string} view @param {string} id */
      async need(view, id) {
        if (bodyOf.has(id)) return bodyOf.get(id) || null;
        const at = (lists[view] || []).findIndex((r) => r.id === id);
        if (at === -1) return null;
        const offset = Math.floor(at / PAGE) * PAGE, key = view + ':' + offset;
        let going = pages.get(key);
        if (!going) {
          going = page(view, offset);
          pages.set(key, going);
          const done = () => { pages.delete(key); };
          going.then(done, done);
        }
        await going;
        // The list moved on the server since it was read: this project was not on its page. No picture, no second try.
        if (!bodyOf.has(id)) bodyOf.set(id, false);
        return bodyOf.get(id) || null;
      },
      /** The bodies of these projects if every one is already here, else null. No request.
       * @param {string} view @param {string[]} ids */
      async bodies(view, ids) {
        const out = ids.map((id) => bodyOf.get(id) || null);
        return out.every(Boolean) ? out : null;
      },
      /** Delete: move to the archive. When that would push older archived projects out for good, nothing
       * changes and the answer names them in `would_drop`; call again with `confirm`.
       * @param {string[]} ids @param {boolean} [confirm] */
      async archive(ids, confirm) {
        const sent = checked(ids);
        let data;
        try { data = await net.act('archive', sent, !!confirm); }
        catch (e) {
          const err = /** @type {any} */ (e);
          if (err && err.status === 409 && err.data && err.data.error === 'archive_full' && Array.isArray(err.data.would_drop)) {
            return { archived: [], dropped: [], skipped: [], would_drop: err.data.would_drop };
          }
          throw e;
        }
        count(data);
        const archived = Array.isArray(data.archived) ? data.archived : [];
        drop('live', archived);
        lists.archive = null;
        return { archived: archived, dropped: data.dropped || [], skipped: data.skipped || [], would_drop: [] };
      },
      /** @param {string[]} ids @returns {Promise<string[]>} */
      async restore(ids) {
        const data = await net.act('restore', checked(ids), false);
        count(data);
        const back = Array.isArray(data.restored) ? data.restored : [];
        drop('archive', back);
        // Put them back where the server has them, newest change first. One this screen never saw means reading the list again.
        const rows = back.map((/** @type {string} */ id) => moved.get(id));
        if (lists.live && rows.every(Boolean)) {
          const kept = lists.live.filter((r) => back.indexOf(r.id) === -1);
          lists.live = kept.concat(rows.map((/** @type {Row} */ r) => ({ id: r.id, name: r.name, updated: r.updated, proj: null })))
            .sort((a, b) => b.updated - a.updated);
        } else if (back.length) lists.live = null;
        for (const id of back) moved.delete(id);
        return back;
      },
      /** @param {string[]} ids @returns {Promise<string[]>} */
      async purge(ids) {
        const data = await net.act('purge', checked(ids), false);
        count(data);
        const gone = Array.isArray(data.purged) ? data.purged : [];
        drop('archive', gone);
        for (const id of gone) { bodyOf.delete(id); moved.delete(id); }
        return gone;
      },
      /** The copies made. `rejected` on the answer counts those the account had no room for.
       * @param {string[]} ids @returns {Promise<{ id: string, name: string }[] & { rejected?: number }>} */
      async copy(ids) {
        const data = await net.act('copy', checked(ids), false);
        count(data);
        const made = (Array.isArray(data.copied) ? data.copied : []).filter((/** @type {any} */ c) => c && typeof c.id === 'string');
        for (const c of made) bodyOf.set(c.id, c.proj && typeof c.proj === 'object' ? c.proj : false);
        if (lists.live) lists.live = made.map(row).reverse().concat(lists.live);
        return Object.assign(made.map((/** @type {any} */ c) => ({ id: c.id, name: String(c.name || 'Untitled') })), { rejected: Number(data.rejected) || 0 });
      },
      /** One zip of these projects, made by the server. @param {string[]} ids */
      async zip(ids) { return net.zip(checked(ids)); },
    };
  }

  const api = { create: create, PAGE: PAGE, BATCH: BATCH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ProjectsAccount = api;
})(typeof window !== 'undefined' ? window : globalThis);
