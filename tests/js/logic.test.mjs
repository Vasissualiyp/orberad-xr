// Headset mode: layout, scene model, drops and modes from the scene modules. No DOM; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { compute, write as writeGolden } from './gen/scene.mjs';
import {
  LIMITS,
  UNGROUPED,
  D,
  LAYOUT3D,
  USER,
  STICK,
  RASTER,
  RASTER_LITE,
  autoLiteDue,
  rasterPx,
  hash01,
} from '../../src/orberad_xr/static/kernel/dims.js';
import {
  place as L_place,
  validPlace,
  yawOf,
  yawQuat,
  fibSphere,
  clampPanel,
  facing as L_facing,
  worldToLocal,
  localToWorld,
  recenterHome,
  tweenPlace,
  agentTargetable,
  userSpace,
  scaleAbout,
} from '../../src/orberad_xr/static/math/geom.js';
import {
  groupRadius,
  crowdScale,
  groupSpots,
  projectRingR,
  labelSet,
  graphPlaces,
  drawnModel,
  capSpots,
} from '../../src/orberad_xr/static/fleet/layout.js';
import {
  sceneModel,
  dropTarget,
  dropAction,
  chooseMode,
} from '../../src/orberad_xr/static/fleet/model.js';
import { chatSlot, freeChatSlot, planChatOpen } from '../../src/orberad_xr/static/ui/places.js';
import {
  remoteDragPos,
  pushPull,
  scalePanel,
  stickPanel,
  localOffset,
} from '../../src/orberad_xr/static/input/rules.js';
import { roomState, WIZARD_INTRO } from '../../src/orberad_xr/static/rooms/prompt.js';
import { inHemisphere } from '../../src/orberad_xr/static/fleet/space.js';
import { qrot } from '../../src/orberad_xr/static/math/near.js';

const near = (a, b, eps = 1e-3, msg) =>
  assert.ok(Math.abs(a - b) <= eps, `${msg || ''} ${a} vs ${b}`);
const nearArr = (a, b, eps = 1e-3) => {
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) near(a[i], b[i], eps, `[${i}]`);
};

test('constants: limits and the numeric contract', () => {
  assert.deepEqual(LIMITS, {
    layouts: 8,
    panels: 6,
    chats: 4,
    groupsDrawn: 40,
    agentsDrawn: 300,
    labels: 64,
  });
  assert.equal(UNGROUPED, '_ungrouped');
  assert.deepEqual(D, {
    beadR: 0.09,
    groupR1: 0.2,
    groupRk: 0.11,
    groupRMax: 0.75,
    groupR0: 0.35,
    looseScale: 0.85,
    focusGrow: 1.3,
    groupGap: 0.06,
    crowdN: 24,
    crowdMin: 0.6,
    scaleMin: 0.25,
    scaleMax: 150,
    rowR: 1.75,
    rowY: 1.1,
    rowR2: 2.4,
    rowY2: 2.2,
    rowSpanDeg: 150,
    sideToDeg: 150,
    backR: 2.2,
    backY: 1.1,
    reachMax: 2.5,
    orbR: 0.05,
    orbHit: 0.045,
    masterScale: 1.5,
    crystalR: 0.05,
    frameW: 1.45,
    frameH: 1.5,
    projectRing: 0.13,
    depthSquash: 0.6,
    ghostMinMove: 0.03,
    projectSnap: 0.14,
    panelDist: 1.2,
    panelW: 0.9,
    panelH: 1.125,
    panelSide: 0.25,
    panelMinDist: 0.6,
    panelMaxDist: 4.0,
    panelScaleMin: 0.5,
    panelScaleMax: 1.6,
    chatSlotDeg: 42,
    chatSlotDist: 1.2,
    chatSlotRise: 0.3,
    pitchMinDeg: -35,
    pitchMaxDeg: 15,
    eye: 1.6,
    stickSpeed: 1.5,
    dragMin: 0.4,
    dragMax: 5.0,
    holdMs: 350,
    recenterMs: 800,
  });
});

test('place / validPlace mirror the server rules', () => {
  assert.deepEqual(L_place([1, 2, 3]), { pos: [1, 2, 3], rot: [0, 0, 0, 1], space: 'local-floor' });
  const p = L_place([0, 1.5, -1], [0, 0, 0, 1], { anchor: 'abc_1' });
  assert.deepEqual(p, { pos: [0, 1.5, -1], rot: [0, 0, 0, 1], space: { anchor: 'abc_1' } });
  const orig = JSON.stringify(p);
  p.pos[0] = 9;
  assert.notEqual(JSON.stringify(p), orig, 'place copies arrays');
  assert.equal(validPlace({ pos: [0, 1, -1] }), true);
  assert.equal(validPlace({ pos: [0, 1, -1], rot: [0, 0, 0, 1], space: 'local-floor' }), true);
  assert.equal(validPlace({ pos: [0, 1, -1], space: { calib: 'c-1' } }), true);
  assert.equal(validPlace({ pos: [0, 1, -1], space: { anchor: 'bad id' } }), false);
  assert.equal(validPlace({ pos: [0, 1, -1], space: { anchor: 'a', calib: 'b' } }), false);
  assert.equal(validPlace({ pos: [0, 1, -1], space: 'bounded-floor' }), false);
  assert.equal(validPlace({ pos: [0, 1, 51] }), false);
  assert.equal(validPlace({ pos: [0, 1, true] }), false);
  assert.equal(validPlace({ pos: [0, 1] }), false);
  assert.equal(validPlace({ pos: [0, 1, -1], rot: [0, 0, 0, 0] }), false);
  assert.equal(validPlace({ pos: [0, 1, -1], rot: [0, 0, 0, 1, 0] }), false);
  assert.equal(validPlace(null), false);
  assert.equal(validPlace({ pos: [0, 1, -1], rot: [1, 2, 3, 4, 5] }), false);
});

test('yawQuat / yawOf: quaternion for yaw and back, wrapped', () => {
  for (const a of [0, 0.3, -1.2, 2.5, Math.PI - 0.01]) {
    near(yawOf(yawQuat(a)), a, 1e-9, String(a));
  }
  near(yawOf(yawQuat((3 * Math.PI) / 2)), -Math.PI / 2, 1e-9);
  near(yawOf(yawQuat(Math.PI)), Math.PI, 1e-9);
  const q = yawQuat(0.7);
  assert.deepEqual(q, [0, Math.sin(0.35), 0, Math.cos(0.35)]);
});

const angOf = (p) => (Math.atan2(p[0], -p[2]) * 180) / Math.PI;
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('groupRadius: a bead when empty, 0.2 m for one, a visible step at 1 / 3 / 8 / 20, capped; looser Ungrouped, focus grows', () => {
  assert.equal(groupRadius(0), 0.09);
  assert.equal(groupRadius(1), 0.2);
  near(groupRadius(3), 0.2 + 0.11 * Math.SQRT2, 1e-4);
  near(groupRadius(8), 0.491, 1e-3);
  near(groupRadius(20), 0.679, 1e-3);
  assert.equal(groupRadius(150), 0.75);
  const steps = [1, 3, 8, 20].map((n) => groupRadius(n));
  for (let i = 1; i < steps.length; i++)
    assert.ok(steps[i] - steps[i - 1] >= 0.12, `visible step ${steps}`);
  assert.ok(
    groupRadius(1) / groupRadius(0) > 2,
    'an empty group is far smaller than one with an agent',
  );
  near(groupRadius(9, { loose: true }), (0.2 + 0.11 * Math.sqrt(8)) * 0.85, 1e-4);
  near(groupRadius(9, { focus: true }), (0.2 + 0.11 * Math.sqrt(8)) * 1.3, 1e-4);
  assert.equal(groupRadius(0, { focus: true }), 0.09);
  let prev = -1;
  for (const n of [0, 1, 2, 5, 10, 30]) {
    const r = groupRadius(n);
    assert.ok(r > prev);
    prev = r;
  }
  assert.equal(crowdScale(10), 1);
  assert.ok(crowdScale(150) >= D.crowdMin && crowdScale(150) < 1);
});

test('fibSphere: unit directions, evenly spread', () => {
  assert.deepEqual(fibSphere(0), []);
  const pts = fibSphere(50);
  for (const p of pts) near(Math.hypot(...p), 1, 1e-9);
  let minD = Infinity;
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) minD = Math.min(minD, dist3(pts[i], pts[j]));
  assert.ok(minD > 0.35, `min spacing ${minD}`);
});

test('groupSpots: inside the sphere with room for each item, apart, a 3D crown for a few (flat ring off), depth squashed for many', () => {
  assert.deepEqual(groupSpots([], 0.4), []);
  assert.deepEqual(groupSpots([0.05], 0.4), [[0, 0, 0]]);
  for (const n of [2, 3, 5, 6, 7, 12, 30, 60, 150]) {
    const r = groupRadius(n),
      orb = D.orbR * crowdScale(n);
    const sizes = Array(n).fill(orb);
    const spots = groupSpots(sizes, r);
    assert.equal(spots.length, n);
    for (const p of spots)
      assert.ok(Math.hypot(...p) + orb <= r + 1e-6, `n=${n} item outside the shell`);
    let minD = Infinity;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) minD = Math.min(minD, dist3(spots[i], spots[j]));
    assert.ok(minD >= 2.2 * orb, `n=${n}: neighbours ${minD} m apart (orbs ${orb})`);
    if (n <= 6)
      for (const p of spots) {
        const R = Math.hypot(...p);
        assert.ok(Math.abs(p[2]) > 0.3 * R, `n=${n}: crown depth z=${p[2]} R=${R}`);
      }
    else assert.ok(Math.max(...spots.map((p) => Math.abs(p[2]))) <= r * D.depthSquash + 1e-6);
  }
  // 3D off: the flat ring facing the user
  for (const n of [2, 3, 5, 6]) {
    const r = groupRadius(n),
      orb = D.orbR * crowdScale(n);
    const flat = groupSpots(Array(n).fill(orb), r, { ...LAYOUT3D, on: 0 });
    for (const p of flat) assert.ok(Math.abs(p[2]) <= 0.05, `n=${n}: a ring facing the user`);
  }
  // a project's ring (its size) keeps it further inside
  const s = groupSpots([0.3, 0.05, 0.05], 0.5);
  for (const p of s) assert.ok(Math.hypot(...p) + 0.3 <= 0.5 + 1e-6);
});

test('projectRingR: members clear of the crystal, a master frame needs more room, many members a wider ring', () => {
  assert.equal(projectRingR(2), D.projectRing);
  const m = projectRingR(2, true);
  assert.ok(m >= D.orbR * D.masterScale * D.frameW * D.frameH + D.orbR, `${m}`);
  assert.ok(projectRingR(20) > D.projectRing);
});

const card = (over = {}) => ({
  host: 'h',
  key: 'a',
  sid: 'aaaa',
  kind: 'claude',
  state: 'working',
  bucket: 'Active',
  project_group: 'g1',
  title: 'Do the thing',
  main: true,
  sub: false,
  ...over,
});

function simpleModel() {
  const fleet = {
    hosts: [
      { name: 'h', colour: 39 },
      { name: 'h2', colour: 213 },
    ],
    cards: [
      card({ key: 'dead', state: 'dead' }),
      card({ key: 'sub', sub: true }),
      card({
        key: 'a1',
        sid: 'a1',
        name: 'Alpha',
        state: 'needs_permission',
        state_since: '2026-01-01T00:00:00Z',
      }),
      card({
        key: 'a2',
        sid: 'a2',
        state: 'working',
        state_since: '2026-01-02T00:00:00Z',
        host: 'h2',
      }),
      card({
        key: 'a3',
        sid: 'a3',
        project_group: 'g2',
        state: 'done',
        state_since: '2026-01-03T00:00:00Z',
      }),
      card({
        key: 'u1',
        sid: 'u1',
        project_group: null,
        state: 'idle',
        state_since: '2026-01-04T00:00:00Z',
      }),
    ],
  };
  const groupsView = {
    groups: [
      { id: 'g2', name: 'Second', colour: 39, order: 2 },
      { id: 'g1', name: 'First', colour_hex: '#112233', order: 1 },
    ],
    projects: {
      items: [{ id: 'p1', name: 'Proj', group: 'g1', members: ['h2/a2', 'h/a1'], master: 'h2/a2' }],
    },
  };
  const layout = {
    groups: { g1: { pos: [0, 2, -3], rot: [0, 0, 0, 1], space: 'local-floor' } },
    agents: {
      'h/a3': { gid: 'g1', off: [0, 0, 0] }, // wrong group: ignored
      'h/a1': { gid: 'g1', off: [0.2, 0.1, -0.3] }, // applies
    },
  };
  return { fleet, groupsView, layout };
}

test('sceneModel: drops dead/sub, group order (ungrouped last), stored places, offsets by gid only, project ring/master', () => {
  const { fleet, groupsView, layout } = simpleModel();
  const colour = (n) => (n === 39 ? '#ff0000' : n === 213 ? '#00ff00' : '#123456');
  const m = sceneModel(fleet, groupsView, layout, { colour });
  assert.deepEqual(
    m.groups.map((g) => g.id),
    ['g1', 'g2', '_ungrouped'],
  );
  assert.equal(m.overflow.groups, 0);
  assert.equal(m.overflow.agents, 0);
  assert.equal(m.groups[0].name, 'First');
  assert.equal(m.groups[0].colour, '#112233');
  assert.deepEqual(m.groups[0].place, { pos: [0, 2, -3], rot: [0, 0, 0, 1], space: 'local-floor' });
  assert.equal(m.groups[1].colour, '#ff0000');
  // the others get home slots in the agent side's hemisphere (front by default), facing the eye
  for (const g of m.groups.slice(1))
    assert.ok(inHemisphere(g.place.pos, g.r, m.side), JSON.stringify(g.place.pos));
  assert.equal(m.groups[2].name, 'Ungrouped');
  assert.equal(m.groups[2].loose, true);
  assert.equal(m.groups[2].r, groupRadius(1, { loose: true }));
  assert.equal(m.groups[0].r, groupRadius(2));
  assert.equal(m.groups[2].colour, '#6b7280');
  assert.deepEqual(
    m.groups.map((g) => g.count),
    [2, 1, 1],
  );
  assert.deepEqual(
    m.groups.map((g) => g.needs),
    [1, 0, 0],
  );
  assert.ok(m.groups.every((g) => g.more === false));

  const ids = m.agents.map((a) => a.id);
  assert.deepEqual(ids, ['h/a1', 'h/a3', 'h/u1', 'h2/a2']);
  const a1 = m.agents.find((a) => a.id === 'h/a1');
  const a2 = m.agents.find((a) => a.id === 'h2/a2');
  const a3 = m.agents.find((a) => a.id === 'h/a3');
  const u1 = m.agents.find((a) => a.id === 'h/u1');
  assert.equal(a1.name, 'Alpha');
  assert.equal(a1.hostColour, '#ff0000');
  assert.equal(a2.hostColour, '#00ff00');
  assert.equal(a1.needs, true);
  assert.equal(a2.needs, false);
  assert.equal(a1.pid, 'p1');
  assert.equal(a1.master, false);
  assert.equal(a2.master, true);
  assert.equal(a3.pid, null);
  assert.equal(u1.gid, '_ungrouped');
  assert.equal(u1.hostColour, '#ff0000');
  // stored offset applies to a1: centre [0,2,-3] + off (yaw 0)
  nearArr(a1.pos, [0.2, 2.1, -3.3], 1e-3);
  // wrong-group offset ignored: a3 (alone in g2) sits at the centre of its sphere
  const g2 = m.groups[1];
  nearArr(a3.pos, g2.place.pos, 1e-4);
  assert.equal(a2.r, Math.round(D.orbR * D.masterScale * 1e4) / 1e4);
  assert.equal(a1.r, D.orbR);
  // projects: master at tile; a1's stored offset overrode its ring seat
  assert.equal(m.projects.length, 1);
  const p = m.projects[0];
  assert.equal(p.id, 'p1');
  assert.equal(p.gid, 'g1');
  assert.deepEqual(p.members, ['h2/a2', 'h/a1']);
  assert.equal(p.master, 'h2/a2');
  nearArr(a2.pos, p.pos, 1e-3);
  assert.ok(dist3(a1.pos, p.pos) > 0.2);
  // the loose ungrouped agent sits inside its (looser) sphere
  const ug = m.groups[2];
  assert.ok(dist3(u1.pos, ug.place.pos) <= ug.r + 1e-6);
});

test('sceneModel: project members sit on a ring facing the user around the crystal, master inside it (LAYOUT3D off)', () => {
  const prev = LAYOUT3D.on;
  LAYOUT3D.on = 0;
  try {
    const fleet = {
      hosts: [{ name: 'h', colour: 39 }],
      cards: [
        card({ key: 'm', project_group: 'g1' }),
        card({ key: 'b', project_group: 'g1' }),
        card({ key: 'c', project_group: 'g1' }),
        card({ key: 'd', project_group: 'g1' }),
      ],
    };
    const gv = {
      groups: [{ id: 'g1', name: 'G', colour: 39, order: 1 }],
      projects: {
        items: [
          { id: 'p', name: 'P', group: 'g1', members: ['h/m', 'h/b', 'h/c', 'h/d'], master: 'h/m' },
        ],
      },
    };
    const m = sceneModel(fleet, gv, {}, { colour: () => '#fff' });
    const p = m.projects[0],
      g = m.groups[0];
    const byId = Object.fromEntries(m.agents.map((a) => [a.id, a]));
    assert.deepEqual(p.members, ['h/m', 'h/b', 'h/c', 'h/d']);
    nearArr(byId['h/m'].pos, p.pos, 1e-3);
    assert.equal(byId['h/m'].master, true);
    const ring = projectRingR(3, true);
    assert.equal(p.ring, ring);
    const yaw = yawOf(g.place.rot),
      toUser = [Math.sin(yaw), 0, Math.cos(yaw)];
    for (const id of ['h/b', 'h/c', 'h/d']) {
      const a = byId[id];
      assert.equal(a.master, false);
      near(dist3(a.pos, p.pos), ring, 2e-3, id);
      // in the plane facing the user: no offset along the user's line of sight
      near((a.pos[0] - p.pos[0]) * toUser[0] + (a.pos[2] - p.pos[2]) * toUser[2], 0, 2e-3, id);
      assert.ok(dist3(a.pos, g.place.pos) + D.orbR <= g.r + 1e-6, id + ' inside the sphere');
    }
    // without a master every member is on the (smaller) ring
    const gv2 = {
      ...gv,
      projects: {
        items: [{ id: 'p', name: 'P', group: 'g1', members: ['h/m', 'h/b'], master: null }],
      },
    };
    const m2 = sceneModel(fleet, gv2, {}, { colour: () => '#fff' });
    for (const a of m2.agents.filter((a) => ['h/m', 'h/b'].includes(a.id)))
      near(dist3(a.pos, m2.projects[0].pos), D.projectRing, 2e-3, a.id);
  } finally {
    LAYOUT3D.on = prev;
  }
});

test('sceneModel: the selected group grows in place and its agents spread with it', () => {
  const fleet = {
    hosts: [],
    cards: [1, 2, 3, 4, 5].map((i) => card({ key: 'k' + i, project_group: 'g1' })),
  };
  const gv = {
    groups: [
      { id: 'g1', name: 'G', colour: 39, order: 1 },
      { id: 'g2', name: 'H', colour: 39, order: 2 },
    ],
    projects: { items: [] },
  };
  const plain = sceneModel(fleet, gv, {}, { colour: () => '#fff' });
  const sel = sceneModel(fleet, gv, {}, { colour: () => '#fff', focusGid: 'g1' });
  const g0 = plain.groups[0],
    g1 = sel.groups[0];
  assert.deepEqual(g1.place.pos, g0.place.pos);
  assert.deepEqual(sel.groups[1].place.pos, plain.groups[1].place.pos);
  near(g1.r, groupRadius(5, { focus: true }), 1e-4);
  assert.equal(g1.focus, true);
  const spread = (mm) =>
    Math.min(
      ...mm.agents.flatMap((a, i) => mm.agents.slice(i + 1).map((b) => dist3(a.pos, b.pos))),
    );
  assert.ok(spread(sel) > spread(plain) * 1.2, `${spread(sel)} vs ${spread(plain)}`);
});

test('sceneModel: needs agents ranked first, caps 40 groups / 300 agents with overflow', () => {
  const fleet = { hosts: [], cards: [] };
  const groups = [];
  for (let i = 0; i < 45; i++) {
    groups.push({ id: 'g' + i, name: 'G' + i, colour: 39, order: i });
    fleet.cards.push(
      card({
        host: 'h',
        key: 'x' + i,
        project_group: 'g' + i,
        state: 'working',
        state_since: '2026-01-01T00:00:00Z',
      }),
    );
  }
  const m = sceneModel(fleet, { groups, projects: { items: [] } }, {}, { colour: () => '#fff' });
  assert.equal(m.groups.length, 40);
  assert.equal(m.overflow.groups, 5);
  assert.equal(m.agents.length, 40);
  assert.equal(m.overflow.agents, 5);

  const cards2 = [];
  for (let i = 0; i < 320; i++) {
    cards2.push(
      card({
        key: 'k' + String(i).padStart(3, '0'),
        project_group: 'g1',
        state: i === 4 || i === 7 ? 'needs_permission' : 'working',
        state_since: '2026-01-' + String(1 + (i % 27)).padStart(2, '0') + 'T00:00:00Z',
      }),
    );
  }
  const m2 = sceneModel(
    { hosts: [], cards: cards2 },
    { groups: [{ id: 'g1', name: 'G1', colour: 39, order: 1 }], projects: { items: [] } },
    {},
    { colour: () => '#fff' },
  );
  assert.equal(m2.agents.length, 300);
  assert.equal(m2.overflow.agents, 20);
  assert.deepEqual(
    m2.agents.filter((a) => a.needs).map((a) => a.id),
    ['h/k004', 'h/k007'],
  );
  assert.ok(m2.agents.some((a) => a.id !== 'h/k000'));
});

test('sceneModel: group with zero agents still has a platter and ungrouped absent when unused', () => {
  const fleet = { hosts: [], cards: [card({ host: 'h', key: 'a', project_group: 'g1' })] };
  const m = sceneModel(
    fleet,
    {
      groups: [
        { id: 'g1', name: 'One', colour: 39, order: 1 },
        { id: 'g2', name: 'Empty', colour: 40, order: 2 },
      ],
      projects: { items: [] },
    },
    {},
    { colour: () => '#abc' },
  );
  assert.deepEqual(
    m.groups.map((g) => g.id),
    ['g1', 'g2'],
  );
  assert.equal(m.groups[1].count, 0);
  assert.equal(m.groups[1].r, groupRadius(0));
  assert.equal(m.groups[1].r, 0.09);
  assert.equal(m.groups[1].bead, true);
  assert.equal(m.groups[0].bead, false);
});

test('sceneModel golden fixture', () => {
  const GOLDEN = new URL('./fixtures/xr/scene_golden.json', import.meta.url);
  if (process.env.XR_GOLDEN === 'write' || !existsSync(GOLDEN)) writeGolden();
  const fixture = JSON.parse(readFileSync(GOLDEN, 'utf8'));
  assert.deepEqual(compute(fixture.input), fixture.output);
  // the input of gen/scene.mjs: 2 live groups, 4 main live agents (the dead one and the sub-agent are not drawn), 1 project
  assert.equal(fixture.output.groups.length, 3); // g1, g2 and Ungrouped
  assert.equal(fixture.output.agents.length, 4);
  assert.equal(fixture.output.projects.length, 1);
});

test('labelSet: needs first, focused group, hover ids, unique and capped at 64', () => {
  const m = {
    agents: [
      { id: 'a', gid: 'g1', needs: false },
      { id: 'b', gid: 'g1', needs: true },
      { id: 'c', gid: 'g2', needs: false },
      { id: 'd', gid: 'g2', needs: true },
    ],
  };
  assert.deepEqual(labelSet(m, { focusGid: 'g2', hoverIds: ['c', 'a', 'c', 'missing'] }), [
    'b',
    'd',
    'c',
    'a',
  ]);
  assert.deepEqual(labelSet(m, {}), ['b', 'd']);
  assert.deepEqual(labelSet(m, { hoverIds: 'a' }), ['b', 'd', 'a']);
  const many = {
    agents: Array.from({ length: 100 }, (_, i) => ({
      id: 'a' + String(i).padStart(2, '0'),
      gid: 'g',
      needs: i < 80,
    })),
  };
  const labels = labelSet(many, {});
  assert.equal(labels.length, 64);
  assert.equal(labels[0], 'a00');
  assert.equal(new Set(labels).size, 64);
});

function dropModel() {
  return {
    groups: [
      { id: 'g1', place: { pos: [0, 1.05, -2.2], rot: yawQuat(0), space: 'local-floor' }, r: 0.3 },
      { id: 'g2', place: { pos: [2, 1.05, -2.2], rot: yawQuat(0), space: 'local-floor' }, r: 0.3 },
      {
        id: '_ungrouped',
        place: { pos: [0, 1.05, 2.2], rot: yawQuat(0), space: 'local-floor' },
        r: 0.3,
      },
    ],
    projects: [{ id: 'p1', gid: 'g1', name: 'P', pos: [0, 1.11, -2.2], members: ['a1', 'a2'] }],
    agents: [
      { id: 'a1', gid: 'g1', pid: 'p1' },
      { id: 'a2', gid: 'g1', pid: 'p1' },
      { id: 'a3', gid: 'g2', pid: null },
      { id: 'a4', gid: '_ungrouped', pid: null },
    ],
  };
}

test('dropTarget: 3D: project snap beats group, inside the sphere (any direction) is the group, smallest d/r wins, exclude, empty', () => {
  const m = dropModel();
  assert.deepEqual(dropTarget([0.05, 1.13, -2.2], m), { kind: 'project', pid: 'p1', gid: 'g1' });
  // above the crystal by more than the snap distance, still inside the sphere -> group
  assert.deepEqual(dropTarget([0.05, 1.3, -2.2], m), { kind: 'group', gid: 'g1' });
  // in front of the sphere's centre (towards the user) and below it: still the group, it is a sphere now
  assert.deepEqual(dropTarget([0, 1.05, -1.95], m), { kind: 'group', gid: 'g1' });
  assert.deepEqual(dropTarget([0, 0.8, -2.2], m), { kind: 'group', gid: 'g1' });
  // outside the sphere -> empty
  assert.deepEqual(dropTarget([0, 1.05 + 0.31, -2.2 + 0.05], m), { kind: 'empty' });
  assert.equal(dropTarget([0.15, 1.11 + 0.08, -2.2], m).kind, 'group');

  const two = {
    groups: [
      { id: 'big', place: { pos: [0, 1.05, -2.2], rot: [0, 0, 0, 1] }, r: 0.5 },
      { id: 'small', place: { pos: [0.2, 1.05, -2.2], rot: [0, 0, 0, 1] }, r: 0.2 },
    ],
    projects: [],
  };
  assert.deepEqual(dropTarget([0.25, 1.05, -2.2], two), { kind: 'group', gid: 'small' });
  assert.deepEqual(dropTarget([0.25, 1.05, -2.2], two, { exclude: 'small' }), {
    kind: 'group',
    gid: 'big',
  });
  assert.deepEqual(dropTarget([0.25, 1.6, -2.2], two), { kind: 'empty' });
  assert.deepEqual(dropTarget([3, 1.05, -2.2], two), { kind: 'empty' });
  assert.deepEqual(dropTarget([0.05, 1.13, -2.2], m, { exclude: 'g1' }), {
    kind: 'project',
    pid: 'p1',
    gid: 'g1',
  });
});

test('dropAction: ghostMinMove, agent join/move/offset/newgroup/ungrouped no-op', () => {
  const m = dropModel();
  const base = { kind: 'agent', id: 'a3', from: [0, 1.05, -1], head: [0, 1.6, 0] };
  assert.deepEqual(dropAction({ ...base, to: [0.01, 1.05, -1.01] }, { kind: 'empty' }, m), {
    op: 'none',
  });

  // agent a3 onto project p1 -> join
  assert.deepEqual(
    dropAction({ ...base, to: [0.05, 1.13, -2.2] }, { kind: 'project', pid: 'p1', gid: 'g1' }, m),
    // the join also carries the drop spot (gid + off, no snap onto the member ring)
    {
      op: 'join',
      ids: ['a3'],
      pid: 'p1',
      gid: 'g1',
      off: dropAction(
        { ...base, to: [0.05, 1.13, -2.2] },
        { kind: 'project', pid: 'p1', gid: 'g1' },
        m,
      ).off,
    },
  );
  // agent a2 already member of p1 dropped on p1 -> offset in p1's group frame
  const to = [0.1, 1.11, -2.25];
  const joinAgain = dropAction(
    { kind: 'agent', id: 'a2', from: [0, 1, -1], to },
    { kind: 'project', pid: 'p1', gid: 'g1' },
    m,
  );
  assert.equal(joinAgain.op, 'offset');
  assert.equal(joinAgain.ref, 'a2');
  assert.equal(joinAgain.gid, 'g1');
  nearArr(joinAgain.off, [0.1, 0.06, -0.05], 1e-3);

  // agent a1 onto g2 -> move
  assert.deepEqual(
    dropAction(
      { kind: 'agent', id: 'a1', from: [0, 1, -1], to: [2, 1.05, -2.2] },
      { kind: 'group', gid: 'g2' },
      m,
    ),
    { op: 'move', ids: ['a1'], gid: 'g2' },
  );
  // own group -> offset (with yaw of the platter)
  const own = dropAction(
    { kind: 'agent', id: 'a1', from: [0, 1, -1], to: [0, 1.2, -2] },
    { kind: 'group', gid: 'g1' },
    m,
  );
  assert.equal(own.op, 'offset');
  nearArr(own.off, [0, 0.15, 0.2], 1e-3);
  // yaw rotates the offset into the platter frame
  const mRot = dropModel();
  mRot.groups[0].place.rot = yawQuat(Math.PI / 2);
  const rotated = dropAction(
    { kind: 'agent', id: 'a1', from: [0, 1, -1], to: [0.2, 1.05, -2.2] },
    { kind: 'group', gid: 'g1' },
    mRot,
  );
  assert.equal(rotated.op, 'offset');
  nearArr(rotated.off, [0, 0, 0.2], 1e-3);

  // grouped agent onto ungrouped -> none; ungrouped agent onto its own -> offset
  assert.deepEqual(
    dropAction(
      { kind: 'agent', id: 'a1', from: [0, 1, -1], to: [0, 1.05, 2.2] },
      { kind: 'group', gid: '_ungrouped' },
      m,
    ),
    { op: 'none' },
  );
  const u = dropAction(
    { kind: 'agent', id: 'a4', from: [0, 1, 0], to: [0, 1.05, 2.3] },
    { kind: 'group', gid: '_ungrouped' },
    m,
  );
  assert.equal(u.op, 'offset');
  assert.equal(u.gid, '_ungrouped');

  // empty space -> newgroup
  assert.deepEqual(dropAction({ ...base, to: [5, 1.05, -5] }, { kind: 'empty' }, m), {
    op: 'newgroup',
    ids: ['a3'],
    at: [5, 1.05, -5],
  });
  // unknown target kind -> none
  assert.deepEqual(dropAction({ ...base, to: [5, 1.05, -5] }, { kind: 'weird' }, m), {
    op: 'none',
  });
});

test('dropAction: project moves its members to another group, same/empty/ungrouped is none', () => {
  const m = dropModel();
  const drag = {
    kind: 'project',
    id: 'p1',
    from: [0, 1.1, -2],
    to: [2, 1.05, -2.2],
    head: [0, 1.6, 0],
  };
  assert.deepEqual(dropAction(drag, { kind: 'group', gid: 'g2' }, m), {
    op: 'move',
    ids: ['a1', 'a2'],
    gid: 'g2',
  });
  // a project dropped inside its own group stays where it was dropped (project-offset)
  assert.equal(dropAction(drag, { kind: 'group', gid: 'g1' }, m).op, 'project-offset');
  assert.deepEqual(dropAction(drag, { kind: 'empty' }, m), { op: 'none' });
  assert.deepEqual(dropAction(drag, { kind: 'group', gid: '_ungrouped' }, m), { op: 'none' });
  assert.deepEqual(dropAction({ ...drag, id: 'nope' }, { kind: 'group', gid: 'g2' }, m), {
    op: 'none',
  });
});

test('dropAction: group places the platter facing the origin; panel clamps and faces the head', () => {
  const m = dropModel();
  const g = dropAction(
    { kind: 'group', id: 'g2', from: [0, 1.05, -2.2], to: [1, 1.05, -2.2] },
    { kind: 'empty' },
    m,
  );
  assert.equal(g.op, 'place-group');
  assert.equal(g.gid, 'g2');
  assert.deepEqual(g.place.pos, [1, 1.05, -2.2]);
  assert.equal(g.place.space, 'local-floor');
  const yaw = yawOf(g.place.rot);
  near(yaw, -Math.atan2(1, 2.2), 1e-6);
  // front (+z rotated by yaw) points towards the origin from [1,-2.2]
  const fl = Math.hypot(1, 2.2);
  near(Math.sin(yaw), -1 / fl, 1e-6);
  near(Math.cos(yaw), 2.2 / fl, 1e-6);

  const head = [0, 1.6, 0];
  const pdrag = { kind: 'panel', id: 'q-abcdef', from: [0.25, 1.6, -1], to: [0.8, 1.7, -3], head };
  const pa = dropAction(pdrag, { kind: 'empty' }, m);
  assert.equal(pa.op, 'place-panel');
  assert.equal(pa.id, 'q-abcdef');
  assert.deepEqual(pa.place.pos, clampPanel(pdrag.to, head));
  const yawP = yawOf(pa.place.rot);
  const dx = head[0] - pa.place.pos[0],
    dz = head[2] - pa.place.pos[2];
  near(Math.sin(yawP), dx / Math.hypot(dx, dz), 1e-2);
  near(Math.cos(yawP), dz / Math.hypot(dx, dz), 1e-2);
  // head accepted as {pos, yaw} too
  const pa2 = dropAction({ ...pdrag, head: { pos: head, yaw: 0 } }, { kind: 'empty' }, m);
  assert.deepEqual(pa2.place.pos, pa.place.pos);
});

test('chooseMode: preview / no xr / webgl2 / ar / vr and hello prefixes', () => {
  const all = { xr: true, vr: true, ar: true, webgl2: true };
  assert.deepEqual(chooseMode(all), { mode: 'ar', reason: null });
  assert.deepEqual(chooseMode({ ...all, ar: false }), { mode: 'vr', reason: null });
  assert.deepEqual(chooseMode({ ...all, ar: false, vr: false }), { mode: 'vr', reason: null });
  assert.deepEqual(chooseMode(all, { preview: true }), { mode: 'preview', reason: null });
  assert.deepEqual(chooseMode({ ...all, ar: false }, { preview: true }), {
    mode: 'preview',
    reason: null,
  });
  assert.deepEqual(chooseMode({ xr: false, vr: false, ar: false, webgl2: true }), {
    mode: 'preview',
    reason: null,
  });
  assert.deepEqual(chooseMode({ xr: false, vr: false, ar: false, webgl2: true }, { hello: true }), {
    mode: 'hello-preview',
    reason: null,
  });
  assert.deepEqual(chooseMode(all, { hello: true }), { mode: 'hello-ar', reason: null });
  assert.deepEqual(chooseMode({ ...all, ar: false }, { hello: true }), {
    mode: 'hello-vr',
    reason: null,
  });
  assert.deepEqual(chooseMode({ ...all, webgl2: false }), {
    mode: null,
    reason: 'WebGL2 unavailable',
  });
  assert.deepEqual(chooseMode({ xr: false, webgl2: false }, { preview: true }), {
    mode: null,
    reason: 'WebGL2 unavailable',
  });
});

test('facing / clampPanel: distance and pitch bounds, facing the head', () => {
  assert.deepEqual(L_facing([0, 1.6, 0], [0, 1.6, 1]), [0, 0, 0, 1]);
  const q = L_facing([0, 1.6, 0], [1, 1.6, 1]);
  near(yawOf(q), Math.PI / 4, 1e-9);

  const head = [0, 0, 0];
  const nearP = clampPanel([0, 0, -0.1], head);
  near(Math.hypot(...nearP), 0.6, 1e-3);
  const farP = clampPanel([0, 0, -10], head);
  near(Math.hypot(...farP), 4.0, 1e-3);
  const high = clampPanel([0, 1, -1], head);
  near((Math.atan2(high[1], Math.hypot(high[0], high[2])) * 180) / Math.PI, 15, 1e-2);
  near(Math.hypot(...high), Math.hypot(0, 1, -1), 1e-2);
  const low = clampPanel([0, -1, -1], head);
  near((Math.atan2(low[1], Math.hypot(low[0], low[2])) * 180) / Math.PI, -35, 1e-2);
  // already inside bounds: unchanged direction and distance
  const ok = clampPanel([0.2, 0.1, -1], head);
  nearArr(ok, [0.2, 0.1, -1], 1e-3);
});

test('worldToLocal / localToWorld', () => {
  const home = { yaw: Math.PI / 2 };
  const p = [1, 2, -3];
  // rotateY(-pi/2): x' = x*cos - z*sin? x'=0 -(-3)*1=3? use function consistency
  const local = worldToLocal(p, home);
  assert.equal(local[1], 2);
  nearArr(localToWorld(local, home), p, 1e-9);
  const home0 = { yaw: 0 };
  assert.deepEqual(worldToLocal(p, home0), p);
  assert.deepEqual(localToWorld(p, home0), p);
  const q = localToWorld([0, 0, -2.2], { yaw: Math.PI / 2 });
  nearArr(q, [-2.2, 0, 0], 1e-9);
});

// ---- headset fixes: reach, recenter, remote grab, two-chat state machine ------------------------------------------------------

test('worldToLocal / localToWorld with a view origin: round trip, and the old yaw-only form is unchanged', () => {
  const home = { yaw: Math.PI / 2, pos: [1, 0, -2] };
  const p = [0.5, 1.2, -1.5];
  nearArr(worldToLocal(localToWorld(p, home), home), p, 1e-9);
  // a local point straight ahead (-z) of a space turned 90 deg left lands on the user's left, offset by the origin
  nearArr(localToWorld([0, 0, -1], home), [0, 0, -2], 1e-9);
  nearArr(localToWorld([0, 1, -1], { yaw: 0 }), [0, 1, -1], 1e-9);
  nearArr(worldToLocal([0, 1, -1], 0), [0, 1, -1], 1e-9);
  nearArr(localToWorld([1, 0, 0], { yaw: 0, pos: ['x', 0, 0] }), [1, 0, 0], 1e-9); // a bad pos is ignored
});

test('recenterHome: forward = where the head looks, origin under the head; the default arc then lies in front of it', () => {
  const home = recenterHome([1.5, 1.7, -0.5], Math.PI / 2);
  near(home.yaw, Math.PI / 2, 1e-9);
  assert.deepEqual(home.pos, [1.5, 0, -0.5]);
  // a point straight ahead in the space is straight ahead of the user
  const w = localToWorld([0, 1.6, -2], home);
  const fx = -Math.sin(Math.PI / 2),
    fz = -Math.cos(Math.PI / 2);
  nearArr([w[0] - 1.5, w[2] + 0.5], [fx * 2, fz * 2], 1e-3);
  near(recenterHome([0, 1.6, 0], (3 * Math.PI) / 2).yaw, -Math.PI / 2, 1e-9);
});

test('chatSlot / freeChatSlot: slots 42 deg apart, 1.2 m away, 0.3 m above the eyes, facing the head; a new chat never lands on an open one', () => {
  const head = [0.3, 1.6, 0.2];
  const s0 = chatSlot(head, 0, 0);
  nearArr(s0.pos, [0.3, 1.9, -1.0], 1e-3);
  const s1 = chatSlot(head, 0, 1),
    s2 = chatSlot(head, 0, 2),
    s3 = chatSlot(head, 0, 3);
  assert.ok(s1.pos[0] > s0.pos[0], 'second slot is to the right');
  assert.ok(s2.pos[0] < s0.pos[0], 'third slot is to the left');
  for (const s of [s0, s1, s2, s3])
    near(Math.hypot(s.pos[0] - head[0], s.pos[2] - head[2]), 1.2, 1e-3);
  near((Math.atan2(s1.pos[0] - head[0], -(s1.pos[2] - head[2])) * 180) / Math.PI, 42, 1e-2);
  assert.deepEqual(chatSlot(head, 0, 4), s0, 'index wraps');
  // facing: the panel normal points back at the head
  const yaw = yawOf(s1.rot);
  near(
    Math.sin(yaw),
    (head[0] - s1.pos[0]) / Math.hypot(head[0] - s1.pos[0], head[2] - s1.pos[2]),
    1e-3,
  );
  // free slots
  assert.equal(freeChatSlot(head, 0, []).index, 0);
  assert.equal(freeChatSlot(head, 0, [s0.pos]).index, 1);
  assert.equal(freeChatSlot(head, 0, [s0.pos, s1.pos]).index, 2);
  assert.equal(freeChatSlot(head, 0, [s0.pos, s1.pos, s2.pos]).index, 3);
  assert.equal(
    freeChatSlot(head, 0, [s0.pos, s1.pos, s2.pos, s3.pos]).index,
    0,
    'all taken: wraps',
  );
  // the user turned away: the slot in front of them is free again
  assert.equal(freeChatSlot(head, Math.PI, [s0.pos]).index, 0);
});

test('planChatOpen: focus an open chat, open a new one, evict the least recently focused at the cap', () => {
  const open = [
    { id: 'q1', ref: 'h/a', focusAt: 3 },
    { id: 'q2', ref: 'h/b', focusAt: 1 },
    { id: 'q3', ref: 'h/c', focusAt: 2, closed: true },
  ];
  assert.deepEqual(planChatOpen(open, 'h/a'), { kind: 'focus', id: 'q1', evict: null });
  assert.deepEqual(
    planChatOpen(open, 'h/c'),
    { kind: 'open', id: null, evict: null },
    'a closed chat does not count',
  );
  assert.deepEqual(planChatOpen([], 'h/x'), { kind: 'open', id: null, evict: null });
  const four = ['a', 'b', 'c', 'd'].map((x, i) => ({
    id: 'q' + x,
    ref: 'h/' + x,
    focusAt: 10 - i,
  }));
  assert.deepEqual(planChatOpen(four, 'h/e'), { kind: 'open', id: null, evict: 'qd' });
  assert.deepEqual(planChatOpen(four, 'h/b'), { kind: 'focus', id: 'qb', evict: null });
  assert.equal(planChatOpen(four.slice(0, 3), 'h/e').evict, null);
  assert.equal(planChatOpen(four, 'h/e', 5).evict, null);
  // a second and a third agent open next to the first, one after the other
  let st = [];
  for (const [i, ref] of ['h/a', 'h/b', 'h/c'].entries()) {
    const plan = planChatOpen(st, ref);
    assert.equal(plan.kind, 'open');
    st = st.concat({ id: 'p' + i, ref, focusAt: i });
  }
  assert.equal(st.length, 3);
});

test('remoteDragPos / pushPull / scalePanel: grab at a distance, keep the offset, clamp', () => {
  const ray = { origin: [0, 1.4, 0.5], dir: [0, 0, -1] };
  assert.deepEqual(remoteDragPos(ray, 2, null), [0, 1.4, -1.5]);
  assert.deepEqual(remoteDragPos(ray, 2, [0.1, -0.2, 0]), [0.1, 1.2, -1.5]);
  near(pushPull(2, 1, 0.1), 1.85, 1e-9); // stick forward (y > 0 is "up" on the pad) pulls it toward you
  near(pushPull(2, -1, 0.1), 2.15, 1e-9);
  assert.equal(pushPull(0.45, 1, 1), D.dragMin);
  assert.equal(pushPull(4.9, -1, 1), D.dragMax);
  assert.equal(pushPull(NaN, 0, 0.1), 1);
  near(scalePanel(1, 1, 0.1), Math.exp(0.08), 1e-4);
  near(scalePanel(scalePanel(1, 1, 0.1), -1, 0.1), 1, 1e-3);
  assert.equal(scalePanel(1, 1, 100), D.panelScaleMax);
  assert.equal(scalePanel(1, -1, 100), D.panelScaleMin);
});

test('graphPlaces: stored circles as they are, the rest on the graph spiral in order', () => {
  const pl = graphPlaces(
    [
      { id: 'a', n: 1 },
      { id: 'b', n: 3 },
      { id: 'c', n: 0 },
    ],
    { b: { x: 100, y: -40, r: 80 } },
  );
  assert.deepEqual(pl[1], [100, -40]);
  assert.ok(pl[0].every(Number.isFinite) && pl[2].every(Number.isFinite));
  assert.notDeepEqual(pl[0], pl[2]);
  assert.deepEqual(graphPlaces([{ id: 'a' }], null).length, 1);
});

test('sceneModel: a live master IS its project crystal: one octahedron agent, no duplicate orb', () => {
  const fleet = {
    hosts: [{ name: 'h', colour: 39 }],
    cards: ['m', 'b', 'c'].map((k) => card({ key: k, project_group: 'g1' })),
  };
  const gv = {
    groups: [{ id: 'g1', name: 'G', colour: 39, order: 1 }],
    projects: {
      items: [
        { id: 'p', name: 'Lead', group: 'g1', members: ['h/m', 'h/b', 'h/c'], master: 'h/m' },
      ],
    },
  };
  const m = sceneModel(fleet, gv, {}, { colour: () => '#fff' });
  const ms = m.agents.filter((a) => a.id === 'h/m');
  assert.equal(ms.length, 1, 'one entry for the master');
  assert.equal(ms[0].shape, 'octa');
  assert.equal(ms[0].master, true);
  assert.ok(m.agents.filter((a) => a.id !== 'h/m').every((a) => a.shape === 'orb'));
  assert.equal(m.projects[0].master, 'h/m');
  assert.deepEqual(ms[0].pos, m.projects[0].pos);
});

test('sceneModel: a dead or missing master falls back to the plain crystal; a collapsed project folds its members', () => {
  const cards = [
    card({ key: 'm', project_group: 'g1', state: 'dead' }),
    card({ key: 'b', project_group: 'g1' }),
    card({ key: 'c', project_group: 'g1', state: 'needs_permission' }),
  ];
  const gv = (over = {}) => ({
    groups: [{ id: 'g1', name: 'G', colour: 39, order: 1 }],
    projects: {
      items: [
        {
          id: 'p',
          name: 'Lead',
          group: 'g1',
          members: ['h/m', 'h/b', 'h/c'],
          master: 'h/m',
          ...over,
        },
      ],
    },
  });
  const dead = sceneModel({ hosts: [], cards }, gv(), {}, { colour: () => '#fff' });
  assert.equal(dead.projects[0].master, null);
  assert.ok(dead.agents.every((a) => a.shape === 'orb'));
  const live = cards.map((c) => (c.key === 'm' ? { ...c, state: 'working' } : c));
  const folded = sceneModel(
    { hosts: [], cards: live },
    gv({ collapsed: true }),
    {},
    { colour: () => '#fff' },
  );
  assert.deepEqual(
    folded.agents.map((a) => a.id),
    ['h/m'],
    'only the master is drawn',
  );
  assert.equal(folded.projects[0].collapsed, true);
  assert.equal(folded.projects[0].folded, 2);
  assert.equal(folded.projects[0].foldedNeeds, 1, 'the count badge turns red');
  const plain = sceneModel(
    { hosts: [], cards },
    gv({ collapsed: true, master: null }),
    {},
    { colour: () => '#fff' },
  );
  assert.deepEqual(
    plain.agents.map((a) => a.id),
    [],
    'a masterless folded project shows only its crystal',
  );
  assert.equal(plain.projects[0].folded, 2);
});

test('labelSet: a crowded focused group names only its nearest 40', () => {
  const agents = Array.from({ length: 120 }, (_, i) => ({
    id: 'a' + String(i).padStart(3, '0'),
    gid: 'g',
    pos: [i * 0.1, 1.6, -1],
    needs: false,
  }));
  const ids = labelSet({ agents }, { focusGid: 'g', head: [0, 1.6, 0] });
  assert.equal(ids.length, 40);
  assert.ok(ids.includes('a000') && !ids.includes('a119'));
});

test('a dropped panel tweens from its place to the ghost place: ends exact, turns the short way, eased', () => {
  const from = { pos: [0, 1.5, -1], rot: [0, 0, 0, 1], space: 'local-floor' };
  const to = { pos: [1, 1.5, -1], rot: yawQuat(Math.PI / 2), space: 'local-floor' };
  const a = tweenPlace(from, to, 0),
    b = tweenPlace(from, to, 1),
    m = tweenPlace(from, to, 0.5);
  assert.deepEqual(a.pos, from.pos);
  assert.ok(b.pos.every((v, i) => Math.abs(v - to.pos[i]) < 1e-9));
  assert.ok(Math.abs(yawOf(b.rot) - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(m.pos[0] - 0.5) < 1e-9);
  assert.ok(Math.abs(yawOf(m.rot) - Math.PI / 4) < 1e-6);
  assert.ok(tweenPlace(from, to, 0.1).pos[0] < 0.1); // eased in
  const neg = tweenPlace(from, { ...to, rot: to.rot.map((x) => -x) }, 0.5); // the same rotation written negated: still the short way
  assert.ok(Math.abs(yawOf(neg.rot) - Math.PI / 4) < 1e-6);
});

test('drops are judged where the spheres are drawn: an agent let go inside the sphere it is seen in never starts a new group', () => {
  const model = {
    groups: [
      { id: 'g1', r: 0.4, scale: 1, place: { pos: [0, 1.5, -2.5], rot: [0, 0, 0, 1] } },
      { id: 'g2', r: 0.3, scale: 1, place: { pos: [1.5, 1.5, -2.5], rot: [0, 0, 0, 1] } },
    ],
    projects: [{ id: 'p1', gid: 'g1', pos: [-0.15, 1.5, -2.5], members: [] }],
    agents: [{ id: 'h/a', gid: 'g1' }],
  };
  // g1 is drawn pulled into the workspace 0.85 m in front of the eye (its home is 2.5 m away)
  const drawn = { g1: { pos: [0, 1.3, -0.85], s: 0.5 } };
  const dm = drawnModel(model, drawn);
  const inside = [0.12, 1.32, -0.85]; // the crystal is drawn scaled too (at x -0.075), so the old spot 0.05 is within its snap
  assert.equal(
    dropTarget(inside, model).kind,
    'empty',
    'the old judgement: outside every saved home',
  );
  assert.deepEqual(dropTarget(inside, dm), { kind: 'group', gid: 'g1' });
  const a = dropAction(
    { kind: 'agent', id: 'h/a', from: [0, 1.3, -0.85], to: inside },
    dropTarget(inside, dm),
    dm,
  );
  assert.equal(a.op, 'offset');
  // released at the same place: nothing; outside every drawn sphere: the new-group flow; in another sphere: a move
  assert.equal(
    dropAction({ kind: 'agent', id: 'h/a', from: inside, to: inside }, dropTarget(inside, dm), dm)
      .op,
    'none',
  );
  const out = [0.6, 1.3, -0.85];
  assert.equal(
    dropAction({ kind: 'agent', id: 'h/a', from: inside, to: out }, dropTarget(out, dm), dm).op,
    'newgroup',
  );
  assert.equal(
    dropAction(
      { kind: 'agent', id: 'h/a', from: inside, to: [1.5, 1.5, -2.5] },
      dropTarget([1.5, 1.5, -2.5], dm),
      dm,
    ).op,
    'move',
  );
  // projects move with their group; the input model is untouched
  assert.deepEqual(
    dm.projects[0].pos.map((x) => Math.round(x * 1e4) / 1e4),
    [-0.075, 1.3, -0.85],
  );
  assert.deepEqual(model.groups[0].place.pos, [0, 1.5, -2.5]);
  assert.equal(drawnModel(model, null), model);
});

// the user-space test from the distance NOW; a pulled group counts only by where it is
// the user space from the distance and the drawn size NOW; no focus, no pulled flag
test('agents are targets of their own only while their group is in the user space, never from afar (tapped or pulled or not)', () => {
  const U = USER;
  assert.equal(
    agentTargetable({ eyeDist: 5, radius: 0.4 }),
    false,
    'a far sphere: only the sphere',
  );
  assert.equal(
    agentTargetable({ eyeDist: 5, radius: 0.4, groupPulled: true, selected: true }),
    false,
    'tapped or pulled: still far',
  );
  assert.equal(
    agentTargetable({ eyeDist: U.reach - 0.01, radius: 0.2 }),
    true,
    'within reach of its centre',
  );
  assert.equal(agentTargetable({ eyeDist: 0.9, radius: 1.0 }), true, 'the eye inside it');
  assert.equal(
    agentTargetable({ eyeDist: 2.0, radius: 1.6 }),
    true,
    'a scaled-up sphere whose glass is within surfM',
  );
  assert.equal(
    agentTargetable({ eyeDist: 0.6 + U.surfM + 0.3, radius: 0.6 }),
    false,
    'past reach and past surfM of the glass',
  );
  assert.equal(
    agentTargetable({ eyeDist: 3, radius: 0.3, master: true }),
    true,
    'a master is its crystal',
  );
  assert.equal(agentTargetable(), false);
  assert.equal(userSpace(0.5, 0.3), true);
  assert.equal(userSpace(5, 0.4), false);
  assert.equal(userSpace(Infinity, 1), false);
  // the same group: near while it sits at the hand, far once thrown away, near again when it comes back (recomputed, no flag)
  assert.deepEqual(
    [0.7, 1.4, 3.5, 5, 0.7].map((d) => userSpace(d, 0.35)),
    [true, false, false, false, true],
  );
  // the tuning moves the edge
  assert.equal(userSpace(1.5, 0.3, { reach: 1.6, surfM: 0 }), true);
});

test('stickPanel: grip = distance only, grip + trigger = scale only; dead zone; limits', () => {
  const r = stickPanel({ dist: 1.2, scale: 1 }, { y: -1, dt: 0.1 });
  assert.equal(r.scale, 1);
  assert.ok(Math.abs(r.dist - (1.2 + STICK.distRate * 0.1)) < 1e-9, 'up = farther');
  const t = stickPanel({ dist: 1.2, scale: 1 }, { y: -1, dt: 0.1, trig: true });
  assert.equal(t.dist, 1.2);
  assert.ok(t.scale > 1, 'up = bigger');
  assert.ok(
    stickPanel({ dist: 1.2, scale: 1 }, { y: 1, dt: 0.1, trig: true }).scale < 1,
    'down = smaller',
  );
  assert.deepEqual(
    stickPanel({ dist: 1.2, scale: 1 }, { y: 0.15, dt: 0.1 }),
    { dist: 1.2, scale: 1 },
    'inside the dead zone',
  );
  assert.equal(stickPanel({ dist: 4.9, scale: 1 }, { y: -1, dt: 1 }).dist, D.dragMax);
  assert.equal(stickPanel({ dist: 0.5, scale: 1 }, { y: 1, dt: 1 }).dist, D.dragMin);
  assert.equal(
    stickPanel({ dist: 1, scale: 1.5 }, { y: -1, dt: 5, trig: true }).scale,
    D.panelScaleMax,
  );
  assert.equal(
    stickPanel({ dist: 1, scale: 0.6 }, { y: 1, dt: 5, trig: true }).scale,
    D.panelScaleMin,
  );
  assert.deepEqual(scaleAbout([0.1, -0.2, 0], 2), [0.2, -0.4, 0]);
});

test('roomState names the state, the main Room-page button and the prompt', () => {
  const none = roomState(null);
  assert.equal(none.state, 'none');
  assert.match(none.label, /^Room .*no room/);
  assert.equal(none.accent, true);
  assert.equal(none.prompt, null);
  const fresh = roomState({ name: 'Sample', calib: null }, 'unaligned');
  assert.equal(fresh.state, 'uncalibrated');
  assert.match(fresh.label, /Sample · not calibrated/);
  assert.deepEqual(fresh.primary, { label: 'Calibrate room', mode: 'create' });
  assert.match(fresh.prompt, /not calibrated/);
  const one = roomState({ name: 'Sample', calib: { points: [{}] } }, 'unaligned');
  assert.equal(one.state, 'uncalibrated', 'one point is no calibration');
  const cal = roomState({ name: 'Sample', calib: { points: [{}, {}] } }, 'unaligned');
  assert.equal(cal.state, 'unaligned');
  assert.equal(cal.primary.label, 'Align room');
  assert.equal(cal.accent, true);
  for (const code of ['calibrated', 'anchored', 'stage', 'needs-check']) {
    const ok = roomState({ name: 'Sample', calib: { points: [{}, {}, {}] } }, code);
    assert.equal(ok.state, 'aligned', code);
    assert.equal(ok.accent, false);
    assert.equal(ok.prompt, null);
    assert.match(ok.label, /aligned/);
  }
  assert.ok(
    WIZARD_INTRO.some((t) => /0\.5 m/.test(t)) &&
      WIZARD_INTRO.some((t) => /white dot/.test(t)) &&
      WIZARD_INTRO.some((t) => /Undo/.test(t)),
  );
});
test('auto-lite is off by default, switches on above 40 ms p95 when enabled, and lowers the rasters', () => {
  const keep = { ...RASTER },
    keepL = { ...RASTER_LITE };
  try {
    assert.equal(autoLiteDue({ p95: 80 }), false, 'off by default');
    RASTER.autoLite = 1;
    assert.equal(autoLiteDue({ p95: 35 }), false);
    assert.equal(autoLiteDue({ p95: 41 }), true);
    assert.equal(rasterPx('chatFocus'), 2560);
    RASTER_LITE.on = true;
    assert.equal(rasterPx('chatFocus'), 1536);
    assert.equal(rasterPx('chat'), 1024);
    assert.equal(rasterPx('menu'), 1536);
    RASTER.chatPx = 768;
    assert.equal(rasterPx('chat'), 768, 'never above what the slider asks');
    assert.equal(autoLiteDue({ p95: 90 }), false, 'once');
  } finally {
    Object.assign(RASTER, keep);
    Object.assign(RASTER_LITE, keepL);
  }
});

test('the AR / sharpness defaults of RASTER', () => {
  assert.equal(RASTER.ppd, 40);
  assert.equal(RASTER.arLite, 1);
  assert.equal(RASTER.fbScaleAr, 1.2);
  assert.equal(RASTER.uploadMpx, 4);
  assert.equal(RASTER.fbScale, 1.5, 'the VR render scale is unchanged');
});

// ---- 3D layouts, breathing mirror, localOffset with br --------------------------------

test('LAYOUT3D defaults and hash01 matches look.phaseOf', async () => {
  assert.deepEqual(LAYOUT3D, { on: 1, ringZ: 0.45, capDeg: 110, spread: 1, gap: 0.13 });
  const K = await import('../../src/orberad_xr/static/scene/look.js');
  for (const id of ['p1', 'g:g1', '', null, 'hello/world']) assert.equal(hash01(id), K.phaseOf(id));
});

test('LAYOUT3D.on 0 reproduces the flat-ring sceneModel fixture', () => {
  const fx = JSON.parse(readFileSync(new URL('./fixtures/layout.json', import.meta.url), 'utf8'));
  const prev = LAYOUT3D.on;
  try {
    LAYOUT3D.on = 0;
    const out = sceneModel(fx.input.fleet, fx.input.groupsView, fx.input.layout, {
      colour: (n) => fx.input.colours[String(n)] || '#8b93a3',
      focusGid: fx.input.opts.focusGid,
    });
    assert.deepEqual(out, fx.output);
    // the input of gen/layout.mjs: groups g1..g4, 5 + 2 + 8 + 0 agents, one project
    assert.equal(out.groups.length, 4);
    assert.equal(out.agents.length, 15);
    assert.equal(out.projects.length, 1);
  } finally {
    LAYOUT3D.on = prev;
  }
});

test('capSpots is deterministic, inside rinMax, and a cap for m >= 4 is not coplanar', () => {
  const head = [0.18, 0.12, -0.14],
    rinMax = 0.55,
    clear = 0.13,
    pid = 'p1';
  for (const m of [4, 5, 6, 10]) {
    const { rho, pts } = capSpots(m, head, rinMax, clear, pid);
    assert.equal(pts.length, m);
    assert.ok(rho >= clear);
    assert.deepEqual(capSpots(m, head, rinMax, clear, pid), { rho, pts });
    for (const p of pts) assert.ok(Math.hypot(...p) <= rinMax + 1e-4, `inside rinMax: ${p}`);
    // a flat cap would have zero volume: the first four ring points are a 3D tetrahedron
    const [a, b, c, d] = pts;
    const v1 = b.map((v, i) => v - a[i]),
      v2 = c.map((v, i) => v - a[i]),
      v3 = d.map((v, i) => v - a[i]);
    const cr = [
      v1[1] * v2[2] - v1[2] * v2[1],
      v1[2] * v2[0] - v1[0] * v2[2],
      v1[0] * v2[1] - v1[1] * v2[0],
    ];
    const vol = Math.abs(cr[0] * v3[0] + cr[1] * v3[1] + cr[2] * v3[2]) / 6;
    assert.ok(vol > 0.05 * rho ** 3, `m=${m} volume ${vol} vs rho^3 ${rho ** 3}`);
  }
  // a head near the glass clamps every member onto the inner surface
  const high = capSpots(4, [0.5, 0, 0], 0.5, clear, 'p2');
  for (const p of high.pts) assert.ok(Math.hypot(...p) <= 0.5 + 1e-4);
  // empty ring still reserves the clear radius
  assert.deepEqual(capSpots(0, head, rinMax, clear, pid).pts, []);
  assert.ok(capSpots(0, head, rinMax, clear, pid).rho >= clear);
});

test('sceneModel lays project members out in 3D on the cap (LAYOUT3D on)', () => {
  const fleet = {
    hosts: [{ name: 'h', colour: 39 }],
    cards: ['m', 'b', 'c', 'd'].map((k) => card({ key: k, project_group: 'g1' })),
  };
  const gv = {
    groups: [{ id: 'g1', name: 'G', colour: 39, order: 1 }],
    projects: {
      items: [
        { id: 'p', name: 'P', group: 'g1', members: ['h/m', 'h/b', 'h/c', 'h/d'], master: 'h/m' },
      ],
    },
  };
  const m = sceneModel(fleet, gv, {}, { colour: () => '#fff' });
  const p = m.projects[0],
    g = m.groups[0];
  const byId = Object.fromEntries(m.agents.map((a) => [a.id, a]));
  nearArr(byId['h/m'].pos, p.pos, 1e-3);
  assert.equal(p.ring, capSpots(3, [0, 0, 0], 0, projectRingR(0, true), 'p').rho);
  for (const id of ['h/b', 'h/c', 'h/d']) {
    assert.ok(dist3(byId[id].pos, g.place.pos) + D.orbR <= g.r + 1e-6, id + ' inside the sphere');
  }
  const pts = ['h/b', 'h/c', 'h/d'].map((id) => byId[id].pos);
  const [a, b, c, d] = [p.pos, ...pts];
  const v1 = b.map((v, i) => v - a[i]),
    v2 = c.map((v, i) => v - a[i]),
    v3 = d.map((v, i) => v - a[i]);
  const cr = [
    v1[1] * v2[2] - v1[2] * v2[1],
    v1[2] * v2[0] - v1[0] * v2[2],
    v1[0] * v2[1] - v1[1] * v2[0],
  ];
  const vol = Math.abs(cr[0] * v3[0] + cr[1] * v3[1] + cr[2] * v3[2]) / 6;
  assert.ok(vol > 1e-6, `master and members are not coplanar: ${vol}`);
});

test('localOffset divides by scale * (1 + br) and round-trips', () => {
  const off = [0.1, -0.2, 0.05];
  const yaw = 0.4;
  const q = [0, Math.sin(0.15), 0, Math.cos(0.15)];
  const g = {
    place: { pos: [0.3, 1.2, -2], rot: yawQuat(yaw) },
    scale: 2,
    q: [[0, 0, 0, 1], q, q],
    br: [0, 0.03, -0.02],
  };
  const c = g.place.pos;
  const rotY = [
    off[0] * Math.cos(yaw) + off[2] * Math.sin(yaw),
    off[1],
    -off[0] * Math.sin(yaw) + off[2] * Math.cos(yaw),
  ];
  const rv = qrot(q, rotY);
  const atOf = (br) => [0, 1, 2].map((i) => c[i] + rv[i] * g.scale * (1 + br));
  const back = localOffset(atOf(0.03), g, 1);
  for (let i = 0; i < 3; i++) near(back[i], off[i], 2e-4, 'br round trip');
  // the same world point on layer 2 sees br[2] = -0.02 (smaller correction)
  const back2 = localOffset(atOf(0.03), g, 2);
  near(back2[0], off[0] * (1.03 / 0.98), 3e-4, 'layer 2 uses its own br');
  // no br: the old scale-only transform
  const g0 = { ...g, br: undefined };
  const at0 = atOf(0.03).map((v, i) => c[i] + rv[i] * g.scale);
  for (let i = 0; i < 3; i++) near(localOffset(at0, g0, 1)[i], off[i], 2e-4, 'no br');
});
