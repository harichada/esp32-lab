'use strict';
// The account side of the Projects screen: lists, pictures fetched a page at a time, and the
// actions, against a stand-in for the server.
const test = require('node:test');
const assert = require('node:assert');
const A = require('../js/projects/account.js');

function server(n, opts) {
  const o = opts || {};
  const live = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, updated: 1000 - i }));
  let kept = [];
  const calls = [];
  const fail = (status, data, retryAfter) => Object.assign(new Error((data && data.message) || 'failed'), { status, data, retryAfter: retryAfter || 0 });
  const totals = () => ({ live_total: live.length, archived_total: kept.length });
  const net = {
    calls,
    live, get kept() { return kept; },
    async list(q) {
      calls.push(['list', q]);
      if (o.busy && o.busy.length && q.bodies) throw fail(429, { message: 'slow down' }, o.busy.shift());
      if (o.down) throw fail(503, { message: 'Your account could not be reached. Try again.' });
      const all = q.archived ? kept : live;
      let rows = all.map((r) => Object.assign({}, r, q.archived ? { archived: 500, days_left: 12 } : {}));
      if (q.bodies) rows = rows.slice(q.offset || 0, (q.offset || 0) + (q.limit || 24)).map((r) => Object.assign(r, { proj: r.id === 'p1' ? null : { id: r.id, name: r.name, parts: [{ type: 'esp32' }] } }));
      return Object.assign({ projects: rows, total: all.length }, totals());
    },
    async act(action, ids, confirm) {
      calls.push([action, ids, !!confirm]);
      if (action === 'archive') {
        if (o.full && !confirm) throw fail(409, { error: 'archive_full', would_drop: [{ id: 'old', name: 'Old one' }], archived: [], dropped: [], skipped: [] });
        const moved = live.filter((r) => ids.includes(r.id));
        moved.forEach((r) => live.splice(live.indexOf(r), 1));
        kept = moved.concat(kept);
        return Object.assign({ ok: true, archived: moved.map((r) => r.id), dropped: o.full ? ['old'] : [], skipped: [], would_drop: [] }, totals());
      }
      if (action === 'restore') {
        const back = kept.filter((r) => ids.includes(r.id));
        kept = kept.filter((r) => !ids.includes(r.id)); back.forEach((r) => live.unshift(r));
        return Object.assign({ ok: true, restored: back.map((r) => r.id) }, totals());
      }
      if (action === 'purge') {
        const gone = kept.filter((r) => ids.includes(r.id)).map((r) => r.id);
        kept = kept.filter((r) => !ids.includes(r.id));
        return Object.assign({ ok: true, purged: gone }, totals());
      }
      if (action === 'copy') {
        const made = ids.map((id, i) => ({ id: 'c' + i, name: 'P (copy)', updated: 2000, proj: { id: 'c' + i, name: 'P (copy)', parts: [] } }));
        made.forEach((m) => live.unshift({ id: m.id, name: m.name, updated: m.updated }));
        return Object.assign({ ok: true, copied: made, rejected: 0 }, totals());
      }
      throw fail(400);
    },
    async zip(ids) { calls.push(['zip', ids]); return { blob: 'ZIP', included: ids.length }; },
  };
  return net;
}

test('the list comes in one request; times are in milliseconds; pictures are not loaded yet', async () => {
  const net = server(3), a = A.create(net);
  assert.strictEqual(a.ready('live'), false);
  await a.load('live');
  assert.strictEqual(a.ready('live'), true);
  const rows = a.rows('live');
  assert.deepStrictEqual(rows.map((r) => r.id), ['p0', 'p1', 'p2']);
  assert.strictEqual(rows[0].updated, 1000 * 1000);
  assert.strictEqual(rows[0].proj, null);
  assert.deepStrictEqual(a.counts(), { live: 3, kept: 0 });
  assert.strictEqual(net.calls.length, 1);
  await a.load('live');
  assert.strictEqual(net.calls.length, 1, 'a loaded list is not asked for again');
  await a.load('live', true);
  assert.strictEqual(net.calls.length, 2, 'unless told to');
});

test('pictures come a page at a time, one request per page however many tiles ask', async () => {
  const net = server(60), a = A.create(net);
  await a.load('live');
  const got = await Promise.all([a.need('live', 'p3'), a.need('live', 'p5'), a.need('live', 'p30')]);
  assert.strictEqual(got[0].name, 'P3');
  assert.strictEqual(got[2].name, 'P30');
  const pages = net.calls.filter((c) => c[0] === 'list' && c[1].bodies);
  assert.deepStrictEqual(pages.map((c) => c[1].offset), [0, 24]);
  assert.strictEqual(a.rows('live')[7].proj.name, 'P7', 'the whole page is kept');
  await a.need('live', 'p7');
  assert.strictEqual(net.calls.filter((c) => c[1] && c[1].bodies).length, 2);
  assert.strictEqual(await a.need('live', 'p1'), null, 'a damaged project has no picture');
  assert.strictEqual(await a.need('live', 'nope'), null);
  assert.strictEqual(net.calls.filter((c) => c[1] && c[1].bodies).length, 2, 'and is not asked for twice');
});

test('told to slow down, a picture request waits and tries once more', async () => {
  const waits = [];
  const net = server(3, { busy: [7] }), a = A.create(net, { wait: (s) => { waits.push(s); return Promise.resolve(); } });
  await a.load('live');
  assert.strictEqual((await a.need('live', 'p0')).name, 'P0');
  assert.deepStrictEqual(waits, [7]);
  const twice = server(3, { busy: [5, 5] }), b = A.create(twice, { wait: () => Promise.resolve() });
  await b.load('live');
  await assert.rejects(b.need('live', 'p0'), /slow down/);
  assert.strictEqual(b.rows('live')[0].proj, null, 'still unknown, so a later look can try again');
});

test('archive, undo, delete for good and copy keep the lists and counts right', async () => {
  const net = server(4), a = A.create(net);
  await a.load('live');
  const out = await a.archive(['p1', 'p2']);
  assert.deepStrictEqual(out.archived, ['p1', 'p2']);
  assert.deepStrictEqual(a.rows('live').map((r) => r.id), ['p0', 'p3']);
  assert.deepStrictEqual(a.counts(), { live: 2, kept: 2 });
  assert.strictEqual(a.ready('archive'), false, 'the archive list is fetched when it is looked at');
  await a.load('archive');
  const kept = a.rows('archive');
  assert.deepStrictEqual(kept.map((r) => [r.id, r.daysLeft, r.archived]), [['p1', 12, 500000], ['p2', 12, 500000]]);
  assert.deepStrictEqual(await a.restore(['p1']), ['p1']);
  assert.deepStrictEqual(a.rows('archive').map((r) => r.id), ['p2']);
  assert.strictEqual(a.ready('live'), true, 'the restored project goes back into the list already here');
  assert.deepStrictEqual(a.rows('live').map((r) => r.id), ['p0', 'p1', 'p3']);
  assert.deepStrictEqual(await a.purge(['p2']), ['p2']);
  assert.deepStrictEqual(a.counts(), { live: 3, kept: 0 });
  const made = await a.copy(['p0']);
  assert.deepStrictEqual(made.map((m) => m.id), ['c0']);
  assert.strictEqual(a.rows('live')[0].id, 'c0');
  assert.strictEqual(a.rows('live')[0].proj.name, 'P (copy)', 'a copy arrives with its picture');
  assert.strictEqual(a.rows('live')[0].updated, 2000000);
});

test('Undo puts a project back in the live list without asking for the list again', async () => {
  const net = server(4), a = A.create(net);
  await a.load('live');
  await a.archive(['p1']);
  const before = net.calls.length;
  assert.deepStrictEqual(await a.restore(['p1']), ['p1']);
  assert.strictEqual(a.ready('live'), true);
  assert.deepStrictEqual(a.rows('live').map((r) => r.id), ['p0', 'p1', 'p2', 'p3'], 'back in its place by date');
  assert.strictEqual(net.calls.length, before + 1, 'only the restore itself');
});

test('two askers for the same list share one request', async () => {
  const net = server(2), a = A.create(net);
  await Promise.all([a.load('live'), a.load('live'), a.load('live')]);
  assert.strictEqual(net.calls.length, 1);
});

test('a project saved again loses its old picture and body', async () => {
  const net = server(3), a = A.create(net);
  await a.load('live');
  await a.need('live', 'p0');
  assert.ok(await a.bodies('live', ['p0', 'p2']));
  net.live[0].updated = 5000;            // saved to the account again
  await a.load('live', true);
  assert.strictEqual(a.rows('live')[0].proj, null);
  assert.ok(a.rows('live')[2].proj, 'the others keep theirs');
  assert.strictEqual(await a.bodies('live', ['p0']), null, 'so a download cannot be of the old version');
});

test('copies the account had no room for are counted', async () => {
  const net = server(1);
  const act = net.act;
  net.act = async (action, ids, c) => (action === 'copy' ? { ok: true, copied: [], rejected: 2, live_total: 1, archived_total: 0 } : act(action, ids, c));
  const a = A.create(net);
  await a.load('live');
  const made = await a.copy(['p0', 'p0']);
  assert.strictEqual(made.length, 0);
  assert.strictEqual(made.rejected, 2);
});

test('a full archive comes back as a question, and yes sends the same request with confirm', async () => {
  const net = server(2, { full: true }), a = A.create(net);
  await a.load('live');
  const asked = await a.archive(['p0']);
  assert.deepStrictEqual(asked.archived, []);
  assert.deepStrictEqual(asked.would_drop, [{ id: 'old', name: 'Old one' }]);
  assert.strictEqual(a.rows('live').length, 2);
  const done = await a.archive(['p0'], true);
  assert.deepStrictEqual(done.archived, ['p0']);
  assert.deepStrictEqual(net.calls.filter((c) => c[0] === 'archive').map((c) => c[2]), [false, true]);
});

test('more than the server takes at once is refused before any request', async () => {
  const net = server(1), a = A.create(net);
  await a.load('live');
  const many = Array.from({ length: 101 }, (_, i) => 'x' + i);
  await assert.rejects(a.archive(many), /at most 100/);
  await assert.rejects(a.zip(many), /at most 100/);
  assert.strictEqual(net.calls.length, 1);
});

test('a download uses the pictures already here, or the server when it must', async () => {
  const net = server(30), a = A.create(net);
  await a.load('live');
  await a.need('live', 'p0');
  assert.deepStrictEqual((await a.bodies('live', ['p0', 'p2'])).map((p) => p.id), ['p0', 'p2']);
  assert.strictEqual(await a.bodies('live', ['p0', 'p29']), null, 'one is on a page not loaded yet');
  assert.deepStrictEqual(await a.zip(['p0', 'p29']), { blob: 'ZIP', included: 2 });
});

test('an account that cannot be reached says so and stays not ready', async () => {
  const a = A.create(server(2, { down: true }));
  await assert.rejects(a.load('live'), /could not be reached/);
  assert.strictEqual(a.ready('live'), false);
  assert.deepStrictEqual(a.rows('live'), []);
});

test('an answer that is not a list is an error, not an empty account', async () => {
  const a = A.create({ list: async () => ({ projects: 'x' }) });
  await assert.rejects(a.load('live'), /unreadable/);
});
