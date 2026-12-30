// a shown panel turns about the head until it overlaps no open window
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../src/orberad_xr/static/ui/spawn.js';

const head = [0, 1.6, 0];
// atHead(head, yawDeg, dist, dy): + yaw = to the LEFT (the menu's 35 degrees left)
const at = (yawDeg, dist, dy, w = 0.8, h = 0.6) => {
  const a = (yawDeg * Math.PI) / 180;
  return { pos: [-dist * Math.sin(a), head[1] + dy, -dist * Math.cos(a)], w, h };
};

test('a mode palette spawned at the menu spot is turned clear of it, same distance and height', () => {
  const menu = at(35, 0.9, -0.2);
  const box = at(30, 1.0, -0.18);
  assert.ok(
    S.overlaps(S.angularBox(head, box), S.angularBox(head, menu)),
    'the reported case overlaps',
  );
  const r = S.clearTurn(head, box, [menu]);
  assert.notEqual(r.turn, 0);
  assert.deepEqual(r.hits, [0]);
  const moved = { ...box, pos: r.pos };
  assert.ok(!S.overlaps(S.angularBox(head, moved), S.angularBox(head, menu)));
  assert.ok(
    Math.abs(Math.hypot(r.pos[0], r.pos[2]) - Math.hypot(box.pos[0], box.pos[2])) < 1e-9,
    'same distance',
  );
  assert.equal(r.pos[1], box.pos[1], 'same height');
  // the palette sat to the right of the menu's centre (30 < 35 degrees left): it goes further right
  assert.ok(r.turn > 0);
  assert.ok((r.turn * 180) / Math.PI < 80, 'a small turn');
});

test('the Room page straight ahead and the menu 35 degrees left overlap (0.8 m wide each); the page moves right', () => {
  const menu = at(35, 0.9, -0.2);
  const room = at(0, 1.0, -0.18);
  const r = S.clearTurn(head, room, [menu]);
  assert.ok(r.turn > 0);
  assert.ok(!S.overlaps(S.angularBox(head, { ...room, pos: r.pos }), S.angularBox(head, menu)));
});

test('a clear spot stays exactly; several windows are all avoided; nothing clear within the limit stays', () => {
  const a = at(-60, 1.0, 0);
  assert.deepEqual(S.clearTurn(head, at(40, 1.0, 0), [a]), {
    turn: 0,
    pos: at(40, 1.0, 0).pos,
    hits: [],
  });
  const wins = [at(35, 0.9, -0.2), at(-5, 1.0, -0.2), at(-45, 1.0, -0.2)];
  const r = S.clearTurn(head, at(30, 1.0, -0.18), wins);
  for (const w of wins)
    assert.ok(
      !S.overlaps(S.angularBox(head, { ...at(30, 1, -0.18), pos: r.pos }), S.angularBox(head, w)),
    );
  const ring = Array.from({ length: 12 }, (_, i) => at(i * 30, 1.0, -0.18, 1.2));
  const s = S.clearTurn(head, at(10, 1.0, -0.18), ring, { maxDeg: 60 });
  assert.equal(s.turn, 0);
  assert.ok(s.hits.length > 0);
});

test('a window above or below does not count; turnRot keeps the panel facing the user', () => {
  assert.equal(
    S.clearTurn(head, at(30, 1.0, -0.18, 0.8, 0.3), [at(30, 1.0, 0.6, 0.8, 0.3)]).turn,
    0,
  );
  // atHead's rot for yaw a is qYaw(a); turning the place by t to the right gives the rot of yaw a - t
  const a = (30 * Math.PI) / 180,
    t = 0.4;
  const q = S.turnRot(S.qYaw(a), t),
    e = S.qYaw(a - t);
  for (let i = 0; i < 4; i++) assert.ok(Math.abs(q[i] - e[i]) < 1e-12);
  const p = S.turnAbout(head, at(30, 1.0, 0).pos, t);
  const back = at(((a - t) * 180) / Math.PI, 1.0, 0).pos;
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(p[i] - back[i]) < 1e-9);
});
