// Swimming inside an expanded sphere. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../src/orberad_xr/static/grab/swim.js';

const near = (a, b, eps = 1e-9, msg) =>
  assert.ok(Math.abs(a - b) <= eps, `${msg || ''} ${a} vs ${b}`);
const fin3 = (v) => v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));

test('1:1 follow: the hand moves +0.3 m over 10 frames, the centre moves +0.3 m', () => {
  const st = S.create();
  S.press(st, 'right', [0, 0, 0]);
  let centre = [0, 0, 0];
  let now = 0;
  for (let i = 1; i <= 10; i++) {
    now += 10;
    const r = S.step(st, {
      hands: { right: [0.03 * i, 0, 0] },
      centre,
      head: [0, 0, 0],
      R: 5,
      dt: 0.01,
      now,
    });
    centre = r.centre;
  }
  near(centre[0], 0.3, 1e-9);
  near(centre[1], 0, 1e-12);
  near(centre[2], 0, 1e-12);
});

test('two hands moving +0.1 and +0.3 move the centre by the mean +0.2', () => {
  const st = S.create();
  S.press(st, 'left', [0, 0, 0]);
  S.press(st, 'right', [0, 0, 0]);
  let centre = [0, 0, 0];
  for (let i = 1; i <= 10; i++) {
    const r = S.step(st, {
      hands: { left: [0.01 * i, 0, 0], right: [0.03 * i, 0, 0] },
      centre,
      head: [0, 0, 0],
      R: 5,
      dt: 0.01,
      now: i * 10,
    });
    centre = r.centre;
  }
  near(centre[0], 0.2, 1e-9);
});

test('a 0.5 m one-frame jump is ignored, and the next frame measures from the new pose', () => {
  const st = S.create();
  S.press(st, 'right', [0, 0, 0]);
  let r = S.step(st, {
    hands: { right: [0.03, 0, 0] },
    centre: [0, 0, 0],
    head: [0, 0, 0],
    R: 5,
    dt: 0.01,
    now: 10,
  });
  near(r.centre[0], 0.03, 1e-9);
  r = S.step(st, {
    hands: { right: [0.53, 0, 0] },
    centre: r.centre,
    head: [0, 0, 0],
    R: 5,
    dt: 0.01,
    now: 20,
  });
  near(r.centre[0], 0.03, 1e-9, 'the jump adds nothing');
  r = S.step(st, {
    hands: { right: [0.55, 0, 0] },
    centre: r.centre,
    head: [0, 0, 0],
    R: 5,
    dt: 0.01,
    now: 30,
  });
  near(r.centre[0], 0.05, 1e-9, 'measured from the jumped pose');
});

test('yGain 0 kills the vertical part of a stroke', () => {
  const keep = S.SWIM.yGain;
  try {
    S.SWIM.yGain = 0;
    const st = S.create();
    S.press(st, 'right', [0, 0, 0]);
    const r = S.step(st, {
      hands: { right: [0, 0.05, 0] },
      centre: [0, 0, 0],
      head: [0, 0, 0],
      R: 5,
      dt: 0.01,
      now: 10,
    });
    near(r.centre[1], 0, 1e-12);
  } finally {
    S.SWIM.yGain = keep;
  }
});

test('release after a 1 m/s stroke glides at ~1 m/s, decays to rest in under 2.5 s, and rest fires once', () => {
  const st = S.create();
  S.press(st, 'right', [0, 0, 0]);
  let centre = [0, 0, 0],
    now = 0,
    hand = [0, 0, 0];
  for (let i = 0; i < 20; i++) {
    now += 16;
    hand = [hand[0] + 0.016, 0, 0]; // 1 m/s
    const r = S.step(st, {
      hands: { right: hand },
      centre,
      head: [0, 0, 0],
      R: 10,
      dt: 0.016,
      now,
    });
    centre = r.centre;
  }
  const rel = S.release(st, 'right', now);
  assert.equal(rel.glide, true);
  near(rel.v[0], 1, 0.05);
  let restCount = 0,
    elapsed = 0;
  for (let i = 0; i < 200 && (st.gliding || restCount === 0); i++) {
    const dt = 0.02;
    const r = S.step(st, {
      hands: {},
      centre,
      head: [0, 0, 0],
      R: 10,
      dt,
      now: now + (elapsed + dt) * 1000,
    });
    centre = r.centre;
    elapsed += dt;
    if (r.rest) restCount++;
    if (restCount > 0) {
      const r2 = S.step(st, {
        hands: {},
        centre,
        head: [0, 0, 0],
        R: 10,
        dt,
        now: now + (elapsed + dt) * 1000,
      });
      assert.equal(r2.rest, false, 'rest fires only once');
      break;
    }
  }
  assert.equal(restCount, 1);
  assert.ok(elapsed < 2.5, `rest after ${elapsed} s`);
  assert.equal(st.gliding, false);
  assert.deepEqual(st.v, [0, 0, 0]);
});

test('vMax caps the glide speed', () => {
  const st = S.create();
  S.press(st, 'right', [0, 0, 0]);
  let centre = [0, 0, 0],
    now = 0,
    hand = [0, 0, 0];
  for (let i = 0; i < 20; i++) {
    now += 10;
    hand = [hand[0] + 0.04, 0, 0]; // 4 m/s, under maxStep per frame
    const r = S.step(st, { hands: { right: hand }, centre, head: [0, 0, 0], R: 10, dt: 0.01, now });
    centre = r.centre;
  }
  const rel = S.release(st, 'right', now);
  assert.equal(rel.glide, true);
  near(Math.hypot(...rel.v), S.SWIM.vMax, 1e-6);
});

test('a new press during a glide zeroes the velocity and stops the glide', () => {
  const st = S.create();
  st.gliding = true;
  st.v = [1, 0, 0];
  st.samples = [
    { t: 0, c: [0, 0, 0] },
    { t: 100, c: [0.1, 0, 0] },
  ];
  S.press(st, 'left', [0.2, 0, 0]);
  assert.deepEqual(st.v, [0, 0, 0]);
  assert.equal(st.gliding, false);
  const r = S.step(st, {
    hands: { left: [0.2, 0, 0] },
    centre: [0, 0, 0],
    head: [0, 0, 0],
    R: 5,
    dt: 0.016,
    now: 200,
  });
  assert.deepEqual(r.centre, [0, 0, 0]);
});

test('hard clamp keeps the head within insideMax * R for a sustained outward stroke', () => {
  const st = S.create();
  S.press(st, 'right', [0, 0, 0]);
  let centre = [0, 0, 0],
    now = 0,
    hand = [0, 0, 0],
    sawWall = false;
  for (let i = 0; i < 40; i++) {
    now += 10;
    hand = [0, 0, hand[2] + 0.05];
    const r = S.step(st, { hands: { right: hand }, centre, head: [0, 0, 0], R: 1, dt: 0.01, now });
    centre = r.centre;
    assert.ok(Math.hypot(...centre) <= 0.9 + 1e-9, `head distance ${Math.hypot(...centre)}`);
    if (r.wall) sawWall = true;
  }
  assert.ok(sawWall);
});

test('soft wall reduces the outward glide but not the inward one', () => {
  const mk = (v) => {
    const st = S.create();
    st.gliding = true;
    st.v = v.slice();
    return st;
  };
  // head at -x: centre moving +x is outward (away from the head)
  const out = mk([1, 0, 0]);
  const rOut = S.step(out, {
    hands: {},
    centre: [0, 0, 0],
    head: [-0.8, 0, 0],
    R: 1,
    dt: 0.001,
    now: 10,
  });
  const decay = Math.exp(-S.SWIM.drag * 0.001);
  assert.ok(rOut.v[0] < decay * 0.99, `outward reduced: ${rOut.v[0]}`);
  // head at +x: centre moving +x is inward (towards the head)
  const inn = mk([1, 0, 0]);
  const rIn = S.step(inn, {
    hands: {},
    centre: [0, 0, 0],
    head: [0.8, 0, 0],
    R: 1,
    dt: 0.001,
    now: 10,
  });
  near(rIn.v[0], decay, 1e-6, 'inward unchanged');
});

test('secondGrip: simultaneous still hands zoom, moving or slow presses stroke, on 0 always zooms', () => {
  assert.equal(S.secondGrip({ firstAt: 1000, now: 1100, speeds: [0.1, 0.2] }), 'zoom');
  assert.equal(S.secondGrip({ firstAt: 1000, now: 1100, speeds: [0.1, 0.8] }), 'stroke');
  assert.equal(S.secondGrip({ firstAt: 1000, now: 1300, speeds: [0, 0] }), 'stroke');
  assert.equal(
    S.secondGrip({ firstAt: 1000, now: 1300, speeds: [0.8, 0.1] }, { ...S.SWIM, on: 0 }),
    'zoom',
  );
  assert.equal(S.secondGrip({ firstAt: 1000, now: 1100, speeds: [0.2, 0.34] }), 'zoom');
  assert.equal(S.secondGrip({ firstAt: 1000, now: 1100, speeds: [0.36, 0] }), 'stroke');
});

test('deterministic, and no NaN with empty samples or dt 0', () => {
  const run = () => {
    const st = S.create();
    S.press(st, 'right', [0, 0, 0]);
    let centre = [0, 0, 0];
    const out = [];
    for (let i = 1; i <= 5; i++) {
      const r = S.step(st, {
        hands: { right: [0.02 * i, 0, 0] },
        centre,
        head: [0, 0, 0],
        R: 2,
        dt: 0.01,
        now: i * 10,
      });
      centre = r.centre;
      out.push(r);
    }
    out.push(S.release(st, 'right', 50));
    return out;
  };
  assert.deepEqual(run(), run());
  assert.deepEqual(S.fitVelocity([], 100), [0, 0, 0]);
  assert.deepEqual(S.fitVelocity([{ t: 100, c: [0, 0, 0] }], 100), [0, 0, 0]);
  const st = S.create();
  const r = S.step(st, { hands: {}, centre: [0, 0, 0], head: [0, 0, 0], R: 1, dt: 0, now: 0 });
  assert.ok(fin3(r.centre) && fin3(r.v) && Number.isFinite(r.speed));
  assert.equal(r.rest, false);
  assert.equal(r.wall, false);
  const rel = S.release(st, 'right', 0);
  assert.deepEqual(rel, { glide: false, v: [0, 0, 0] });
});

test('vignetteOf: 0 by default, scales past vigFrom to vMax', () => {
  assert.equal(S.vignetteOf(1.5), 0);
  const P = { ...S.SWIM, vignette: 0.8 };
  assert.equal(S.vignetteOf(0.5, P), 0);
  near(S.vignetteOf(1.3, P), 0.4, 1e-9); // (1.3 - 0.6) / (2.0 - 0.6) = 0.5
  near(S.vignetteOf(9, P), 0.8, 1e-9);
});
