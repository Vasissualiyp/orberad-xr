// previewSlices (the GPU preview of a zoom gesture) matches today's showTiles numbers at r = 1 and scales as written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { previewSlices, ZOOMC } from '../../src/orberad_xr/static/ui/zoom.js';

const TILE = 512;
const H = 1000,
  w = 0.9,
  h = 0.62;

// The old showTiles numbers (r = 1) written out independently: vertical tile crops, quad scales and y positions.
function oldSlices({ contentH, pos, viewTop, viewH }) {
  const vTop = contentH - viewH - pos,
    vBot = vTop + viewH;
  const first = Math.max(0, Math.floor(vTop / TILE)),
    last = Math.floor((vBot - 1e-6) / TILE);
  const out = [];
  for (let i = first; i <= last; i++) {
    if ((i + 1) * TILE <= 0 || i * TILE >= Math.max(contentH, 1)) continue;
    const a = Math.max(vTop, i * TILE),
      b = Math.min(vBot, (i + 1) * TILE);
    if (b <= a) continue;
    out.push({
      i,
      a,
      b,
      repeatX: 1,
      repeatY: (b - a) / TILE,
      offsetX: 0,
      offsetY: 1 - (b - i * TILE) / TILE,
      sx: w,
      sy: ((b - a) / H) * h,
      x: 0,
      y: (0.5 - (viewTop + (a - vTop) + (b - a) / 2) / H) * h,
    });
  }
  return out;
}

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test("r = 1 equals today's showTiles numbers for a short, a one-tile and a long scrolled content", () => {
  const cases = [
    { name: 'short', contentH: 300, pos: 0, viewTop: 104, viewH: 600 },
    { name: 'exactly one tile', contentH: 512, pos: 0, viewTop: 104, viewH: 600 },
    { name: 'long scrolled', contentH: 4200, pos: 1300, viewTop: 104, viewH: 600 },
  ];
  for (const c of cases) {
    const got = previewSlices({
      contentH: c.contentH,
      pos: c.pos,
      viewTop: c.viewTop,
      viewH: c.viewH,
      H,
      w,
      h,
      TILE,
      r: 1,
    });
    const want = oldSlices(c);
    assert.equal(got.length, want.length, c.name);
    for (let k = 0; k < want.length; k++) {
      const g = got[k],
        e = want[k];
      assert.equal(g.i, e.i, c.name + ' tile');
      for (const f of ['a', 'b', 'repeatX', 'repeatY', 'offsetY', 'sx', 'sy', 'x', 'y'])
        assert.ok(near(g[f], e[f]), `${c.name} ${f}: ${g[f]} vs ${e[f]}`);
    }
  }
});

test('r = 2 shows half the content units at the same height, crops the right edge horizontally', () => {
  const contentH = 4200,
    pos = 1300,
    viewTop = 104,
    viewH = 600,
    r = 2;
  const slices = previewSlices({ contentH, pos, viewTop, viewH, H, w, h, TILE, r });
  const vBot = contentH - pos,
    vTop = vBot - viewH / r;
  const sum = slices.reduce((s, x) => s + (x.b - x.a), 0);
  assert.ok(near(sum, viewH / r), `${sum} vs ${viewH / r}`);
  assert.ok(near(slices[0].a, vTop) && near(slices[slices.length - 1].b, vBot));
  for (const s of slices) {
    assert.equal(s.repeatX, 1 / r);
    assert.equal(s.sx, w);
    assert.equal(s.x, 0);
    // a slice spanning the full view occupies half the panel height at r = 2
    assert.ok(near(s.sy, (((s.b - s.a) * r) / H) * h));
  }
});

test('r = 0.5 has sx = w / 2, left aligned and covers 2x the content', () => {
  const contentH = 4200,
    pos = 1300,
    viewTop = 104,
    viewH = 600,
    r = 0.5;
  const slices = previewSlices({ contentH, pos, viewTop, viewH, H, w, h, TILE, r });
  const sum = slices.reduce((s, x) => s + (x.b - x.a), 0);
  assert.ok(near(sum, viewH / r), `${sum} vs ${viewH / r}`);
  for (const s of slices) {
    assert.equal(s.sx, w / 2);
    assert.equal(s.x, -w / 2 + (w * r) / 2);
    assert.equal(s.repeatX, 1);
  }
});

test('slices cover [vTop, vBot] without gaps and overlap tile boundaries', () => {
  const contentH = 5000,
    pos = 700,
    viewTop = 104,
    viewH = 600;
  for (const r of [0.25, 0.5, 1, 1.5, 4]) {
    const slices = previewSlices({ contentH, pos, viewTop, viewH, H, w, h, TILE, r });
    const vBot = contentH - pos,
      vTop = vBot - viewH / r;
    assert.ok(slices.length >= 1, 'r ' + r);
    assert.ok(near(slices[0].a, vTop), `top r=${r}`);
    assert.ok(near(slices[slices.length - 1].b, vBot), `bottom r=${r}`);
    for (let k = 1; k < slices.length; k++)
      assert.ok(near(slices[k].a, slices[k - 1].b), `gap r=${r} at ${k}`);
  }
});

test('r is clamped to [0.25, 4] and empty content gives no slices', () => {
  const base = { contentH: 3000, pos: 600, viewTop: 104, viewH: 600, H, w, h, TILE };
  assert.deepEqual(previewSlices({ ...base, r: 0.01 }), previewSlices({ ...base, r: 0.25 }));
  assert.deepEqual(previewSlices({ ...base, r: 99 }), previewSlices({ ...base, r: 4 }));
  assert.deepEqual(previewSlices({ ...base, contentH: 0, r: 1 }), []);
});

test('ZOOMC has the preview switch and the commit delay', () => {
  assert.equal(ZOOMC.preview, 1);
  assert.equal(ZOOMC.commitMs, 250);
});
