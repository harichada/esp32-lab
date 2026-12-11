const test = require('node:test'); const assert = require('node:assert');
const { ProjectStore, ARCHIVE } = require('../js/projects.js');

const KEY = 'esp32lab.projects.v1', CUR = 'esp32lab.current.v1';
const DAY = 24 * 60 * 60 * 1000;
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const proj = (name) => ({ name, code: 'void setup(){}', parts: [{ id: 'ESP1', type: 'esp32', x: 0, y: 0 }], wires: [] });
/** A store holding one saved project per name. */
const filled = (names, ls) => {
  const s = new ProjectStore(ls || mem(), null);
  const ids = names.map((n) => s.save(proj(n)));
  return { s, ids };
};
/** A storage that refuses every write, over a real one. */
const denying = (raw) => ({
  getItem: (k) => raw.getItem(k),
  setItem() { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; },
  removeItem: (k) => raw.removeItem(k),
});
/** Record the server calls a store makes. */
const recorder = () => {
  const calls = [];
  const fetchFn = async (url, opts) => { calls.push((opts && opts.method || 'GET') + ' ' + url); return { ok: true, status: 200, json: async () => ({}) }; };
  return { calls, fetchFn };
};

test('the archive keeps projects for 30 days and holds at most 50', () => {
  assert.strictEqual(ARCHIVE.days, 30);
  assert.strictEqual(ARCHIVE.max, 50);
});

test('archiving hides projects from the list and the snapshot, and keeps their contents', () => {
  const { s, ids } = filled(['A', 'B', 'C']);
  const out = s.archiveMany([ids[0], ids[2]], 1000);
  assert.deepStrictEqual(out.archived.sort(), [ids[0], ids[2]].sort());
  assert.deepStrictEqual(out.dropped, []);
  assert.deepStrictEqual(s.list().map((e) => e.name), ['B']);
  assert.deepStrictEqual(s.snapshot().map((e) => e.name), ['B']);
  const kept = s.listArchived(1000);
  assert.deepStrictEqual(kept.map((e) => e.name).sort(), ['A', 'C']);
  assert.ok(kept.every((e) => e.archived === 1000 && e.daysLeft === 30 && Array.isArray(e.proj.parts)));
  assert.strictEqual(kept[0].proj.code, 'void setup(){}');
  assert.strictEqual(s.get(ids[0]), null, 'an archived project cannot be opened');
});

test('archiving the current project clears the current pointer; unknown ids are ignored', () => {
  const { s, ids } = filled(['A', 'B']);
  assert.strictEqual(s.current(), ids[1]);
  const out = s.archiveMany([ids[1], 'nope', ids[1]], 5);
  assert.deepStrictEqual(out.archived, [ids[1]]);
  assert.strictEqual(s.current(), null);
  assert.deepStrictEqual(s.archiveMany([ids[1]], 9).archived, [], 'already archived keeps its first date');
  assert.strictEqual(s.listArchived(9)[0].archived, 5);
});

test('restore brings projects back to the list', () => {
  const { s, ids } = filled(['A', 'B']);
  s.archiveMany(ids, 1);
  assert.deepStrictEqual(s.restoreMany([ids[0], 'nope']), [ids[0]]);
  assert.deepStrictEqual(s.list().map((e) => e.name), ['A']);
  assert.deepStrictEqual(s.listArchived(1).map((e) => e.name), ['B']);
});

test('saving an archived project again makes it live', () => {
  const { s, ids } = filled(['A']);
  s.archiveMany(ids, 1);
  const p = s.listArchived(1)[0].proj; p.code = 'new'; s.save(p);
  assert.strictEqual(s.list().length, 1);
  assert.strictEqual(s.listArchived(1).length, 0);
});

test('days left counts down and expired projects are removed', () => {
  const { s, ids } = filled(['A', 'B', 'C']);
  s.archiveMany([ids[0]], 0);
  s.archiveMany([ids[1]], 10 * DAY);
  assert.strictEqual(s.listArchived(29 * DAY + 1).find((e) => e.id === ids[0]).daysLeft, 1);
  assert.deepStrictEqual(s.purgeExpired(30 * DAY - 1), []);
  assert.deepStrictEqual(s.purgeExpired(30 * DAY), [ids[0]]);
  assert.strictEqual(s.get(ids[0]), null);
  assert.deepStrictEqual(s.listArchived(30 * DAY).map((e) => e.id), [ids[1]]);
  assert.deepStrictEqual(s.list().map((e) => e.name), ['C'], 'live projects are never expired');
});

test('delete forever removes archived projects only', () => {
  const ls = mem();
  const { s, ids } = filled(['A', 'B'], ls);
  ls.setItem('esp32lab.schLayout.' + ids[0], 'board');
  s.archiveMany([ids[0]], 1);
  assert.deepStrictEqual(s.purgeMany([ids[0], ids[1], 'nope']), [ids[0]]);
  assert.strictEqual(s.get(ids[0]), null);
  assert.strictEqual(ls.getItem('esp32lab.schLayout.' + ids[0]), null, 'its layout choice goes too');
  assert.strictEqual(s.list().length, 1, 'a live project is not deleted');
});

test('the archive drops its oldest entries past the limit', () => {
  const names = Array.from({ length: ARCHIVE.max + 3 }, (_, i) => 'P' + i);
  const { s, ids } = filled(names);
  s.archiveMany(ids.slice(0, ARCHIVE.max), 100);
  const out = s.archiveMany(ids.slice(ARCHIVE.max), 200);
  assert.strictEqual(out.archived.length, 3);
  assert.strictEqual(out.dropped.length, 3);
  assert.ok(out.dropped.every((id) => ids.slice(0, ARCHIVE.max).includes(id)), 'the oldest go, not the ones just archived');
  assert.strictEqual(s.listArchived(200).length, ARCHIVE.max);
  assert.ok(out.dropped.every((id) => s.get(id) === null));
});

test('the archived list is newest first', () => {
  const { s, ids } = filled(['A', 'B', 'C']);
  s.archiveMany([ids[0]], 10); s.archiveMany([ids[1]], 30); s.archiveMany([ids[2]], 20);
  assert.deepStrictEqual(s.listArchived(30).map((e) => e.name), ['B', 'C', 'A']);
});

test('copying several projects makes uniquely named copies and leaves the current pointer', () => {
  const ls = mem();
  const { s, ids } = filled(['A', 'B'], ls);
  ls.setItem('esp32lab.schLayout.' + ids[0], 'tidy');
  s.duplicate(ids[0]);
  const cur = s.current();
  const made = s.duplicateMany([ids[0], ids[1], ids[0], 'nope']);
  assert.deepStrictEqual(made.map((p) => p.name), ['A (copy 2)', 'B (copy)'], 'a repeated id is copied once');
  assert.strictEqual(new Set(made.map((p) => p.id)).size, 2);
  assert.strictEqual(s.list().length, 5);
  assert.strictEqual(s.current(), cur);
  assert.strictEqual(made[0].copiedFrom, ids[0]);
  assert.strictEqual(ls.getItem('esp32lab.schLayout.' + made[0].id), 'tidy', 'the copy keeps the layout choice');
  assert.strictEqual(s.get(made[1].id).code, 'void setup(){}');
});

test('archived projects cannot be copied', () => {
  const { s, ids } = filled(['A']);
  s.archiveMany(ids, 1);
  assert.deepStrictEqual(s.duplicateMany(ids), []);
});

test('a full browser store leaves every bulk action undone and tells the page', () => {
  const raw = mem();
  const { ids } = filled(['A', 'B'], raw);
  new ProjectStore(raw, null).archiveMany([ids[1]], 1);
  const before = raw.getItem(KEY), cur = raw.getItem(CUR);
  const notes = [];
  global.onStorageFull = (e) => notes.push(e && e.name);
  const full = new ProjectStore(denying(raw), null);
  try {
    assert.throws(() => full.archiveMany([ids[0]], 2), (e) => e.name === 'QuotaExceededError');
    assert.throws(() => full.restoreMany([ids[1]]), (e) => e.name === 'QuotaExceededError');
    assert.throws(() => full.duplicateMany([ids[0]]), (e) => e.name === 'QuotaExceededError');
    assert.throws(() => full.purgeMany([ids[1]]), (e) => e.name === 'QuotaExceededError');
  } finally { delete global.onStorageFull; }
  assert.strictEqual(notes.length, 4);
  assert.strictEqual(raw.getItem(KEY), before);
  assert.strictEqual(raw.getItem(CUR), cur);
});

test('the server copy is removed only when a project is deleted forever', async () => {
  const ls = mem(); ls.setItem('esp32lab.serverSync', '1');
  const { calls, fetchFn } = recorder();
  const s = new ProjectStore(ls, fetchFn);
  const id = s.save(proj('A'));
  await s._chain;
  calls.length = 0;
  s.archiveMany([id], 1);
  s.restoreMany([id]);
  s.archiveMany([id], 2);
  await s._chain;
  assert.deepStrictEqual(calls.filter((c) => c.startsWith('DELETE')), []);
  s.purgeMany([id]);
  await s._chain;
  assert.deepStrictEqual(calls, ['DELETE api/projects/' + id]);
});

test('copies are sent to the server copy when it is on', async () => {
  const ls = mem(); ls.setItem('esp32lab.serverSync', '1');
  const { calls, fetchFn } = recorder();
  const s = new ProjectStore(ls, fetchFn);
  const id = s.save(proj('A'));
  await s._chain;
  calls.length = 0;
  const made = s.duplicateMany([id]);
  await s._chain;
  assert.deepStrictEqual(calls, ['PUT api/projects/' + made[0].id]);
});

test('a damaged archive date is treated as live, not as archived', () => {
  const ls = mem();
  const { s, ids } = filled(['A'], ls);
  const all = JSON.parse(ls.getItem(KEY)); all[ids[0]].archived = 'soon'; ls.setItem(KEY, JSON.stringify(all));
  assert.strictEqual(s.list().length, 1);
  assert.strictEqual(s.listArchived(1).length, 0);
  assert.deepStrictEqual(s.purgeExpired(Number.MAX_SAFE_INTEGER), []);
});

test('wouldDrop names the archived projects that a new archive would push out, without changing anything', () => {
  const names = Array.from({ length: ARCHIVE.max + 2 }, (_, i) => 'P' + i);
  const ls = mem();
  const { s, ids } = filled(names, ls);
  s.archiveMany([ids[0]], 1);
  s.archiveMany(ids.slice(1, ARCHIVE.max), 2);
  const before = ls.getItem(KEY);
  assert.deepStrictEqual(s.wouldDrop([]), []);
  assert.deepStrictEqual(s.wouldDrop([ids[ARCHIVE.max]]), [{ id: ids[0], name: 'P0' }]);
  assert.strictEqual(s.wouldDrop(ids.slice(ARCHIVE.max)).length, 2);
  assert.strictEqual(ls.getItem(KEY), before);
});

test('archiving more than the limit at once leaves the rest live and loses nothing', () => {
  const { s, ids } = filled(Array.from({ length: ARCHIVE.max + 10 }, (_, i) => 'P' + i));
  s.archiveMany([ids[0]], 1);
  const rest = ids.slice(1);
  assert.strictEqual(s.wouldDrop(rest).length, 1);
  const out = s.archiveMany(rest, 1000);
  assert.strictEqual(out.archived.length, ARCHIVE.max);
  assert.deepStrictEqual(out.dropped, [ids[0]]);
  assert.strictEqual(out.skipped.length, 9);
  assert.strictEqual(s.list().length, 9);
  assert.strictEqual(s.listArchived(1000).length, ARCHIVE.max);
});

test('a clock that went backwards never drops the project just archived', () => {
  const { s, ids } = filled(Array.from({ length: ARCHIVE.max + 1 }, (_, i) => 'P' + i));
  s.archiveMany(ids.slice(0, ARCHIVE.max), 5000);
  const last = ids[ARCHIVE.max];
  const predicted = s.wouldDrop([last]).map((e) => e.id);
  const out = s.archiveMany([last], 1000);
  assert.deepStrictEqual(out.archived, [last]);
  assert.deepStrictEqual(out.dropped, predicted);
  assert.ok(!out.dropped.includes(last));
  assert.ok(s.listArchived(1000).some((e) => e.id === last && e.daysLeft === 30));
});

test('an entry stored under a different key than its id is dropped by its key', () => {
  const ls = mem();
  const { s, ids } = filled(Array.from({ length: ARCHIVE.max + 1 }, (_, i) => 'P' + i), ls);
  s.archiveMany(ids.slice(0, ARCHIVE.max), 5);
  const all = JSON.parse(ls.getItem(KEY)); all[ids[0]].archived = 1; all[ids[0]].id = 'lies'; ls.setItem(KEY, JSON.stringify(all));
  const out = s.archiveMany([ids[ARCHIVE.max]], 9);
  assert.deepStrictEqual(out.dropped, [ids[0]]);
  assert.strictEqual(Object.keys(JSON.parse(ls.getItem(KEY))).length, ARCHIVE.max);
});

test('the unasked clean-up stays silent on a full store', () => {
  const raw = mem();
  const { ids } = filled(['A'], raw);
  new ProjectStore(raw, null).archiveMany(ids, 0);
  const notes = [];
  global.onStorageFull = () => notes.push(1);
  try { assert.deepStrictEqual(new ProjectStore(denying(raw), null).purgeExpired(40 * DAY), []); }
  finally { delete global.onStorageFull; }
  assert.deepStrictEqual(notes, []);
});

test('an account project whose local twin is archived becomes a new copy', () => {
  const { s, ids } = filled(['A']);
  const twin = s.snapshot()[0].proj;
  s.archiveMany(ids, 1);
  const got = s.adoptAccount(twin);
  assert.notStrictEqual(got.id, ids[0]);
  assert.strictEqual(s.list().length, 1);
});

test('a huge blank name does not stall a copy, and a damaged entry does not break one', () => {
  const ls = mem();
  const { s, ids } = filled(['A'], ls);
  const all = JSON.parse(ls.getItem(KEY));
  all[ids[0]].proj.name = ' '.repeat(300000); all.broken = null;
  ls.setItem(KEY, JSON.stringify(all));
  const t = Date.now();
  const made = s.duplicateMany(ids);
  assert.ok(Date.now() - t < 1000);
  assert.strictEqual(made[0].name, ' (copy)');
});
