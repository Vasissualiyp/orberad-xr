// the glyph billboard on an orb's face is never hidden by its own orb (eye-facing quad), the old view-plane quad was,
// and the camera near plane lets an agent a few centimetres from the eye be drawn
import test from 'node:test';
import assert from 'node:assert/strict';
import * as bill from '../../src/orberad_xr/static/math/bill.js';

const R = 0.14,
  c = [0, 1.6, -0.5];
// the harness glyph of the scene: oz 1.02 r, size 1.3 r (k = 1 here: r is the drawn radius); the state badge: (0.85, 0.9, 1.1) r, 0.85 r
const GLYPH = { ox: 0, oy: 0, oz: 1.02 * R, size: 1.3 * R };
const BADGE = { ox: 0.85 * R, oy: 0.9 * R, oz: 1.1 * R, size: 0.85 * R };
// the eye at distance d from the orb centre, the view axis turned `off` degrees away from the orb (the orb sits off centre in view)
function view(d, offDeg, elevDeg = 0) {
  const a = (offDeg * Math.PI) / 180,
    e = (elevDeg * Math.PI) / 180;
  const eye = [c[0] - d * Math.sin(a), c[1] - d * Math.sin(e), c[2] + d * Math.cos(a)];
  // the camera looks straight ahead (-z), turned by nothing: the orb is `off` degrees to the right of the view axis
  return { eye, camRight: [1, 0, 0], camUp: [0, 1, 0], fwd: [0, 0, -1] };
}

test('the eye-facing glyph is never hidden by its orb: 5 cm to 3 m, up to 80 degrees off the view axis', () => {
  for (const d of [R + 0.05, R + 0.1, 0.3, 0.6, 1.2, 3])
    for (const off of [0, 20, 40, 60, 80])
      for (const elev of [-50, 0, 50])
        for (const q of [GLYPH, BADGE]) {
          const v = view(d, off, elev);
          const h = bill.hiddenShare({
            ...q,
            c,
            R,
            eye: v.eye,
            camRight: v.camRight,
            camUp: v.camUp,
            basis: 'eye',
          });
          assert.equal(h, 0, `d ${d} off ${off} elev ${elev}`);
        }
});

test('the old view-plane glyph sank into the orb close up and off centre (the reported missing symbol parts)', () => {
  let worst = 0;
  for (const d of [R + 0.05, 0.3, 0.6])
    for (const off of [40, 60]) {
      const v = view(d, off);
      worst = Math.max(
        worst,
        bill.hiddenShare({
          ...GLYPH,
          c,
          R,
          eye: v.eye,
          camRight: v.camRight,
          camUp: v.camUp,
          basis: 'view',
        }),
      );
    }
  assert.ok(worst > 0.1, `view-plane hidden share ${worst}`);
  // and a breathing orb (1 + 0.02) drawn over a glyph that did not breathe covered even a head-on symbol
  const v = view(0.6, 0);
  assert.ok(bill.hiddenShare({ ...GLYPH, c, R: R * 1.02 * 1.001, eye: v.eye, basis: 'eye' }) > 0);
  // with the breathing in the glyph's own scale (xrItemScaleB) it is in front again
  assert.equal(
    bill.hiddenShare({ ...GLYPH, k: 1.02, c, R: R * 1.02, eye: v.eye, basis: 'eye' }),
    0,
  );
});

test('the eye basis is orthonormal, faces the eye and stays upright; looking straight down it falls back to camRight', () => {
  const t = [0.3, 0.2, 0.93],
    l = Math.hypot(...t),
    toCam = t.map((x) => x / l);
  const { r, u } = bill.eyeBasis(toCam);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  assert.ok(
    Math.abs(dot(r, toCam)) < 1e-9 && Math.abs(dot(u, toCam)) < 1e-9 && Math.abs(dot(r, u)) < 1e-9,
  );
  assert.ok(Math.abs(Math.hypot(...r) - 1) < 1e-9 && Math.abs(Math.hypot(...u) - 1) < 1e-9);
  assert.ok(u[1] > 0.9, 'upright');
  const down = bill.eyeBasis([0, 1, 0]);
  assert.deepEqual(
    down.r.map((x) => Math.round(x * 1e9) / 1e9),
    [1, 0, 0],
  );
});

test('the near plane: an orb surface 5 cm from the eye is in front of it (the old 0.05 m plane clipped it)', () => {
  const eye = [0, 1.6, 0],
    fwd = [0, 0, -1];
  const p = [0, 1.6, -0.05];
  assert.ok(!bill.nearClipped(eye, fwd, p));
  assert.ok(bill.nearClipped(eye, fwd, [0, 1.6, -0.045], 0.05));
  assert.ok(bill.NEAR_M <= 0.02 && bill.FAR_M <= 100);
  // depth resolution with a 24-bit buffer at 5 m stays far below the 2 % glyph offset of a 2.8 mm (capped orb) gap
  const step = (5 * 5) / (bill.NEAR_M * 2 ** 24);
  assert.ok(step < 1e-4, `${step}`);
});
