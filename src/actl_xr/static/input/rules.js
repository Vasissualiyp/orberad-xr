import { D, STICK } from '../kernel/dims.js';
import { finite, r4, rotBetween, rotateYVec, yawOf } from '../math/geom.js';
import { qinv, qrot } from '../math/near.js';
import { gripOrder } from '../math/target.js';

// What a ray or a cone aims at. The ray's own agent hit wins whenever that agent is targetable (never its
// sphere); an agent that is not targetable stands for its sphere; with no agent on the ray, the cone's pick (Gravity / Alyx) or the
// ray's hit. -> {kind: 'agent'|'group'|..., id} or null
export function pickTarget({
  rayHit = null,
  cone = null,
  open = () => true,
  groupOf = () => null,
} = {}) {
  if (rayHit && rayHit.kind === 'agent') {
    if (open(rayHit.id)) return { kind: 'agent', id: rayHit.id };
    const gid = groupOf(rayHit.id);
    return gid != null ? { kind: 'group', id: gid } : null;
  }
  if (rayHit && rayHit.kind && rayHit.kind !== 'none' && rayHit.kind !== 'group')
    return { kind: rayHit.kind, id: rayHit.id };
  if (cone) return { kind: cone.kind, id: cone.id };
  return rayHit && rayHit.kind === 'group' ? { kind: 'group', id: rayHit.id } : null;
}

// What this hand's GRIP takes now, which is also exactly what is highlighted (what you see is what you grab).
// `near`: the hand's near target (near.nearTarget over the TARGETABLE agents, each with its grab padding NEAR.agentPad, the crystals,
// the spheres with their grab buffer, the panels); `rayHit`: the ray's hit (an untargetable agent already stands for its sphere).
//   - a near target wins: a hand within an agent's padding takes the agent, inside / at a sphere the sphere;
//   - the ray on an agent NOT within the hand's padding is its SPHERE for the grip and the highlight (before, it showed the agent and
//     the grip then took the sphere); the agent stays on the hit as `agent` for the trigger, whose press on it opens its chat;
//   - otherwise the ray's hit.
// -> {grip: {kind, id, via: 'near'|'ray'} | null, hover: the hit the input machine sees, show: the hit drawn as hovered (null when the
// near target is the highlight)}
const GRABBABLE = new Set(['agent', 'group', 'project', 'panel', 'button']);

export function grabTarget({
  near = null,
  rayHit = null,
  groupOf = () => null,
  centerOf = () => null,
} = {}) {
  let hover = rayHit || null;
  const nearAgent = near && near.kind === 'agent' ? near.id : null;
  const nearProject = near && near.kind === 'project' ? near.id : null;
  if (hover && hover.kind === 'agent' && hover.id !== nearAgent) {
    const gid = groupOf(hover.id);
    // The converted hit is the SPHERE's: its centre is the sphere's, never the agent's (the drag took the agent's spot)
    const c = gid != null ? centerOf('group', gid) : null;
    hover =
      gid != null
        ? {
            ...hover,
            kind: 'group',
            id: gid,
            agent: hover.id,
            ...(Array.isArray(c) ? { center: c } : {}),
          }
        : { kind: 'none', agent: hover.id };
  } else if (hover && hover.kind === 'project' && hover.id !== nearProject) {
    // a project is padded like an agent: the ray on one outside the hand's padding is its sphere
    const gid = groupOf(hover.id);
    const c = gid != null ? centerOf('group', gid) : null;
    if (gid != null)
      hover = {
        ...hover,
        kind: 'group',
        id: gid,
        project: hover.id,
        pcenter: hover.center,
        ...(Array.isArray(c) ? { center: c } : {}),
      };
  }
  // One order for the grip (agent / project near, near panel, panel on the ray, then the sphere, then the other hits)
  const grip = gripOrder({
    near: near && near.kind ? near : null,
    ray: hover && GRABBABLE.has(hover.kind) ? hover : null,
  });
  const panelOnRay = !!(hover && (hover.kind === 'panel' || hover.kind === 'button'));
  const show =
    near &&
    hover &&
    !panelOnRay &&
    (hover.kind === 'group' || hover.kind === 'agent' || hover.kind === 'project') &&
    !(hover.kind === near.kind && hover.id === near.id)
      ? null
      : hover;
  return { grip, hover, show };
}

// The trigger's one rule table (every aim mode, every place): what a press-release and a hold do to the hit under
// the trigger at the press. The trigger NEVER moves an agent. click: chat | fold | select | deselect | press; hold: none | carry |
// spin | ray-drag | project-drag | panel-drag
export function triggerRule({ aim = 'ray', kind = 'none', near = false, master = false } = {}) {
  if (kind === 'agent' || master) return { click: 'chat', hold: 'none' };
  if (kind === 'project') return { click: 'fold', hold: 'project-drag' };
  if (kind === 'group') {
    if (near) return { click: 'select', hold: 'carry' };
    return aim === 'ray'
      ? { click: 'select', hold: 'spin' }
      : { click: 'select', hold: 'ray-drag' };
  }
  if (kind === 'button' || kind === 'panel') return { click: 'press', hold: 'panel-drag' };
  return { click: 'deselect', hold: 'none' };
}

// a source that is a tracked hand and not a controller that also carries fingers (>= 2 gamepad buttons)
export const isPureHand = (src) =>
  !!(src && src.hand) &&
  !(src.gamepad && Array.isArray(src.gamepad.buttons) && src.gamepad.buttons.length >= 2);

// the offset (the group's yaw frame, as stored) that the scene redraws at `at`: the inverse of the drawn transform
// centre + R(q[layer]) * rotY(off, yaw) * scale. g = a drawnModel group {place: {pos, rot}, scale, q?}
export function localOffset(at, g, layer = 0) {
  const c = g.place.pos,
    s0 = Number(g.scale) > 0 ? Number(g.scale) : 1;
  const br =
    Array.isArray(g.br) && g.br.length >= 3 && g.br.every(finite) ? Number(g.br[layer]) || 0 : 0;
  const s = s0 * (1 + br);
  let w = [(at[0] - c[0]) / s, (at[1] - c[1]) / s, (at[2] - c[2]) / s];
  const q = Array.isArray(g.q) ? g.q[layer] : null;
  if (Array.isArray(q) && q.length === 4 && q.every(finite)) w = qrot(qinv(q), w);
  const off = rotateYVec(w, -yawOf(g.place.rot));
  return off.map((v) => r4(Math.max(-1, Math.min(1, v))));
}

// What a button does to a target, in every aim mode. `near`: the target's group is in the user
// space (userSpace). Trigger = select, or move a SPHERE; grip = move anything; the flick gestures only for far spheres.
//   'select'   an agent: the chat opens on the release (a held trigger moves nothing)
//   'carry'    a sphere in the user space: the plain 1:1 ray carry (no flick, no throw; the release coasts)
//   'spin'     Ray mode, a far sphere by the trigger: the glass turns, held still it becomes the ray drag (a coast on release)
//   'ray-drag' Gravity / Alyx, a far sphere by the trigger: the precise ray drag (a coast on release)
//   'drag'     the grip on an agent: carried (ghost), the drop rules decide (a new group only outside its sphere)
//   'flick'    Ray mode, the grip on a far sphere: the ray carry with the held flick (pull / home) and the throw rule on release
//   'gravity'  Gravity, the grip on a far sphere: the lock and carry, the flick classifier on release
//   'alyx'     Alyx, the grip on a far sphere: it stays put, the release decides (pull / nudge)
export function inputRule({ aim = 'ray', button = 'trigger', kind = 'group', near = false } = {}) {
  if (kind === 'agent') return button === 'trigger' ? 'select' : 'drag';
  if (kind !== 'group') return button === 'trigger' ? 'select' : 'drag';
  if (near) return 'carry';
  if (button === 'trigger') return aim === 'ray' ? 'spin' : 'ray-drag';
  return aim === 'gravity' ? 'gravity' : aim === 'alyx' ? 'alyx' : 'flick';
}

// Remote grab: the grabbed thing rides the ray at the distance it was hit (stick y pushes/pulls), keeping the offset from the hit point.
// The grabbed thing rides the ray RIGIDLY: its offset from the grab point turns with the ray (the rotation that
// takes the ray's direction at the grab, dir0, to its direction now), so a near sphere keeps its place relative to the controller when
// the wrist turns (a world-fixed offset swung a sphere around the hand, behind it). No dir0: the offset stays as it was.
export function remoteDragPos(ray, dist, off, dir0 = null) {
  const o0 = off && off.length === 3 ? off : [0, 0, 0];
  const o = Array.isArray(dir0) ? rotBetween(dir0, ray.dir, o0) : o0;
  return [
    r4(ray.origin[0] + ray.dir[0] * dist + o[0]),
    r4(ray.origin[1] + ray.dir[1] * dist + o[1]),
    r4(ray.origin[2] + ray.dir[2] * dist + o[2]),
  ];
}

export function pushPull(dist, y, dt) {
  const d =
    (Number.isFinite(dist) ? dist : 1) - (Number(y) || 0) * D.stickSpeed * (Number(dt) || 0);
  return Math.max(D.dragMin, Math.min(D.dragMax, d));
}

export function scalePanel(scale, x, dt) {
  const k =
    (Number.isFinite(scale) ? scale : 1) * Math.exp((Number(x) || 0) * 0.8 * (Number(dt) || 0));
  return r4(Math.max(D.panelScaleMin, Math.min(D.panelScaleMax, k)));
}

export function stickPanel(
  { dist = 1, scale = 1 } = {},
  { y = 0, dt = 0, trig = false } = {},
  { minS = D.panelScaleMin, maxS = D.panelScaleMax } = {},
) {
  const yy = Number(y) || 0,
    t = Math.max(0, Number(dt) || 0);
  const live =
    Math.abs(yy) < STICK.dead
      ? 0
      : (Math.sign(yy) * (Math.abs(yy) - STICK.dead)) / (1 - STICK.dead);
  const d0 = Number.isFinite(dist) ? dist : 1,
    s0 = Number.isFinite(scale) ? scale : 1;
  if (!live) return { dist: d0, scale: s0 };
  if (trig)
    return {
      dist: d0,
      scale: r4(Math.max(minS, Math.min(maxS, s0 * Math.exp(-live * STICK.scaleRate * t)))),
    };
  return {
    dist: Math.max(D.dragMin, Math.min(D.dragMax, d0 - live * STICK.distRate * t)),
    scale: s0,
  };
}

// Which gamepad axes are the thumbstick. xr-standard puts it on axes[2]/[3] (a touchpad on [0]/[1]); some
// runtimes and profiles report it on [0]/[1] even with four axes. The pair that is deflected more wins (a tie: [2]/[3] when there are
// four). -> {x, y, i: the index of the pair's first axis (0 or 2), or -1 with no axes}
export function stickAxes(axes) {
  const a = Array.isArray(axes)
    ? axes.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0))
    : [];
  if (a.length < 2) return { x: 0, y: 0, i: -1 };
  const lo = { x: a[0], y: a[1], i: 0 };
  if (a.length < 4) return lo;
  const hi = { x: a[2], y: a[3], i: 2 };
  return Math.hypot(lo.x, lo.y) > Math.hypot(hi.x, hi.y) ? lo : hi;
}

// one rule for "this controller is busy". A hand that holds, drags, resizes or turns anything (a panel, a sphere, a room
// object, a two-hand gesture, a trigger drag) produces no hover effects and no activations on OTHER objects; the other, empty hand
// still hovers. `s` carries the per-hand state maps of ctl (hand -> truthy while held) and the two-hand records ({hands: [a, b]}).
const HAND_MAPS = [
  'drag',
  'panelCarry',
  'panelGrabs',
  'carried',
  'bodyDrags',
  'nearGrabs',
  'gravHolds',
  'alyxHolds',
  'scrollGrabs',
  'spins',
  'facings',
  'held',
];

export function handIdle(hand, s = {}) {
  const h = String(hand || 'mouse');
  const st = s || {};
  for (const k of HAND_MAPS) {
    const m = st[k];
    if (m && typeof m === 'object' && m[h]) return false;
  }
  for (const k of ['panelRs', 'pinchSt', 'two']) {
    const v = st[k];
    if (v && Array.isArray(v.hands) && v.hands.includes(h)) return false;
  }
  return true;
}

// the highlight a busy hand may still show: the thing it holds (flagged held / grav / near) and, while a trigger drag runs, its drop target
export function busyHoverOk(hit, dragging = false) {
  if (!hit) return false;
  return !!(hit.held || hit.grav || hit.near || dragging);
}
