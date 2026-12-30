import { controllerRay, objPosOf } from './aim.js';
import { ctrlOf, hap, holdBody, noteFly, pulledPlace, releaseBody } from './hold.js';
import { bodyOf, isPulled, layoutOp, pull, unpull } from './save.js';
import { dist3, noneHit, rotY } from './start.js';
import { homeObj, homeYaw, localHead } from './view.js';
import * as xralyx from '../grab/alyx.js';
import * as arc from '../grab/arc.js';
import * as gravity from '../grab/gravity.js';
import * as xrimmerse from '../grab/immerse.js';
import * as xrscale from '../grab/scale.js';
import { localToWorld, worldToLocal } from '../math/geom.js';

function gravCandidates(ctl) {
  if (ctl.gravCandsFrame === ctl.frames && ctl.gravCands) return ctl.gravCands;
  ctl.gravCandsFrame = ctl.frames;
  const all = typeof ctl.scene.nearCandidates === 'function' ? ctl.scene.nearCandidates() : [];
  ctl.gravCands = all.filter((c) => c.kind === 'group'); // an agent is the grip's only within its padding (the near target)
  return ctl.gravCands;
}

export function setGravTarget(ctl, hand, t) {
  const prev = ctl.gravTargets[hand] || null;
  if ((prev && prev.kind) === (t && t.kind) && (prev && prev.id) === (t && t.id)) return;
  ctl.gravTargets[hand] = t || null;
  if (!ctl.gravHolds[hand] && !ctl.alyxHolds[hand]) {
    try {
      ctl.scene.setLock(hand + ':grav', t ? { kind: t.kind, id: t.id } : null);
    } catch {
      /* ignore */
    }
  }
  try {
    ctl.hx.hover(hand, t, 'grav');
  } catch {
    /* no haptics */
  } // a tick on every new highlight, by kind
}

function gravExclude(ctl, hand) {
  const out = new Set();
  for (const [h, g] of Object.entries(ctl.gravHolds))
    if (h !== hand && g) out.add(g.kind + ':' + g.id);
  for (const [h, g] of Object.entries(ctl.alyxHolds))
    if (h !== hand && g) out.add(g.kind + ':' + g.id);
  return out;
}

// a panel on the line from the ray origin to the target's centre, nearer than its glass (local coordinates in, scene picks in world)
function coneOccluded(ctl, ray, t) {
  if (typeof ctl.scene.pickAll !== 'function') return false;
  const pos = objPosOf(ctl, t.kind, t.id);
  if (!pos) return false;
  const c = gravCandidates(ctl).find((x) => x.kind === t.kind && x.id === t.id);
  const d = [0, 1, 2].map((i) => pos[i] - ray.origin[i]),
    dist = Math.hypot(d[0], d[1], d[2]);
  if (!(dist > 1e-6)) return false;
  try {
    const o = localToWorld(ray.origin, homeObj(ctl)),
      w = localToWorld(pos, homeObj(ctl));
    const all = ctl.scene.pickAll(o, [w[0] - o[0], w[1] - o[1], w[2] - o[2]]);
    return !!(all && all.panel && all.panel.dist < dist - ((c && c.r) || 0));
  } catch {
    return false;
  }
}

// the ray's hit in gravity mode: panels and buttons as always; spheres and agents only through the cone
export function gravHover(ctl, ctrl, hit, ray) {
  const hand = ctrl.hand;
  if (ctl.gravHolds[hand])
    return {
      hit: {
        kind: ctl.gravHolds[hand].kind,
        id: ctl.gravHolds[hand].id,
        point: objPosOf(ctl, ctl.gravHolds[hand].kind, ctl.gravHolds[hand].id).slice(),
        dist: 1,
        grav: true,
      },
      hidden: true,
    };
  if (ctl.alyxHolds[hand])
    return {
      hit: {
        kind: ctl.alyxHolds[hand].kind,
        id: ctl.alyxHolds[hand].id,
        point: ctl.alyxHolds[hand].pos0.slice(),
        dist: 1,
        grav: true,
      },
      hidden: true,
    };
  // a panel on the ray (any: chat, menu, room and kind pages) is the target: no cone sphere behind it takes the grip (no cone
  // through the menu either: the ray on the menu is the menu)
  if (hit && (hit.kind === 'panel' || hit.kind === 'button' || hit.kind === 'project')) {
    setGravTarget(ctl, hand, null);
    return { hit, hidden: false };
  }
  // the ray on an agent: the agent when the hand is within its padding, else its sphere (input/rules.js grabTarget); the beam
  // shows it, and the trigger still opens that agent's chat (hit.agent)
  if (hit && hit.kind === 'agent') {
    setGravTarget(ctl, hand, { kind: 'agent', id: hit.id });
    return { hit: { ...hit, grav: true }, hidden: false };
  }
  if (hit && hit.kind === 'group' && (hit.agent || hit.project)) {
    setGravTarget(ctl, hand, { kind: 'group', id: hit.id });
    return {
      hit: { ...hit, center: objPosOf(ctl, 'group', hit.id).slice(), grav: true },
      hidden: false,
    };
  }
  let t = gravity.coneTarget(
    ray,
    gravCandidates(ctl),
    ctl.gravTargets[hand],
    gravExclude(ctl, hand),
  );
  // a cone-only pick (the ray misses its glass) whose line of sight from the hand is cut by a panel is no target: a sphere behind a
  // panel never takes the input, also when the ray passes just beside the panel
  if (t && !(hit && hit.kind === t.kind && hit.id === t.id) && coneOccluded(ctl, ray, t)) t = null;
  setGravTarget(ctl, hand, t);
  if (!t) return { hit: noneHit(), hidden: false };
  const pos = objPosOf(ctl, t.kind, t.id);
  // the spot on the ray nearest the centre: a trigger's ray drag keeps the sphere's offset from the beam, no jump onto it
  const dl = Math.hypot(ray.dir[0], ray.dir[1], ray.dir[2]) || 1,
    dir = ray.dir.map((x) => x / dl);
  const along = Math.max(
    0.3,
    (pos[0] - ray.origin[0]) * dir[0] +
      (pos[1] - ray.origin[1]) * dir[1] +
      (pos[2] - ray.origin[2]) * dir[2],
  );
  const point = [0, 1, 2].map((i) => ray.origin[i] + dir[i] * along);
  // while the trigger drags it by the ray, the beam shows (it moves exactly with the beam)
  const dragging = !!(ctl.inputSt.drag && ctl.inputSt.drag[hand]);
  return {
    hit: { kind: t.kind, id: t.id, point, center: pos.slice(), dist: along, grav: true },
    hidden: !dragging,
  };
}

// the local ray of a hand now (for the carry)
export function localRayOf(ctl, hand) {
  const c = ctrlOf(ctl, hand);
  if (!c) return ctl.lastRay[hand] || null;
  const r = controllerRay(ctl, c);
  return { origin: worldToLocal(r.origin, homeObj(ctl)), dir: rotY(r.dir, -homeYaw(ctl)) };
}

export function startGrav(ctl, ctrl) {
  const hand = ctrl.hand,
    t = ctl.gravTargets[hand];
  if (ctl.ro || !t || ctl.gravHolds[hand]) return false;
  const pos = objPosOf(ctl, t.kind, t.id);
  const ray = localRayOf(ctl, hand);
  if (!ray || !pos) return false;
  // the lock carries the REAL object along the ray: no tether limit, no stand-in
  ctl.gravHolds[hand] = {
    kind: t.kind,
    id: t.id,
    carry: gravity.carryStart(pos, ray),
    body: !!bodyOf(ctl, t.kind, t.id),
    fl: {},
  };
  (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
  try {
    ctl.scene.setLock(hand + ':grav', null);
    ctl.scene.setLock(hand, { kind: t.kind, id: t.id });
  } catch {
    /* ignore */
  }
  ctl.hx.grab(hand, t.kind);
  ctl.dlog.add('space', 'gravity lock ' + t.kind + ' ' + t.id);
  return true;
}

export function gravTick(ctl, dt, now = Date.now()) {
  for (const hand of Object.keys(ctl.gravHolds)) {
    const g = ctl.gravHolds[hand],
      ray = localRayOf(ctl, hand);
    if (!g || !ray) continue;
    g.carry = gravity.carryStep(g.carry, ray, dt);
    if (g.body) holdBody(ctl, hand, g.kind, g.id, g.carry.pos);
    // Alyx fires the pull on the flick itself: while the grip is held, the moment the speed toward the head peaks
    if (ctl.ro || now - (ctl.flickAt[hand] || 0) < gravity.FLICK2.cooldownMs) continue;
    const pulled = isPulled(ctl, g.id);
    const r = gravity.holdFlick(g.fl, ctl.samples[hand] || [], localHead(ctl).pos, {
      allowHome: pulled,
      now,
    });
    g.fl = r.st;
    if (!r.fire || (r.fire === 'pull' && pulled)) continue;
    ctl.dlog.add('flick', gravity.flickLine(hand, r) + ' (held, gravity)');
    ctl.flickAt[hand] = now;
    endGrav(ctl, hand, true);
    const done =
      r.fire === 'pull' ? pull(ctl, g.kind, g.id, 'gravity') : unpull(ctl, g.kind, g.id, 'gravity');
    if (done) {
      hap(ctl, r.fire === 'pull' ? 'pull' : 'home', hand);
      noteFly(ctl, hand, g.kind, g.id);
    }
    ctl.lastGrav[hand] = {
      kind: g.kind,
      id: g.id,
      release: done ? r.fire : null,
      held: true,
      why: r.why,
    };
  }
}

export function endGrav(ctl, hand, quiet = false) {
  const g = ctl.gravHolds[hand];
  delete ctl.gravHolds[hand];
  if (!g) return null;
  try {
    ctl.scene.setLock(hand, null);
  } catch {
    /* ignore */
  }
  if (quiet) {
    if (g.body && ctl.scene.bodies) ctl.scene.bodies.hold(g.kind, g.id, null);
    (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
    return null;
  }
  const ref = g.id,
    pulled = isPulled(ctl, ref);
  const r = gravity.classify(ctl.samples[hand] || [], localHead(ctl).pos, { pulled });
  let did = r.kind;
  if (r.kind === 'pull' && !pulled && pull(ctl, g.kind, ref, 'gravity')) {
    if (g.body && ctl.scene.bodies) ctl.scene.bodies.hold(g.kind, ref, null);
    (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
    hap(ctl, 'pull', hand);
    noteFly(ctl, hand, g.kind, ref);
  } else if (r.kind === 'home' && pulled) {
    if (g.body && ctl.scene.bodies) ctl.scene.bodies.hold(g.kind, ref, null);
    (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
    unpull(ctl, g.kind, ref, 'gravity');
    hap(ctl, 'home', hand);
  } else {
    // everything else (a throw, a nudge, a throw away from the hemisphere, a still let-go) leaves it exactly where its own motion
    // ends: free flight with the object's velocity, viscosity, rest, saved there; nothing springs it back
    if (r.kind === 'pull' || r.kind === 'home') did = 'throw';
    if (g.body) {
      const v = releaseBody(ctl, hand, g.kind, ref, 'gravity ' + (r.kind || 'let go'));
      if (Math.hypot(v[0], v[1], v[2]) < 1e-9 && did === 'throw') did = null;
      hap(ctl, did ? 'throw' : 'release', hand);
      if (did) noteFly(ctl, hand, g.kind, ref);
    } else {
      did = null;
      (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
    } // an agent inside its sphere has no place of its own to move
  }
  ctl.dlog.add(
    'flick',
    gravity.flickLine(hand, r) +
      ' -> ' +
      (did || 'let go') +
      ' ' +
      g.kind +
      ' ' +
      ref +
      (pulled ? ' (pulled)' : ''),
  );
  ctl.lastGrav[hand] = {
    kind: g.kind,
    id: ref,
    release: did,
    speed: r.peak,
    why: r.why,
    cos: r.cos,
  };
  return did;
}

export function startAlyx(ctl, ctrl) {
  const hand = ctrl.hand,
    t = ctl.gravTargets[hand];
  if (ctl.ro || !t || ctl.alyxHolds[hand] || ctl.gravHolds[hand]) return false;
  const pos = objPosOf(ctl, t.kind, t.id),
    ray = localRayOf(ctl, hand);
  if (!ray || !pos) return false;
  ctl.alyxHolds[hand] = {
    kind: t.kind,
    id: t.id,
    pos0: pos.slice(),
    start: { p: ray.origin.slice(), d: ray.dir.slice() },
    dist: dist3(ray.origin, pos),
    body: !!bodyOf(ctl, t.kind, t.id),
  };
  (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
  if (ctl.alyxHolds[hand].body) holdBody(ctl, hand, t.kind, t.id, pos);
  try {
    ctl.scene.setLock(hand + ':grav', null);
    ctl.scene.setLock(hand, { kind: t.kind, id: t.id });
  } catch {
    /* ignore */
  }
  ctl.hx.grab(hand, t.kind);
  ctl.dlog.add('space', 'alyx lock ' + t.kind + ' ' + t.id);
  return true;
}

// while held: only a tiny lean toward the hand's shift (the object does not follow the hand)
export function alyxTick(ctl) {
  for (const hand of Object.keys(ctl.alyxHolds)) {
    const g = ctl.alyxHolds[hand],
      ray = localRayOf(ctl, hand);
    if (g && g.body && ray)
      holdBody(ctl, hand, g.kind, g.id, xralyx.leanPos(g.pos0, g.start.p, ray.origin));
  }
}

export function arrowTick(ctl) {
  if (typeof ctl.scene.setArrow !== 'function') return;
  ctl.xrControllers.forEach((ctrl, i) => {
    const hand = ctrl.hand,
      al = ctl.alyxHolds[hand],
      gr = ctl.gravHolds[hand];
    const g = al || gr;
    let a = null;
    if (g && g.kind === 'group') {
      const b = bodyOf(ctl, 'group', g.id),
        head = localHead(ctl).pos,
        pulled = isPulled(ctl, g.id),
        ray = localRayOf(ctl, hand);
      if (b && ray) {
        const res = al
          ? arc.release(ctl.samples[hand] || [], head, al.start, {
              dist: al.dist,
              pulled,
              target: al.pos0,
            })
          : gravity.classify(ctl.samples[hand] || [], head, { pulled });
        a = xralyx.forceArrow(b.pos, res, {
          to: xralyx.catchPoint(ray.origin, head),
          home: b.home,
        });
      }
    }
    ctl.arrowNow[hand] = a;
    try {
      ctl.scene.setArrow(i, a);
    } catch {
      /* ignore */
    }
  });
}

export function endAlyx(ctl, hand, quiet = false) {
  const g = ctl.alyxHolds[hand];
  delete ctl.alyxHolds[hand];
  if (!g) return null;
  try {
    ctl.scene.setLock(hand, null);
  } catch {
    /* ignore */
  }
  (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
  const putBack = () => {
    if (g.body && ctl.scene.bodies) {
      ctl.scene.bodies.hold(g.kind, g.id, g.pos0);
      ctl.scene.bodies.hold(g.kind, g.id, null);
    }
  };
  if (quiet) {
    putBack();
    return null;
  }
  const ref = g.id,
    pulled = isPulled(ctl, ref),
    head = localHead(ctl).pos,
    ray = localRayOf(ctl, hand);
  const r = arc.release(ctl.samples[hand] || [], head, g.start, {
    dist: g.dist,
    pulled,
    target: g.pos0,
  }); // the arc is judged in the plane through the head and the target
  let did = r.kind,
    extra = {};
  if (r.kind === 'pull' && ray) {
    // a ballistic arc under g to the releasing controller (kept 0.6-1.2 m from the eye); it comes to rest there and is saved there
    const b = bodyOf(ctl, g.kind, ref);
    const from = b ? b.pos : objPosOf(ctl, g.kind, ref).slice();
    const to = xralyx.catchPoint(ray.origin, head);
    putBack();
    const ok = pulled
      ? layoutOp(ctl, { op: 'pull', ref, place: pulledPlace(ctl, ref, to) })
      : pull(ctl, g.kind, ref, 'alyx', to);
    const L = xralyx.ballistic(from, to, { eyeY: head[1] });
    if (
      ok &&
      ctl.scene.bodies &&
      typeof ctl.scene.bodies.launch === 'function' &&
      ctl.scene.bodies.launch(g.kind, ref, from, L.v, L)
    ) {
      hap(ctl, 'pull', hand);
      noteFly(ctl, hand, g.kind, ref);
      ctl.dlog.add(
        'space',
        'alyx pull ' +
          g.kind +
          ' ' +
          ref +
          ' in ' +
          L.T.toFixed(2) +
          ' s, apex ' +
          L.apex.toFixed(2) +
          ' m, to ' +
          to.map((x) => x.toFixed(2)).join(','),
      );
      extra = { to, T: L.T, apex: L.apex, launch: L.v };
      r.T = L.T;
      r.apex = L.apex;
    } else if (!ok) did = null;
  } else if (r.kind === 'home' && pulled) {
    putBack();
    unpull(ctl, g.kind, ref, 'alyx');
    hap(ctl, 'home', hand);
  } else if (r.kind === 'nudge' && g.body && ctl.scene.bodies) {
    // the force vector: the body flies free with v from where it was locked, slows in the viscosity, is saved where it stops
    ctl.scene.bodies.hold(g.kind, ref, g.pos0);
    ctl.scene.bodies.hold(g.kind, ref, null);
    // a fast nudge of a near object is a throw on a parabola; a hand-shift nudge is a travel already (no curve)
    r.how = ctl.scene.bodies.release(g.kind, ref, r.v, { curve: r.why !== 'force' });
    hap(ctl, 'throw', hand);
    noteFly(ctl, hand, g.kind, ref);
  } else {
    did = null; // a still release (or an agent inside its sphere: no place of its own to nudge): nothing
    putBack();
  }
  // the trace behind the decision (samples and span of this hand's buffer, its slot and the handedness the runtime
  // reports), so a headset report shows whether one hand's poses arrive differently
  const tr = ctl.samples[hand] || [],
    sl = ctrlOf(ctl, hand),
    slot = sl ? ctl.xrControllers.indexOf(sl) : -1;
  const span = tr.length > 1 ? Math.round(tr[tr.length - 1].t - tr[0].t) : 0;
  ctl.dlog.add(
    'flick',
    arc.alyxLine(hand, r) +
      ' -> ' +
      (did || 'nothing') +
      ' ' +
      g.kind +
      ' ' +
      ref +
      (pulled ? ' (pulled)' : '') +
      ' [n ' +
      tr.length +
      '/' +
      span +
      'ms slot ' +
      slot +
      ' ' +
      ((sl && sl.inputSource && sl.inputSource.handedness) || '?') +
      ']',
  );
  ctl.lastAlyx[hand] = {
    kind: g.kind,
    id: ref,
    release: did,
    why: r.why,
    v: r.v,
    ...extra,
    at: Date.now(),
  };
  return did;
}

// Groups crowded out by a scaled-up sphere (or all of them while the head is inside one) become faint symbols
export function fadeTick(ctl) {
  if (!ctl.scene.bodies) return;
  // a pulled sphere that has grown to the immersive size (drawn radius >= IMM.immR) crowds the others out like any big one;
  // while one does, the other pulled spheres are faded too (the workspace's small ones are inside it)
  const groups = ctl.scene.bodies.list().filter((b) => b.kind === 'group');
  const immersed = groups.some((b) => b.pulled && b.r >= xrimmerse.IMM.immR);
  const list = groups
    .filter((b) => immersed || !b.pulled)
    .map((b) => ({
      id: b.id,
      pos: b.pos,
      r: b.r,
      s: (bodyOf(ctl, 'group', b.id) || {}).s || 1,
      pulled: !!b.pulled,
    }));
  const big = list
    .filter((b) => b.s > 1.05 && (!b.pulled || b.r >= xrimmerse.IMM.immR))
    .map((b) => b.id);
  const next = big.length ? xrscale.faded(list, big, localHead(ctl).pos, ctl.fadedSet) : new Set();
  const key = [...next].sort().join(',');
  if (key !== [...ctl.fadedSet].sort().join(','))
    ctl.dlog.add('space', 'faint symbols: ' + (key || 'none'));
  ctl.fadedSet = next;
  ctl.scene.bodies.setFaded(next);
}
