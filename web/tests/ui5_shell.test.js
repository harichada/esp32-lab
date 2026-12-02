const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('clean paths keep a prefix and reject unknown pages', async () => {
  const paths = await import('../ui5/src/lib/paths.js');
  assert.deepEqual(paths.splitPath('/staging/lab'), { base: '/staging', rest: '/lab' });
  assert.deepEqual(paths.splitPath('/lab/abc'), { base: '', rest: '/lab/abc' });
  assert.deepEqual(paths.splitPath('/staging'), { base: '/staging', rest: '/' });
  assert.deepEqual(paths.splitPath('/'), { base: '', rest: '/' });
  assert.deepEqual(paths.splitPath('/missions/'), { base: '', rest: '/missions' });
  assert.deepEqual(paths.splitPath('/staging/index.html'), { base: '/staging', rest: '/' });
  assert.equal(paths.joinPath('/staging', '/learn'), '/staging/learn');
  assert.equal(paths.joinPath('/staging', '/'), '/staging');
  assert.equal(paths.joinPath('', '/'), '/');
  assert.equal(paths.parseRest('/learn/blink').name, 'learn');
  assert.equal(paths.parseRest('/learn/blink').params.slug, 'blink');
  assert.equal(paths.parseRest('/lab/demo').params.projectId, 'demo');
  assert.equal(paths.parseRest('/p/abc').name, 'share');
  assert.equal(paths.parseRest('/p').name, 'unknown');
  assert.equal(paths.parseRest('/nope').name, 'unknown');
  assert.equal(paths.parseRest('/').name, 'home');
  assert.equal(paths.hashToRest('#/missions'), '/missions');
  assert.equal(paths.hashToRest('#lab'), '/lab');
  assert.equal(paths.hashToRest('#nope'), null);
  assert.equal(
    paths.rewriteRunUrl('ws://lab.example/staging/lab/api/run/abc'),
    'ws://lab.example/staging/api/run/abc',
  );
  assert.equal(
    paths.rewriteRunUrl('ws://lab.example/api/run/abc'),
    'ws://lab.example/api/run/abc',
  );
});

test('compile phase notifies the shell and nothing else in app.js was required', () => {
  const src = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  assert.match(src, /window\.app && typeof window\.app\.onPhase === 'function'/);
  assert.match(src, /window\.app\.onPhase\(next, detail\)/);
});
