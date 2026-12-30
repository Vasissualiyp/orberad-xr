// The registry test of the fit contract. Every module of the page that creates a panel (`createPanel(`) or paints
// its own text (`getContext('2d')` + `fillText(`) must `export const FIT_CASES` (the worst strings of its pages, checked below with the real
// layout + audit); a module that cannot yet is listed in PENDING or EXEMPT with a reason. A source scan, like panelsize.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../src/orberad_xr/static/ui/theme.js';
import { checkCase } from './fitkit.mjs';
import { groups, groupSource, importGroup } from './groups.mjs';

const FILES_OF = groups();
const sources = new Map([...FILES_OF].map(([name, files]) => [name, groupSource(files)]));

export const EXEMPT = {
  panel:
    'the painter itself: everything it draws is laid out and fitted by ui.layout (tests/js/ui.test.mjs) and audited per panel',
};
// modules that still lack their FIT_CASES: none
export const PENDING = new Set([]);

const makesPanel = (src) => /(?<!function )(?<![\w.])createPanel\(/.test(src);
const paintsText = (src) => /getContext\('2d'\)/.test(src) && /fillText\(/.test(src);
const hasCases = (src) => /export const FIT_CASES\b/.test(src);

test('registry: every module that creates a panel or paints text exports FIT_CASES (or is EXEMPT with a reason / PENDING)', () => {
  const found = [...sources]
    .filter(([, src]) => makesPanel(src) || paintsText(src))
    .map(([f]) => f);
  assert.ok(found.length >= 10, 'the scan found the panel modules: ' + found);
  for (const f of found) {
    if (EXEMPT[f]) continue;
    assert.ok(
      hasCases(sources.get(f)) || PENDING.has(f),
      `${f} creates panels or paints text but has no FIT_CASES: export const FIT_CASES or add it to PENDING`,
    );
  }
  for (const f of PENDING)
    assert.ok(
      found.includes(f),
      `${f} is in PENDING but no longer creates a panel or paints text: remove it`,
    );
  for (const [f, why] of Object.entries(EXEMPT)) {
    assert.ok(sources.has(f), f);
    assert.ok(why.length > 15, f + ' needs a reason');
    assert.ok(!PENDING.has(f));
  }
});

test('every module with FIT_CASES: well-formed cases that give no problems', async () => {
  for (const [f, src] of sources) {
    if (!hasCases(src)) continue;
    const mod = await importGroup(FILES_OF.get(f));
    assert.ok(
      Array.isArray(mod.FIT_CASES) && mod.FIT_CASES.length,
      f + ' FIT_CASES is a non-empty array',
    );
    const ids = new Set();
    for (const c of mod.FIT_CASES) {
      assert.ok(c.id && !ids.has(c.id), f + ' case id ' + c.id);
      ids.add(c.id);
      assert.ok(
        T.GEOM[c.kind] || c.defaultGeom,
        `${f}/${c.id}: kind "${c.kind}" is not in GEOM (add a row, or set defaultGeom: true with a comment)`,
      );
      assert.ok(
        typeof c.spec === 'function' || typeof c.check === 'function',
        `${f}/${c.id} needs spec() or check()`,
      );
      assert.deepEqual(checkCase(c), [], `${f}/${c.id}`);
    }
  }
});

test('checkCase: a synthetic spec case and a check case report problems the way audit does', () => {
  const good = {
    id: 'g',
    kind: 'menu',
    w: 0.8,
    h: 0.78,
    spec: () => ({
      title: 'ok',
      rows: [],
      buttons: [{ id: 'a', label: 'Fine', x: 32, y: 600, w: 300, h: 72 }],
    }),
  };
  assert.deepEqual(checkCase(good), []);
  const bad = {
    id: 'b',
    kind: 'menu',
    w: 0.8,
    h: 0.78,
    spec: () => ({
      title: 'x',
      rows: [],
      buttons: [{ id: 'a', label: 'W'.repeat(60), x: 32, y: 600, w: 150, h: 72 }],
    }),
  };
  assert.ok(checkCase(bad).some((p) => /^cut/.test(p)));
  assert.deepEqual(checkCase({ id: 'c', kind: 'menu', check: () => ['outside x'] }), ['outside x']);
});

test('the scan itself: the definition and imports of createPanel do not count, calls do', () => {
  assert.equal(makesPanel('export function createPanel({ id }) {}'), false);
  assert.equal(makesPanel('import { createPanel } from "./panel.js";'), false);
  assert.equal(makesPanel('const panel = createPanel({ id });'), true);
  assert.equal(makesPanel('other.createPanel({})'), false);
  assert.equal(paintsText("const c = el.getContext('2d'); c.fillText('x', 0, 0);"), true);
});

// every case also fits when its panel is zoomed out to the minimum (panel.zoomMin 0.5: more text) and, where its kind allows a
// zoom in (zoom.KIND_MAX), at the kind's largest. Kinds that are not resizable pages (toast, tag, hello, exit, the 20 s hints) never zoom.
import { ZOOMC, maxFor, KIND_MAX } from '../../src/orberad_xr/static/ui/zoom.js';
import { KINDS } from '../../src/orberad_xr/static/ui/panelsize.js';
test('every FIT_CASE passes zoomed out (0.5, 0.75) and at the largest zoom its kind allows', async () => {
  const bad = [];
  for (const [f, src] of sources) {
    if (!hasCases(src)) continue;
    const mod = await importGroup(FILES_OF.get(f));
    for (const c of mod.FIT_CASES) {
      const top = KINDS[c.kind] && c.kind !== 'room-prompt' ? maxFor(c.kind) : 1;
      const zooms = [ZOOMC.min, 0.75, 1, ...(top > 1 ? [Math.min(top, 1.05), top] : [])];
      for (const zoom of zooms) {
        const p = checkCase(c, { zoom });
        if (p.length) bad.push(`${f}/${c.id} @${zoom}: ${p.slice(0, 3).join(' | ')}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});
test('KIND_MAX only names resizable kinds and stays within the tuning range', () => {
  for (const [k, v] of Object.entries(KIND_MAX)) {
    assert.ok(KINDS[k], k);
    assert.ok(v >= 1 && v <= 3, k);
  }
});
