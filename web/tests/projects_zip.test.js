const test = require('node:test'); const assert = require('node:assert');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const { execFileSync } = require('node:child_process');
const Z = require('../js/projects/zip.js');

const u16 = (b, at) => b[at] | (b[at + 1] << 8);
const u32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
/** Read a stored-only zip back: [{ name, text, crc }] from its central directory. */
function read(bytes) {
  const end = bytes.length - 22;
  assert.strictEqual(u32(bytes, end), 0x06054b50, 'end record');
  const count = u16(bytes, end + 10); let at = u32(bytes, end + 16); const out = [];
  for (let i = 0; i < count; i++) {
    assert.strictEqual(u32(bytes, at), 0x02014b50, 'central record');
    const crc = u32(bytes, at + 16), size = u32(bytes, at + 20), n = u16(bytes, at + 28), local = u32(bytes, at + 42);
    const name = Buffer.from(bytes.slice(at + 46, at + 46 + n)).toString('utf8');
    assert.strictEqual(u32(bytes, local), 0x04034b50, 'local record');
    const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
    out.push({ name, crc, text: Buffer.from(bytes.slice(start, start + size)).toString('utf8') });
    at += 46 + n + u16(bytes, at + 30) + u16(bytes, at + 32);
  }
  return out;
}

test('crc32 matches the standard check values', () => {
  const enc = (s) => new TextEncoder().encode(s);
  assert.strictEqual(Z.crc32(enc('')), 0);
  assert.strictEqual(Z.crc32(enc('123456789')), 0xCBF43926);
  assert.strictEqual(Z.crc32(enc('hello')), 0x3610A686);
});

test('a zip holds every file, by name, with its exact text', () => {
  const files = [{ name: 'Blink.json', text: '{"name":"Blink"}' }, { name: 'Wetter.json', text: '{"name":"Wetter ° – ünïcödé"}' }, { name: 'empty.json', text: '' }];
  const bytes = Z.build(files, new Date(2026, 11, 11, 10, 30, 8));
  assert.ok(bytes instanceof Uint8Array);
  const back = read(bytes);
  assert.deepStrictEqual(back.map((f) => ({ name: f.name, text: f.text })), files);
  for (const f of back) assert.strictEqual(f.crc, Z.crc32(new TextEncoder().encode(f.text)));
});

test('an empty list is still a valid, empty zip', () => {
  const bytes = Z.build([], new Date(2026, 0, 1));
  assert.strictEqual(bytes.length, 22);
  assert.deepStrictEqual(read(bytes), []);
});

test('entries that are not a name and a text are left out; a date before 1980 is clamped', () => {
  const bytes = Z.build([null, { name: '', text: 'x' }, { name: 'a.json', text: 5 }, { name: 'ok.json', text: 'y' }], new Date(1970, 0, 1));
  assert.deepStrictEqual(read(bytes).map((f) => f.name), ['ok.json']);
});

test('the file name for a download carries the date', () => {
  assert.strictEqual(Z.fileName(new Date(2026, 11, 3)), 'projects-2026-12-03.zip');
});

test('a real unzip tool accepts the file', { skip: (() => { try { execFileSync('python3', ['-c', 'import zipfile']); return false; } catch (e) { return 'python3 not available'; } })() }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pjzip-'));
  const file = path.join(dir, 't.zip');
  fs.writeFileSync(file, Z.build([{ name: 'a.json', text: '{"a":1}' }, { name: 'b.json', text: 'ünï' }], new Date(2026, 11, 11, 9, 5, 4)));
  const out = execFileSync('python3', ['-c', 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps([[i.filename,z.read(i).decode(),list(i.date_time)] for i in z.infolist()]))', file]).toString();
  fs.rmSync(dir, { recursive: true, force: true });
  assert.deepStrictEqual(JSON.parse(out), [['a.json', '{"a":1}', [2026, 12, 11, 9, 5, 4]], ['b.json', 'ünï', [2026, 12, 11, 9, 5, 4]]]);
});
