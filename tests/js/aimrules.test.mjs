// the wiring rules in the pure modules: the trigger rule table, the rigid trigger carry
// the converted hover's centre, project heads and drops through the drawn transform.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as I from '../../src/orberad_xr/static/input/input.js';
import {
  triggerRule,
  isPureHand,
  grabTarget,
  localOffset,
} from '../../src/orberad_xr/static/input/rules.js';
import { yawQuat, yawOf } from '../../src/orberad_xr/static/math/geom.js';
import { sceneModel, dropAction } from '../../src/orberad_xr/static/fleet/model.js';
import { LAYOUT3D } from '../../src/orberad_xr/static/kernel/dims.js';
import { drawnModel } from '../../src/orberad_xr/static/fleet/layout.js';
import { qmul, qrot, qinv } from '../../src/orberad_xr/static/math/near.js';

const near = (a, b, eps = 1e-3, msg = '') =>
  assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);
const nearArr = (a, b, eps = 1e-3, msg = '') => {
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) near(a[i], b[i], eps, msg + '[' + i + ']');
};
const HEAD = { pos: [0, 1.6, 0], yaw: 0 };
const AIMS = ['ray', 'gravity', 'alyx'];
const ctxOf = (aim) => ({ head: HEAD, aim, holdDrag: aim === 'ray', triggerDrag: aim !== 'ray' });
const rayAt = (dx) => ({
  origin: [0, 1.4, 0],
  dir: [dx, 0, -1].map((v, _, a) => v / Math.hypot(...a)),
});
const CENTRE = [0, 1.05, -2.2];

// the hit kinds the input machine sees: in the user space (agents, crystals, masters, the sphere) and far (only the sphere)
const HITS = {
  agent: () => ({
    kind: 'agent',
    id: 'h/a',
    point: [0, 1.05, -2.2],
    dist: 2.1,
    center: [0, 1.05, -2.2],
  }),
  master: () => ({
    kind: 'agent',
    id: 'h/m',
    point: [0, 1.05, -2.2],
    dist: 2.1,
    center: [0, 1.05, -2.2],
  }),
  project: () => ({
    kind: 'project',
    id: 'p-1',
    point: [0.1, 1.05, -2.2],
    dist: 2.2,
    center: [0.1, 1.05, -2.2],
  }),
  group: (near) => ({
    kind: 'group',
    id: 'g-1',
    point: [0, 1.05, -2.2],
    dist: 2.2,
    center: CENTRE.slice(),
    near,
  }),
  none: () => ({ kind: 'none', id: null, point: null, dist: Infinity }),
};
const hoverEv = (st, hit, ray, now, ctx, pose) =>
  I.step(st, { t: 'hover', hand: 'right', hit, ray, now, ...(pose ? { pose } : {}) }, ctx);

// ---- the trigger's one rule table, through input.step -------------------------------------------------------------
test('aim x place x hit x gesture: the trigger never starts an agent move, every click and hold follows rules.triggerRule', () => {
  const cases = [];
  for (const aim of AIMS) {
    for (const place of ['user', 'far']) {
      for (const kind of ['agent', 'project', 'master', 'group', 'none']) {
        // far: an agent / crystal is only its sphere's hit (the picker turns it into the group)
        const hit =
          place === 'far' && (kind === 'agent' || kind === 'project' || kind === 'master')
            ? HITS.group(false)
            : kind === 'group'
              ? HITS.group(place === 'user')
              : HITS[kind]();
        const k = hit.kind === 'agent' && kind === 'master' ? 'agent' : hit.kind;
        cases.push({ aim, place, kind, hit, k });
      }
    }
  }
  for (const c of cases) {
    const ctx = ctxOf(c.aim);
    const rule = triggerRule({
      aim: c.aim,
      kind: c.k,
      near: !!c.hit.near,
      master: c.kind === 'master' && c.hit.kind === 'agent',
    });
    const name = `${c.aim}/${c.place}/${c.kind}`;
    for (const gesture of ['click', 'hold', 'turn']) {
      let st = I.initial();
      st = hoverEv(st, c.hit, rayAt(0), 0, ctx).st;
      let r = I.step(st, { t: 'tdown', hand: 'right', now: 1000 }, ctx);
      const all = [...r.fx];
      st = r.st;
      if (gesture === 'hold') {
        r = hoverEv(st, c.hit, rayAt(0), 1400, ctx);
        all.push(...r.fx);
        st = r.st;
      }
      if (gesture === 'turn') {
        // the first hover takes the press's direction, the second is ~3.4 degrees off it
        r = hoverEv(st, c.hit, rayAt(0), 1050, ctx);
        all.push(...r.fx);
        st = r.st;
        r = hoverEv(st, c.hit, rayAt(0.06), 1100, ctx);
        all.push(...r.fx);
        st = r.st;
      }
      const tupAt = gesture === 'hold' ? 1500 : gesture === 'turn' ? 1200 : 1100;
      r = I.step(st, { t: 'tup', hand: 'right', now: tupAt }, ctx);
      const tup = r.fx;
      all.push(...tup);
      const id = name + ' ' + gesture;
      assert.ok(
        !all.some((f) => f.fx === 'drag-start' && f.kind === 'agent'),
        id + ' no agent drag: ' + JSON.stringify(all),
      );
      if (gesture === 'click') {
        const want = {
          chat: { fx: 'open-chat' },
          fold: { fx: 'fold' },
          select: { fx: 'select-group' },
          deselect: { fx: 'select-group', gid: null },
        }[rule.click];
        if (rule.click === 'press') continue;
        assert.ok(
          tup.some((f) => f.fx === want.fx && (want.gid === undefined || f.gid === want.gid)),
          id + ' click ' + rule.click + ' ' + JSON.stringify(tup),
        );
        continue;
      }
      const drag = all.find((f) => f.fx === 'drag-start');
      if (rule.hold === 'none') assert.ok(!drag, id + ' holds nothing ' + JSON.stringify(all));
      else if (rule.hold === 'carry' || rule.hold === 'ray-drag')
        assert.ok(drag && drag.kind === 'group', id + ' drags the group ' + JSON.stringify(all));
      else if (rule.hold === 'project-drag')
        assert.ok(drag && drag.kind === 'project', id + ' drags the project');
      else if (rule.hold === 'spin') {
        assert.ok(
          all.some((f) => f.fx === 'spin-start'),
          id + ' spins',
        );
        // Ray mode: still for holdMs -> the ray drag of the sphere; turned -> it only turns
        if (gesture === 'hold')
          assert.ok(drag && drag.kind === 'group', id + ' still hold becomes the ray drag');
        else
          assert.ok(
            !drag && !tup.some((f) => f.fx === 'select-group'),
            id + ' a turn is not a select',
          );
      }
    }
  }
});

test('triggerRule rows and isPureHand', () => {
  assert.deepEqual(triggerRule({ aim: 'alyx', kind: 'agent' }), { click: 'chat', hold: 'none' });
  assert.deepEqual(triggerRule({ aim: 'ray', kind: 'agent', master: true }), {
    click: 'chat',
    hold: 'none',
  });
  assert.deepEqual(triggerRule({ kind: 'project' }), { click: 'fold', hold: 'project-drag' });
  assert.deepEqual(triggerRule({ kind: 'group', near: true }), { click: 'select', hold: 'carry' });
  assert.deepEqual(triggerRule({ aim: 'ray', kind: 'group' }), { click: 'select', hold: 'spin' });
  assert.deepEqual(triggerRule({ aim: 'gravity', kind: 'group' }), {
    click: 'select',
    hold: 'ray-drag',
  });
  assert.deepEqual(triggerRule({ aim: 'alyx', kind: 'group' }), {
    click: 'select',
    hold: 'ray-drag',
  });
  assert.deepEqual(triggerRule({ kind: 'button' }), { click: 'press', hold: 'panel-drag' });
  assert.deepEqual(triggerRule({ kind: 'panel' }), { click: 'press', hold: 'panel-drag' });
  assert.deepEqual(triggerRule({ kind: 'none' }), { click: 'deselect', hold: 'none' });
  assert.equal(isPureHand({ hand: {} }), true);
  assert.equal(isPureHand({ hand: {}, gamepad: { buttons: [{}] } }), true);
  assert.equal(isPureHand({ hand: {}, gamepad: { buttons: [{}, {}, {}, {}, {}, {}, {}] } }), false);
  assert.equal(isPureHand({ gamepad: { buttons: [] } }), false);
  assert.equal(isPureHand(null), false);
});

test('Ray mode, far sphere, trigger held still while the hover moved onto an agent: the group is dragged from hit0, no agent', () => {
  const ctx = ctxOf('ray');
  let st = hoverEv(I.initial(), HITS.group(false), rayAt(0), 0, ctx).st;
  st = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, ctx).st;
  const r = hoverEv(st, { ...HITS.agent(), center: [0.05, 1.0, -2.2] }, rayAt(0.001), 400, ctx);
  const starts = r.fx.filter((f) => f.fx === 'drag-start');
  assert.ok(!starts.some((f) => f.kind === 'agent'), JSON.stringify(starts));
  // the spin hold starts from the press's hit (the group), a ghost at its centre; at the following hover the agent's hit changes nothing
  const r2 = hoverEv(st, HITS.group(false), rayAt(0.001), 400, ctx);
  assert.deepEqual(
    r2.fx.filter((f) => f.fx === 'drag-start').map((f) => f.kind),
    ['group'],
  );
  assert.deepEqual(r2.st.drag.right.from, CENTRE);
});

// ---- the rigid carry ----------------------------------------------------------------------------------------------
const qAxis = (ax, a) => {
  const s = Math.sin(a / 2),
    l = Math.hypot(...ax);
  return [(ax[0] / l) * s, (ax[1] / l) * s, (ax[2] / l) * s, Math.cos(a / 2)];
};
const poseAt = (pos, rot, t) => ({ pos, rot, src: 'ray', t });

test('a user-space group by the trigger is a rigid carry: the drag follows the pose within 1 mm, the first ghost is the sphere centre', () => {
  const ctx = ctxOf('alyx');
  // pointing 80 degrees down at a sphere under the hand
  const down = qAxis([1, 0, 0], (-80 * Math.PI) / 180);
  const p0 = [0.1, 1.5, -2.0];
  const centre = [0.1, 1.3, -2.1];
  const hit = {
    kind: 'group',
    id: 'g-1',
    point: [0.1, 1.4, -2.05],
    dist: 0.2,
    center: centre,
    near: true,
  };
  const ray = { origin: p0, dir: qrot(down, [0, 0, -1]) };
  let st = hoverEv(I.initial(), hit, ray, 0, ctx, poseAt(p0, down, 0)).st;
  st = I.step(st, { t: 'tdown', hand: 'right', now: 0 }, ctx).st;
  assert.equal(st.trig.right.grab, 'g-1');
  const local = qrot(qinv(down), [centre[0] - p0[0], centre[1] - p0[1], centre[2] - p0[2]]);
  // held still: the drag starts at holdMs, the first ghost IS the centre
  let r = hoverEv(st, hit, ray, 400, ctx, poseAt(p0, down, 400));
  assert.equal(r.fx.filter((f) => f.fx === 'drag-start').length, 1);
  const g0 = r.fx.find((f) => f.fx === 'ghost');
  nearArr(g0.pos, centre, 1e-6, 'first ghost');
  st = r.st;
  // 3 m/s, wrist rolls of 60 degrees, while pointing down
  for (let k = 1; k <= 60; k++) {
    const t = 400 + k * 11;
    const roll = qAxis([0, 0, 1], ((60 * Math.PI) / 180) * Math.sin(k / 8));
    const rot = qmul(down, roll);
    const pos = [p0[0] + (3 * (t - 400)) / 1000, p0[1], p0[2] + 0.4 * Math.sin(k / 9)];
    r = hoverEv(st, hit, { origin: pos, dir: qrot(rot, [0, 0, -1]) }, t, ctx, poseAt(pos, rot, t));
    st = r.st;
    const want = qrot(rot, local).map((v, i) => v + pos[i]);
    nearArr(st.drag.right.to, want, 1e-3, 'k=' + k);
  }
});

test('the ray on an agent of a user-space sphere (hand outside its padding): the hover carries the SPHERE centre and a grip drag starts there', () => {
  const gt = grabTarget({
    near: null,
    rayHit: {
      kind: 'agent',
      id: 'h/a',
      point: [0.2, 1.1, -2.0],
      dist: 2,
      center: [0.25, 1.15, -2.1],
    },
    groupOf: (ref) => (ref === 'h/a' ? 'g-1' : null),
    centerOf: (k, id) => (k === 'group' && id === 'g-1' ? CENTRE.slice() : null),
  });
  assert.equal(gt.hover.kind, 'group');
  assert.equal(gt.hover.agent, 'h/a');
  assert.deepEqual(gt.hover.center, CENTRE);
  const ctx = ctxOf('ray');
  const hit = { ...gt.hover, near: true };
  let st = hoverEv(I.initial(), hit, rayAt(0), 0, ctx).st;
  const r = I.step(st, { t: 'squeezestart', hand: 'right', now: 5 }, ctx);
  assert.deepEqual(r.st.drag.right.from, CENTRE);
  assert.deepEqual(r.st.drag.right.to, CENTRE);
  // a project hit outside the padding converts the same way
  const gp = grabTarget({
    rayHit: { kind: 'project', id: 'p-1', point: [0, 1, -2], dist: 2, center: [0.1, 1.05, -2.2] },
    groupOf: (ref) => (ref === 'p-1' ? 'g-1' : null),
    centerOf: () => CENTRE.slice(),
  });
  assert.equal(gp.hover.kind, 'group');
  assert.equal(gp.hover.project, 'p-1');
  assert.deepEqual(gp.hover.center, CENTRE);
  // the hand within the project's padding keeps the project
  assert.equal(
    grabTarget({
      near: { kind: 'project', id: 'p-1' },
      rayHit: { kind: 'project', id: 'p-1', point: [0, 1, -2], dist: 2 },
      groupOf: () => 'g-1',
    }).hover.kind,
    'project',
  );
});

// ---- project heads and drops through the drawn transform -------------------------------------------------------
const bodyLocal = (g, layer, local) => {
  // the scene's bodyLocal: centre + R(q[layer]) * (local - home) * s
  const v = local.map((x, i) => x - g.home[i]);
  const w = g.q && g.q[layer] ? qrot(g.q[layer], v) : v;
  return w.map((x, i) => g.place.pos[i] + x * g.scale);
};
const card = (key, over = {}) => ({
  host: 'h',
  key,
  sid: key,
  kind: 'claude',
  state: 'working',
  project_group: 'g1',
  title: 't',
  main: true,
  sub: false,
  ...over,
});
function scene(layout) {
  const fleet = {
    hosts: [{ name: 'h', colour: 39 }],
    cards: [card('a1'), card('a2'), card('a3'), card('a4')],
  };
  const gv = {
    groups: [{ id: 'g1', name: 'One', colour: 39, order: 1 }],
    projects: { items: [{ id: 'p-1', name: 'P', group: 'g1', members: ['h/a1', 'h/a2'] }] },
  };
  const lay = {
    groups: { g1: { pos: [0, 1.5, -2], rot: yawQuat(0.4), space: 'local-floor' } },
    ...layout,
  };
  return sceneModel(fleet, gv, lay, { colour: () => '#fff' });
}

test('a project head moved inside its group stays where dropped (sceneModel round trip), its ring members follow (flat ring: LAYOUT3D off)', () => {
  const on0 = LAYOUT3D.on;
  LAYOUT3D.on = 0; // the cap re-spreads its members around the moved head; the rigid delta is the flat ring
  try {
    const m0 = scene({});
    const g = m0.groups[0],
      p0 = m0.projects[0];
    const to = [p0.pos[0] + 0.12, p0.pos[1] - 0.05, p0.pos[2] + 0.07];
    const act = dropAction(
      { kind: 'project', id: 'p-1', from: p0.pos, to, head: [0, 1.6, 0] },
      { kind: 'group', gid: 'g1' },
      m0,
    );
    assert.equal(act.op, 'project-offset');
    assert.equal(act.pid, 'p-1');
    const m1 = scene({ projects: { 'p-1': { gid: act.gid, off: act.off } } });
    nearArr(m1.projects[0].pos, to, 1e-3, 'crystal');
    const ring0 = m0.agents.find((a) => a.id === 'h/a1').pos,
      ring1 = m1.agents.find((a) => a.id === 'h/a1').pos;
    nearArr(
      [0, 1, 2].map((i) => ring1[i] - ring0[i]),
      [0, 1, 2].map((i) => to[i] - p0.pos[i]),
      1e-3,
      'ring member moved by the same delta',
    );
    // the stored project offset only applies in its own group
    const m2 = scene({ projects: { 'p-1': { gid: 'other', off: act.off } } });
    nearArr(m2.projects[0].pos, p0.pos, 1e-6);
    assert.ok(g);
  } finally {
    LAYOUT3D.on = on0;
  }
});

test('a project head moved inside its group stays where dropped with the 3D cap, its members stay beside it', () => {
  const m0 = scene({}),
    p0 = m0.projects[0];
  const to = [p0.pos[0] + 0.12, p0.pos[1] - 0.05, p0.pos[2] + 0.07];
  const act = dropAction(
    { kind: 'project', id: 'p-1', from: p0.pos, to, head: [0, 1.6, 0] },
    { kind: 'group', gid: 'g1' },
    m0,
  );
  const m1 = scene({ projects: { 'p-1': { gid: act.gid, off: act.off } } });
  nearArr(m1.projects[0].pos, to, 1e-3, 'crystal');
  const a1 = m1.agents.find((a) => a.id === 'h/a1').pos;
  assert.ok(
    Math.hypot(a1[0] - to[0], a1[1] - to[1], a1[2] - to[2]) < 0.6,
    'the cap member stays by its head',
  );
});

test('a master dropped in its own group moves its project; a project dropped on a crystal of another group moves its members', () => {
  const m = scene({});
  const model = {
    ...m,
    agents: m.agents.map((a) => (a.id === 'h/a1' ? { ...a, master: true, pid: 'p-1' } : a)),
  };
  const to = [0.2, 1.4, -2.1];
  const act = dropAction(
    { kind: 'agent', id: 'h/a1', from: [0, 1, -2], to },
    { kind: 'group', gid: 'g1' },
    model,
  );
  assert.equal(act.op, 'project-offset');
  assert.equal(act.pid, 'p-1');
  assert.deepEqual(
    act.off,
    localOffset(to, model.groups[0], model.agents.find((a) => a.id === 'h/a1').layer),
  );
});

test('a join stores the drop spot, a drop in a scale-2 sphere turned by a 30 degree spin is redrawn at the drop spot', () => {
  const m = scene({});
  const g = {
    ...m.groups[0],
    scale: 2,
    q: [
      [0, 0, 0, 1],
      qAxis([0.3, 1, 0.2], (30 * Math.PI) / 180),
      qAxis([0.3, 1, 0.2], (30 * Math.PI) / 180),
    ],
  };
  const home = m.groups[0].place.pos.slice();
  const model = { ...m, groups: [g], projects: m.projects.map((p) => ({ ...p })) };
  const at = [g.place.pos[0] + 0.21, g.place.pos[1] - 0.08, g.place.pos[2] + 0.15];
  const act = dropAction(
    { kind: 'agent', id: 'h/a3', from: [0, 1, -2], to: at },
    { kind: 'project', pid: 'p-1', gid: 'g1' },
    model,
  );
  assert.equal(act.op, 'join');
  assert.equal(act.gid, 'g1');
  assert.ok(Array.isArray(act.off));
  // the scene draws centre + R(q[layer]) * (local - home) * s, local = home + rotY(off, yaw) (sceneModel's offset rule)
  const yaw = yawOf(g.place.rot),
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  const rel = [act.off[0] * c + act.off[2] * s, act.off[1], -act.off[0] * s + act.off[2] * c];
  const local = rel.map((v, i) => v + home[i]);
  const drawn = bodyLocal({ place: g.place, scale: 2, q: g.q, home }, 1, local);
  nearArr(drawn, at, 1e-3, 'redrawn at the drop spot');
  // without q / scale the old rule would miss by a lot
  const old = localOffset(at, { place: g.place, scale: 1 }, 1);
  assert.ok(Math.hypot(...old.map((v, i) => v - act.off[i])) > 0.05);
});

test('drawnModel carries the sphere turn q; localOffset clamps to +-1 and rounds', () => {
  const m = scene({});
  const q = [
    [0, 0, 0, 1],
    [0, 0.2588, 0, 0.9659],
    [0, 0, 0, 1],
  ];
  const d = drawnModel(m, { g1: { pos: [1, 1, -1], s: 2, q } });
  assert.deepEqual(d.groups[0].q, q);
  assert.equal(d.groups[0].scale, 2);
  const off = localOffset([9, 1.5, -2], {
    place: { pos: [0, 1.5, -2], rot: [0, 0, 0, 1] },
    scale: 1,
  });
  assert.equal(off[0], 1);
});
