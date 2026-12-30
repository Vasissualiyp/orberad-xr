// Headset look: state -> aura, glyph cells, ambient motion, picking priority, lite-mode switch. No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../src/orberad_xr/static/scene/look.js';

const near = (a, b, eps = 1e-9, msg) =>
  assert.ok(Math.abs(a - b) <= eps, `${msg || ''} ${a} vs ${b}`);

test('auraOf: the graph vocabulary in 3D, every state distinct where the graph is', () => {
  const m = (s) => K.auraOf(s).motion;
  assert.equal(m('working'), 'orbit');
  assert.equal(m('needs_permission'), 'ripple');
  assert.equal(m('waiting_input'), 'ripple');
  assert.equal(m('done'), 'breathe');
  assert.equal(m('idle'), 'breathe');
  assert.equal(m('background'), 'dash');
  assert.equal(m('limited'), 'still');
  assert.equal(m('error'), 'still');
  assert.equal(m('dead'), 'none');
  assert.equal(m('stale'), 'none');
  // needs you: amber for a question, red for a permission, with a ! / ? badge
  assert.equal(K.auraOf('needs_permission').badge, '!');
  assert.equal(K.auraOf('waiting_input').badge, '?');
  assert.notEqual(K.auraOf('needs_permission').tone, K.auraOf('waiting_input').tone);
  assert.equal(K.auraOf('limited').badge, 'hourglass');
  assert.equal(K.auraOf('done').badge, 'check');
  // dead / stale are desaturated at 45 %; idle is dim; unknown states read as idle
  assert.equal(K.auraOf('dead').opacity, 0.45);
  assert.equal(K.auraOf('stale').desat, 1);
  assert.ok(K.auraOf('idle').dim < 1);
  assert.equal(K.auraOf('nonsense').state, 'idle');
  // ids match the shader's table and are unique
  const ids = Object.keys(K.STATE_IDS).map((s) => K.auraOf(s).id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(K.auraOf('working').motionId, K.MOTION_IDS.orbit);
});

test('auraOf: reduced motion keeps the shape but stops the movement', () => {
  for (const s of ['working', 'needs_permission', 'done', 'background']) {
    assert.equal(K.auraOf(s).moving, true, s);
    const r = K.auraOf(s, { reduced: true });
    assert.equal(r.moving, false, s);
    assert.equal(r.motion, K.auraOf(s).motion, s);
  }
  assert.equal(K.auraOf('limited').moving, false);
});

test('glyph cells: one 4 x 4 atlas holds the harness symbols and the badges', () => {
  assert.ok(K.GLYPH_CELLS.length <= K.GLYPH_GRID * K.GLYPH_GRID);
  assert.equal(K.harnessCell('claude'), K.GLYPH_CELLS.indexOf('claude'));
  assert.equal(K.harnessCell('codex'), K.GLYPH_CELLS.indexOf('codex'));
  assert.equal(K.harnessCell('opencode'), K.GLYPH_CELLS.indexOf('opencode'));
  assert.equal(K.harnessCell('aider'), K.GLYPH_CELLS.indexOf('unknown'));
  for (const b of ['!', '?', 'check', 'hourglass', 'x']) assert.ok(K.glyphCell(b) >= 0, b);
  assert.deepEqual(K.cellRect(0), [0, 0.75, 0.25, 0.25]);
  assert.deepEqual(K.cellRect(5), [0.25, 0.5, 0.25, 0.25]);
});

test('phaseOf: stable per id, spread over 0..1', () => {
  assert.equal(K.phaseOf('h/a'), K.phaseOf('h/a'));
  assert.notEqual(K.phaseOf('h/a'), K.phaseOf('h/b'));
  const ps = Array.from({ length: 200 }, (_, i) => K.phaseOf('agent' + i));
  assert.ok(ps.every((p) => p >= 0 && p < 1));
  assert.ok(Math.max(...ps) - Math.min(...ps) > 0.8);
});

test('drift / bob: small (<= 2 cm, <= 0.8 cm), zero with reduced motion, and the GLSL carries the same numbers', () => {
  let mx = 0;
  for (let t = 0; t < 120; t += 0.37) {
    const d = K.drift(0.3, t);
    mx = Math.max(mx, Math.hypot(...d));
    assert.ok(Math.abs(K.bob(0.3, t)) <= 0.008 + 1e-12);
  }
  assert.ok(mx <= 0.025 && mx > 0.005, `${mx}`);
  assert.deepEqual(K.drift(0.3, 10, true), [0, 0, 0]);
  assert.equal(K.bob(0.3, 10, true), 0);
  for (const v of Object.values(K.DRIFT))
    assert.ok(K.DRIFT_GLSL.includes(Number(v).toFixed(4)), String(v));
  near(K.drift(0, 0)[0], 0);
});

test('raySphere: entry point, exit point from inside, miss, behind', () => {
  near(K.raySphere([0, 0, 0], [0, 0, -1], [0, 0, -2], 0.5), 1.5);
  near(K.raySphere([0, 0, -2], [0, 0, -1], [0, 0, -2], 0.5), 0.5); // inside: the far side
  assert.equal(K.raySphere([0, 0, 0], [0, 0, -1], [1, 0, -2], 0.5), null);
  assert.equal(K.raySphere([0, 0, 0], [0, 0, 1], [0, 0, -2], 0.5), null);
});

test('pickFleet: an orb inside a group shell wins over the shell; then crystals; then the nearest shell', () => {
  const groups = [
    { id: 'g', pos: [0, 1.5, -2], r: 0.5 },
    { id: 'far', pos: [0, 1.5, -4], r: 0.5 },
  ];
  const agents = [{ id: 'a', pos: [0.1, 1.5, -2.1], r: 0.06 }];
  const projects = [{ id: 'p', pos: [-0.2, 1.5, -2], r: 0.07 }];
  const o = [0, 1.5, 0];
  // straight at the orb: the agent, though the shell is hit first along the ray
  const toA = [0.1, 0, -2.1];
  assert.equal(K.pickFleet(o, toA, { agents, projects, groups }).id, 'a');
  // 3 cm beside a 6 cm orb at 2.1 m: still the agent (hit radius), the point is the orb's centre
  const hit = K.pickFleet(o, [0.13, 0, -2.1], { agents, projects, groups });
  assert.equal(hit.kind, 'agent');
  assert.deepEqual(hit.point, agents[0].pos);
  // at the crystal: the project
  assert.equal(K.pickFleet(o, [-0.2, 0, -2], { agents, projects, groups }).kind, 'project');
  // at the shell's empty part: the group, at its surface
  const g = K.pickFleet(o, [0, 0.35, -2], { agents, projects, groups });
  assert.equal(g.kind, 'group');
  assert.equal(g.id, 'g');
  near(Math.hypot(g.point[0], g.point[1] - 1.5, g.point[2] + 2), 0.5, 1e-6);
  // a small orb gets at least the minimum hit radius (4.5 cm)
  const tiny = [{ id: 't', pos: [0, 1.5, -1.5], r: 0.01 }];
  assert.equal(K.pickFleet(o, [0.04, 0, -1.5], { agents: tiny }).id, 't');
  assert.equal(K.pickFleet(o, [0.3, 0, -1.5], { agents: tiny }), null);
  // nothing in the way
  assert.equal(K.pickFleet(o, [0, 0, 1], { agents, projects, groups }), null);
  // two orbs along a line: the one nearer the ray's axis, then the nearer one
  const two = [
    { id: 'near', pos: [0, 1.5, -1], r: 0.05 },
    { id: 'back', pos: [0, 1.5, -2], r: 0.05 },
  ];
  assert.equal(K.pickFleet(o, [0, 0, -1], { agents: two }).id, 'near');
});

test('createLite: p95 above 16.5 ms for 3 s turns lite on (once, sticky); short spikes and fast frames do not', () => {
  const run = (dtOf, seconds, lite = K.createLite()) => {
    let t = 0,
      changed = 0,
      state = false;
    while (t < seconds * 1000) {
      const dt = dtOf(t);
      t += dt;
      const r = lite.feed(dt, t);
      if (r.changed) changed++;
      state = r.lite;
    }
    return { state, changed, lite };
  };
  assert.equal(run(() => 11, 10).state, false);
  // a 2 s slow patch then fast again: not long enough
  assert.equal(run((t) => (t > 2000 && t < 4000 ? 25 : 11), 10).state, false);
  // slow for good: on after ~3 s, reported once
  const slow = run(() => 24, 10);
  assert.equal(slow.state, true);
  assert.equal(slow.changed, 1);
  // and it stays on when frames recover
  const after = run(() => 8, 3, slow.lite);
  assert.equal(after.state, true);
  // the time it takes: not before 3 s of slow frames
  const early = run(() => 24, 2.9);
  assert.equal(early.state, false);
  // bad samples are ignored
  const l = K.createLite();
  assert.equal(l.feed(-5, 0).lite, false);
  assert.equal(l.feed(5000, 10).lite, false);
});

// ---- ray fixes and scaled bob ----------------------------------------------------------------

test('the ray origin inside an agent wins at t = 0; PICK off restores the old skip', () => {
  const origin = [0, 0, 0],
    dir = [0, 0, -1];
  const A = { id: 'A', pos: [0, 0, -0.02], r: 0.05 };
  const B = { id: 'B', pos: [0, 0, -1], r: 0.05 };
  const hit = K.pickFleet(origin, dir, { agents: [A, B] });
  assert.equal(hit.kind, 'agent');
  assert.equal(hit.id, 'A');
  assert.equal(hit.t, 0);
  const old = K.pickFleet(origin, dir, { agents: [A, B] }, {}, { nearFirst: 0, originIn: 0 });
  assert.equal(old.id, 'B', 'the old order skipped the agent the beam starts in');
});

test('the nearer entry point wins between an agent and a crystal; a tie goes to the agent', () => {
  const origin = [0, 0, 0],
    dir = [0, 0, -1];
  const crystal = { id: 'p', pos: [0, 0, -1], r: 0.05 };
  const farAgent = { id: 'a', pos: [0, 0, -1.5], r: 0.05 };
  assert.equal(K.pickFleet(origin, dir, { agents: [farAgent], projects: [crystal] }).id, 'p');
  assert.equal(
    K.pickFleet(
      origin,
      dir,
      { agents: [farAgent], projects: [crystal] },
      {},
      { nearFirst: 0, originIn: 0 },
    ).id,
    'a',
  );
  const nearAgent = { id: 'a', pos: [0, 0, -0.9], r: 0.05 };
  assert.equal(K.pickFleet(origin, dir, { agents: [nearAgent], projects: [crystal] }).id, 'a');
  // the same entry point: the agent wins
  const tieAgent = { id: 'a', pos: [0, 0, -1], r: 0.05 };
  assert.equal(K.pickFleet(origin, dir, { agents: [tieAgent], projects: [crystal] }).id, 'a');
});

test('bobScale grows the bob with the drawn scale up to the cap', () => {
  assert.equal(K.bobScale(4, 2, { bobK: 1 }), 2);
  assert.equal(K.bobScale(1.5, 2, { bobK: 1 }), 1.5);
  assert.equal(K.bobScale(4, 2, { bobK: 0 }), 1);
  assert.equal(K.bobScale(4, 2, { bobK: 0.5 }), 1.5);
});
