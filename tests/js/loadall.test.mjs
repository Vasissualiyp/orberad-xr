// Every browser module of the plugin loads in node: a missing import, a missing export or a name read
// before it exists fails here without a browser. The page's entry needs core's SDK and a document, so
// it loads last, with a stand-in for both, and is asked what it did with them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const STATIC = fileURLToPath(new URL('../../src/orberad_xr/static/', import.meta.url));
const ENTRY = ['page/main.js', 'xr.js'];
// `@orberad/sdk` as the import map of the page gives it: startPage records its call and runs `before`
const SDK = `export async function startPage(options) {
  globalThis.started.push(options);
  const defined = [];
  await options.before({ points: { define: (name) => defined.push(name), items: () => [] } });
  globalThis.defined = defined;
  return { session: null, failed: [] };
}`;
const HOOKS = `export async function resolve(specifier, context, next) {
  if (specifier === '@orberad/sdk')
    return { url: ${JSON.stringify('data:text/javascript,' + encodeURIComponent(SDK))}, shortCircuit: true };
  return next(specifier, context);
}`;

function fakeDocument() {
  const node = (tag) => ({
    tag,
    id: '',
    children: [],
    attrs: {},
    textContent: '',
    setAttribute(name, value) {
      this.attrs[name] = value;
      if (name === 'id') this.id = value;
    },
    append(...items) {
      this.children.push(...items);
    },
  });
  const app = node('div');
  const boot = { id: 'boot', textContent: '{"xr": null}' };
  const find = (n, id) => {
    if (n.id === id) return n;
    for (const c of n.children || []) {
      const found = find(c, id);
      if (found) return found;
    }
    return null;
  };
  return {
    app,
    createElement: node,
    getElementById: (id) => (id === 'app' ? app : id === 'boot' ? boot : find(app, id)),
  };
}

async function load(files, failed) {
  for (const f of files) {
    try {
      await import(pathToFileURL(path.join(STATIC, f)).href);
    } catch (e) {
      failed.push(f + ': ' + String(e && e.message).split('\n')[0]);
    }
  }
}

test('every module under static/ loads, and the entry builds the page and starts it', async () => {
  const files = readdirSync(STATIC, { recursive: true })
    .filter((f) => f.endsWith('.js'))
    .sort();
  for (const f of ENTRY) assert.ok(files.includes(f), f + ' is missing');
  const failed = [];
  await load(
    files.filter((f) => !ENTRY.includes(f)),
    failed,
  );
  register('data:text/javascript,' + encodeURIComponent(HOOKS));
  const doc = fakeDocument();
  globalThis.document = doc;
  globalThis.started = [];
  await load(['xr.js', 'page/main.js'], failed);
  assert.deepEqual(failed, []);
  await new Promise((r) => setTimeout(r, 50)); // main() is not awaited by the module

  assert.equal(globalThis.started.length, 1);
  assert.equal(globalThis.started[0].sse, false);
  assert.ok(globalThis.defined.includes('xr.room_kinds'));
  const [main, canvas, hint] = doc.app.children;
  assert.deepEqual(
    [main.id, canvas.id, canvas.hidden, hint.id],
    ['xr-start', 'xr-canvas', true, 'xr-hint'],
  );
  assert.deepEqual(
    main.children.map((c) => c.id || c.tag),
    ['h1', 'xr-probe', 'xr-layouts', 'xr-rooms', 'xr-buttons', 'xr-msg', 'xr-build'],
  );
  assert.equal(doc.getElementById('xr-msg').textContent, 'Not signed in');
  delete globalThis.document;

  const kit = await import(pathToFileURL(path.join(STATIC, 'xr.js')).href);
  for (const name of [
    'createPanel',
    'ui',
    'theme',
    'pgrab',
    'scale',
    'get',
    'post',
    'mark',
    'localToWorld',
    'spawnPlace',
    'collapseSpec',
    'bandSpec',
    'modeStyle',
    'adoptTable',
  ])
    assert.ok(kit[name], 'the kit lacks ' + name);
  assert.equal(typeof kit.ui.page, 'function');
});
