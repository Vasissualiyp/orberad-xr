// The gallery pages and fit cases of other plugins (the points xr.gallery and xr.fit_cases), with the sample kind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contribute, reset } from '../../src/orberad_xr/static/kernel/points.js';
import {
  PAGES,
  galleryPages,
  pluginFitCases,
} from '../../src/orberad_xr/static/debug/gallerypages.js';
import { measure } from './fitkit.mjs';
import { sample } from './samplekind.mjs';

const pages = () => galleryPages(undefined, { measure });
const textOf = (pg) => JSON.stringify(pg.spec);

test.afterEach(() => reset());

test('a page of a plugin follows the own pages and fits', () => {
  const s = sample();
  contribute('xr.gallery', s.gallery(), 'plantkit');
  const all = pages();
  assert.equal(all.length, PAGES.length + 1);
  const last = all.at(-1);
  assert.deepEqual([last.id, last.name, last.overflow], ['xr-gallery-plant', 'plant', false]);
  assert.ok(last.spec.buttons.some((b) => b.id === 'plant-water'));
});

test('a page that throws or answers no page says so, and the rest are drawn', async () => {
  for (const fault of ['throw', 'nonsense', 'slow']) {
    reset();
    const s = sample();
    s.fault = fault;
    contribute('xr.gallery', s.gallery(), 'plantkit');
    const all = pages();
    assert.equal(all.length, PAGES.length + 1, fault);
    assert.ok(textOf(all.at(-1)).includes('No page'), fault);
  }
  await new Promise((r) => setTimeout(r, 0)); // an unhandled rejection would fail the file
});

test('an item without a page, or with the name of an own page, is left out', () => {
  contribute('xr.gallery', { id: 'bare' }, 'plantkit');
  contribute('xr.gallery', { id: 'help', page: () => ({ sections: [] }) }, 'plantkit');
  assert.deepEqual(
    pages().map((p) => p.name),
    PAGES.map((p) => p[0]),
  );
});

test('fit cases of plugins: a spec case, a check case, and one that throws', () => {
  const s = sample();
  contribute('xr.fit_cases', s.fitCase(), 'plantkit');
  contribute('xr.fit_cases', { id: 'own', check: () => ['outside x'] }, 'plantkit');
  contribute(
    'xr.fit_cases',
    {
      id: 'broken',
      kind: 'gallery',
      w: 0.8,
      h: 0.8,
      spec: () => {
        throw new Error('no spec');
      },
    },
    'plantkit',
  );
  assert.deepEqual(pluginFitCases(measure), [
    { id: 'plant-page', problems: [] },
    { id: 'own', problems: ['outside x'] },
    { id: 'broken', problems: ['threw: no spec'] },
  ]);
});
