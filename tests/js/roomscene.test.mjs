// Headset mode: the room geometry builders return plain vertex arrays; node:test, no WebGL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILD } from '../../src/orberad_xr/static/rooms/shapes.js';
import { createRoomLayer } from '../../src/orberad_xr/static/rooms/layer.js';

const near = (a, b, eps = 1e-6, msg = '') =>
  assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);

function bounds(arr) {
  assert.equal(arr.length % 3, 0);
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < arr.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = arr[i + k];
      assert.ok(Number.isFinite(v), `finite vertex ${i + k}`);
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

function nearArr(a, b, eps = 1e-6, msg = '') {
  assert.equal(a.length, b.length, msg);
  for (let i = 0; i < a.length; i++) near(a[i], b[i], eps, `${msg}[${i}]`);
}

function segments(lines) {
  assert.equal(lines.length % 6, 0);
  const out = [];
  for (let i = 0; i < lines.length; i += 6) {
    out.push({
      a: [lines[i], lines[i + 1], lines[i + 2]],
      b: [lines[i + 3], lines[i + 4], lines[i + 5]],
      len: Math.hypot(
        lines[i + 3] - lines[i],
        lines[i + 4] - lines[i + 1],
        lines[i + 5] - lines[i + 2],
      ),
    });
  }
  return out;
}

function checkShape(kind, r) {
  assert.ok(r && typeof r === 'object', `${kind} returns an object`);
  assert.ok(Array.isArray(r.positions), `${kind}.positions is an array`);
  assert.equal(r.positions.length % 9, 0, `${kind}.positions is a triangle list`);
  assert.ok(r.lines === undefined || Array.isArray(r.lines), `${kind}.lines is an array or absent`);
  const lines = r.lines || [];
  assert.equal(lines.length % 6, 0, `${kind}.lines is a segment pair list`);
  assert.ok(
    r.indices === undefined || Array.isArray(r.indices),
    `${kind}.indices is an array or absent`,
  );
  if (r.positions.length) bounds(r.positions);
  if (lines.length) bounds(lines);
}

test('BUILD exports the six kinds and createRoomLayer is a function', () => {
  assert.deepEqual(Object.keys(BUILD).sort(), ['axes', 'cube', 'grid', 'pillar', 'pin', 'ruler']);
  for (const k of Object.keys(BUILD)) {
    assert.equal(typeof BUILD[k], 'function', k);
    checkShape(k, BUILD[k]());
    assert.deepEqual(BUILD[k](), BUILD[k]({}), `${k} is deterministic`);
  }
  assert.equal(typeof createRoomLayer, 'function');
});

test('triangle budget: 48 of every kind stays under 20 k triangles and plain arrays are finite', () => {
  for (const k of Object.keys(BUILD)) {
    const r = BUILD[k]();
    const tris = r.positions.length / 9;
    assert.ok(tris * 48 <= 20000, `${k}: ${tris * 48} triangles for 48 objects`);
  }
});

test('cube: 0.10 m box from the origin corner with solid edges and 1 cm / 5 cm ticks', () => {
  const r = BUILD.cube();
  nearArr(bounds(r.positions).min, [0, 0, 0]);
  nearArr(bounds(r.positions).max, [0.1, 0.1, 0.1]);
  assert.equal(r.positions.length / 9, 12);
  const segs = segments(r.lines);
  const edges = segs.filter((s) => Math.abs(s.len - 0.1) < 1e-6);
  const longTicks = segs.filter((s) => Math.abs(s.len - 0.01) < 1e-6);
  const shortTicks = segs.filter((s) => Math.abs(s.len - 0.005) < 1e-6);
  assert.equal(edges.length, 12);
  assert.equal(longTicks.length, 12);
  assert.equal(shortTicks.length, 96);
  assert.equal(segs.length, 120);
  const lb = bounds(r.lines);
  assert.ok(lb.min[0] >= -1e-9 && lb.min[1] >= -1e-9 && lb.min[2] >= -1e-9);
  assert.ok(lb.max[0] <= 0.1 + 1e-9 && lb.max[1] <= 0.1 + 1e-9 && lb.max[2] <= 0.1 + 1e-9);
});

test('axes: 0.30 m arrows on +x/+y/+z, origin sphere, no lines', () => {
  const r = BUILD.axes();
  assert.equal((r.lines || []).length, 0);
  const b = bounds(r.positions);
  nearArr(b.min, [-0.012, -0.012, -0.012], 1e-6);
  nearArr(b.max, [0.3, 0.3, 0.3], 1e-6);
  let originVerts = 0;
  for (let i = 0; i < r.positions.length; i += 3) {
    if (Math.hypot(r.positions[i], r.positions[i + 1], r.positions[i + 2]) <= 0.0101) originVerts++;
  }
  assert.ok(originVerts > 0, 'origin sphere vertices present');
});

test('ruler: 1.00 m x 3 cm x 5 mm bar, cm / 5 cm ticks, origin at the 0 end', () => {
  const r = BUILD.ruler();
  nearArr(bounds(r.positions).min, [0, 0, -0.015]);
  nearArr(bounds(r.positions).max, [1.0, 0.005, 0.015]);
  assert.equal(r.positions.length / 9, 12);
  const segs = segments(r.lines);
  assert.equal(segs.length, 99);
  const longTicks = segs.filter((s) => Math.abs(s.len - 0.01) < 1e-6);
  const shortTicks = segs.filter((s) => Math.abs(s.len - 0.005) < 1e-6);
  assert.equal(longTicks.length, 19);
  assert.equal(shortTicks.length, 80);
  for (const s of segs) {
    near(s.a[1], 0.005);
    near(s.b[1], 0.005);
    assert.ok(s.a[0] >= 0.01 - 1e-9 && s.a[0] <= 0.99 + 1e-9);
    assert.ok(s.a[2] >= 0.005 - 1e-9 && s.a[2] <= 0.015 + 1e-9);
    assert.ok(s.b[2] >= 0.005 - 1e-9 && s.b[2] <= 0.015 + 1e-9);
  }
});

test('grid: disc radius 1 m on y = 0, 10 cm lines, 50 cm lines, centre cross', () => {
  const r = BUILD.grid();
  assert.equal(r.positions.length, 0);
  const segs = segments(r.lines);
  assert.equal(segs.length, 102);
  for (const s of segs) {
    near(s.a[1], 0);
    near(s.b[1], 0);
    assert.ok(Math.hypot(s.a[0], s.a[2]) <= 1 + 1e-9);
    assert.ok(Math.hypot(s.b[0], s.b[2]) <= 1 + 1e-9);
  }
  const hasSeg = (ax, az, bx, bz) =>
    segs.some(
      (s) =>
        Math.abs(s.a[0] - ax) < 1e-9 &&
        Math.abs(s.a[2] - az) < 1e-9 &&
        Math.abs(s.b[0] - bx) < 1e-9 &&
        Math.abs(s.b[2] - bz) < 1e-9,
    );
  assert.ok(hasSeg(0, -1, 0, 1), 'centre line x = 0');
  assert.ok(hasSeg(-1, 0, 1, 0), 'centre line z = 0');
  const half = Math.sqrt(0.75);
  assert.ok(hasSeg(0.5, -half, 0.5, half), '50 cm line x = 0.5');
  assert.ok(
    segs.some((s) => Math.abs(Math.hypot(s.a[0], s.a[2]) - 1) < 1e-9),
    'disc boundary at radius 1',
  );
});

test('pillar: 2.0 m x 4 cm square column from the floor, 20 bands of 10 cm', () => {
  const r = BUILD.pillar();
  nearArr(bounds(r.positions).min, [-0.02, 0, -0.02]);
  nearArr(bounds(r.positions).max, [0.02, 2.0, 0.02]);
  assert.equal((r.lines || []).length, 0);
  assert.equal(r.positions.length / 9, 240);
  const ys = new Set();
  for (let i = 1; i < r.positions.length; i += 3)
    ys.add(Math.round(r.positions[i] * 10000) / 10000);
  assert.equal(ys.size, 21);
  for (let k = 0; k <= 20; k++)
    assert.ok(ys.has(Math.round(k * 0.1 * 10000) / 10000), `y = ${k * 0.1}`);
});

test('pin: 1 cm sphere on a 15 cm stick whose lower end is the pinned point', () => {
  const r = BUILD.pin();
  assert.equal((r.lines || []).length, 0);
  const b = bounds(r.positions);
  nearArr(b.min, [-0.01, 0, -0.01]);
  nearArr(b.max, [0.01, 0.16, 0.01]);
  assert.ok(r.positions.length > 0);
  let lower = 0;
  for (let i = 0; i < r.positions.length; i += 3) if (Math.abs(r.positions[i + 1]) < 1e-9) lower++;
  assert.ok(lower > 0, 'stick starts at the pinned point y = 0');
});
