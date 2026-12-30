import { agentGid, groupNear, projectGid } from './aim.js';
import { toast } from './chats.js';
import { redrawTools } from './debug.js';
import { posesOf } from './facing.js';
import { panelObjOf } from './panelgrab.js';
import {
  bodyOf,
  isPulled,
  layoutOp,
  layoutOps,
  leaveOpsFor,
  pulledRaw,
  redrawNow,
} from './save.js';
import { sessionSources } from './sources.js';
import { dist3, fin3 } from './start.js';
import { localHead } from './view.js';
import { clampScale } from '../fleet/layout.js';
import * as xrphys from '../fleet/phys.js';
import * as xrspace from '../fleet/space.js';
import * as xrstore from '../fleet/store.js';
import * as fold from '../grab/fold.js';
import * as xrgrab from '../grab/grab.js';
import * as gravity from '../grab/gravity.js';
import * as xrjitter from '../grab/jitter.js';
import * as relax from '../grab/relax.js';
import * as xrspring from '../grab/spring.js';
import * as xrthrow from '../grab/throw.js';
import * as hapdiag from '../input/hapdiag.js';
import { facing, place as logicPlace, userSpace as logicUserSpace } from '../math/geom.js';
import * as xrnear from '../math/near.js';

const ghostVel = (ctl, hand, gid, layer) => {
  const tr = ctl.ghostAt[hand];
  if (!tr || tr.length < 2) return [0, 0, 0];
  const a = tr[0],
    b = tr[tr.length - 1],
    dtg = (b.t - a.t) / 1000;
  if (!(dtg > 0.004)) return [0, 0, 0];
  const pa = ctl.scene.toItemLocal(gid, layer, a.p),
    pb = ctl.scene.toItemLocal(gid, layer, b.p);
  return [(pb[0] - pa[0]) / dtg, (pb[1] - pa[1]) / dtg, (pb[2] - pa[2]) / dtg];
};

function springDriver(ctl) {
  for (const hand of Object.keys(ctl.carried)) {
    const c = ctl.carried[hand],
      tr = ctl.ghostAt[hand];
    if (!c || !tr || !tr.length) continue;
    const gid = c.kind === 'agent' ? agentGid(ctl, c.id) : projectGid(ctl, c.id);
    const b = gid != null ? bodyOf(ctl, 'group', gid) : null;
    if (!b) continue;
    const gp = tr[tr.length - 1].p;
    if (dist3(gp, b.pos) <= b.r + xrnear.NEAR.grabBuffer) return { hand, gid, c, b, gp };
  }
  return null;
}

function springItemsOf(ctl, gid, drv) {
  const keyOfCarried = new Set(Object.values(ctl.carried).map((c) => c.kind + ':' + c.id));
  const out = [],
    gp = drv.gp;
  const heads = new Set();
  for (const pr of ctl.model && ctl.model.projects ? ctl.model.projects : [])
    if (pr.gid === gid && !pr.master && !keyOfCarried.has('project:' + pr.id)) heads.add(pr.id);
  const followOf = new Map();
  for (const pr of ctl.model && ctl.model.projects ? ctl.model.projects : [])
    if (heads.has(pr.id)) for (const m of pr.members || []) followOf.set(m, 'project:' + pr.id);
  const cand = [];
  for (const a of ctl.model && ctl.model.agents ? ctl.model.agents : []) {
    if (a.gid !== gid || keyOfCarried.has('agent:' + a.id)) continue;
    const it = ctl.scene.itemLocal('agent', a.id);
    if (it) cand.push({ key: 'agent:' + a.id, it, follow: followOf.get(a.id) || null });
  }
  for (const id of heads) {
    const it = ctl.scene.itemLocal('project', id);
    if (it) cand.push({ key: 'project:' + id, it, follow: null });
  }
  cand.sort((x, y) => dist3(x.it.drawn, gp) - dist3(y.it.drawn, gp));
  for (const x of cand.slice(0, xrspring.SPRING.maxN))
    out.push({
      key: x.key,
      pos: x.it.pos,
      r: x.it.r,
      layer: x.it.layer,
      ...(x.follow ? { follow: x.follow } : {}),
    });
  return out;
}

function springPut(ctl, disp) {
  const keys = new Set();
  for (const [k, d] of disp) {
    ctl.scene.disp.set(k, [d[0], d[1], d[2], 0]);
    keys.add(k);
  }
  for (const k of ctl.springKeys) if (!keys.has(k)) ctl.scene.disp.set(k, null);
  ctl.springKeys = keys;
}

function springClear(ctl) {
  for (const k of ctl.springKeys) ctl.scene.disp.set(k, null);
  ctl.springKeys = new Set();
  ctl.springSt.m.clear();
  ctl.springItems = [];
  ctl.springGid = null;
}

export function springTick(ctl, now, dt) {
  if (!ctl.scene.disp || typeof ctl.scene.itemLocal !== 'function') return;
  // the group of what a hand carries keeps its inner life still (never ambient motion during a grab)
  if (ctl.scene.bodies && typeof ctl.scene.bodies.ambientHold === 'function') {
    const want = new Set();
    for (const c of Object.values(ctl.carried)) {
      const g = c && (c.kind === 'agent' ? agentGid(ctl, c.id) : projectGid(ctl, c.id));
      if (g != null) want.add(g);
    }
    for (const g of want)
      if (!ctl.ambHeld.has(g)) {
        ctl.ambHeld.add(g);
        ctl.scene.bodies.ambientHold(g, true);
      }
    for (const g of [...ctl.ambHeld])
      if (!want.has(g)) {
        ctl.ambHeld.delete(g);
        ctl.scene.bodies.ambientHold(g, false);
      }
  }
  if (!xrspring.SPRING.on || ctl.reduced || ctl.ro || !ctl.model) {
    if (ctl.springSt.m.size || ctl.springKeys.size) springClear(ctl);
    return;
  }
  const drv = springDriver(ctl);
  if (drv) {
    if (ctl.springGid != null && ctl.springGid !== drv.gid) springClear(ctl);
    ctl.springGid = drv.gid;
    ctl.springItems = springItemsOf(ctl, drv.gid, drv);
    const own = ctl.scene.itemLocal(drv.c.kind, drv.c.id);
    const B = drv.b,
      br = Array.isArray(B.br) ? B.br : [0, 0, 0];
    const at = {},
      v = {};
    for (const l of [1, 2]) {
      at[l] = ctl.scene.toItemLocal(drv.gid, l, drv.gp);
      v[l] = ghostVel(ctl, drv.hand, drv.gid, l);
    }
    const reachL = xrspring.SPRING.reach / Math.max(1e-6, (B.s || 1) * (1 + (br[1] || 0)));
    const r = xrspring.step(
      ctl.springSt,
      { items: ctl.springItems, drag: { at, v, r: own ? own.r : 0.05, reachL }, dt },
      xrspring.SPRING,
    );
    springPut(ctl, r.disp);
    return;
  }
  if (!ctl.springSt.m.size) {
    if (ctl.springKeys.size) springClear(ctl);
    return;
  }
  const settleW = relax.RELAX.settleMs > 0 ? 5.8 / (relax.RELAX.settleMs / 1000) : 0;
  const items = ctl.springItems.filter((it) => ctl.springSt.m.has(it.key));
  const r = xrspring.step(ctl.springSt, { items, drag: null, dt, settleW }, xrspring.SPRING);
  springPut(ctl, r.disp);
  if (!r.awake) springClear(ctl);
}

// ---- a trigger on a project folds / unfolds it at once. The members fly to / from the head in fold.ms (the displacement
// texture, grab/fold.js frame) while the POST goes out; the override (foldLocal) holds the drawn state until the server agrees. An error drops it.
function foldKeys(ctl, anim) {
  return anim.anim.members.map((m) => m.key);
}

function finishFold(ctl) {
  const a = ctl.foldAnim;
  if (!a) return;
  ctl.foldAnim = null;
  for (const k of foldKeys(ctl, a)) ctl.scene.disp.set(k, null);
  if (a.dir === 'fold') ctl.foldLocal.set(a.pid, true);
  fold.settle(ctl.foldLocal, xrstore.groupsOf(ctl.store));
  redrawNow(ctl);
}

export function foldProject(ctl, pr, want) {
  const pid = pr.id;
  if (ctl.foldAnim && ctl.foldAnim.pid === pid) return; // its animation runs: the click is ignored
  if (ctl.foldAnim) finishFold(ctl);
  const server = Promise.resolve(ctl.api.collapseProject(pid, want))
    .then(() => ctl.api.groups())
    .then((g) => {
      xrstore.setGroups(ctl.store, g);
      ctl.dlog.add('space', 'fold ' + pid + ' server ok');
      if (!ctl.foldAnim || ctl.foldAnim.pid !== pid) {
        fold.settle(ctl.foldLocal, xrstore.groupsOf(ctl.store));
        redrawNow(ctl);
      }
    })
    .catch((err) => {
      ctl.dlog.add('space', 'fold ' + pid + ' server failed');
      if (ctl.foldAnim && ctl.foldAnim.pid === pid) {
        for (const k of foldKeys(ctl, ctl.foldAnim)) ctl.scene.disp.set(k, null);
        ctl.foldAnim = null;
      }
      ctl.foldLocal.delete(pid);
      toast(ctl, (err && err.message) || 'Could not fold the project');
      redrawNow(ctl);
    });
  if (!fold.FOLD.optimistic) {
    ctl.dlog.add('space', (want ? 'fold ' : 'unfold ') + pid);
    return server;
  }
  const animate =
    !ctl.reduced &&
    fold.FOLD.ms > 0 &&
    typeof ctl.scene.itemLocal === 'function' &&
    !!ctl.scene.disp;
  const memberKeys = () =>
    (pr.members || []).filter(
      (id) =>
        id !== pr.master &&
        !Object.values(ctl.carried).some((c) => c && c.kind === 'agent' && c.id === id),
    );
  if (want) {
    // fold: members fly to the head, then the override removes them
    ctl.foldLocal.set(pid, false);
    if (!animate) {
      ctl.foldLocal.set(pid, true);
      redrawNow(ctl);
      ctl.dlog.add('space', 'fold ' + pid + ' (no animation)');
      return server;
    }
    const head = ctl.scene.itemLocal('project', pid);
    const members = memberKeys()
      .map((id) => {
        const it = ctl.scene.itemLocal('agent', id);
        return it ? { key: 'agent:' + id, pos: it.pos } : null;
      })
      .filter(Boolean);
    if (!head || !members.length) {
      ctl.foldLocal.set(pid, true);
      redrawNow(ctl);
      ctl.dlog.add('space', 'fold ' + pid + ' (nothing to animate)');
      return server;
    }
    ctl.foldAnim = {
      pid,
      dir: 'fold',
      anim: fold.begin({ pid, dir: 'fold', head: head.pos, members, now: Date.now() }),
    };
    ctl.dlog.add('space', 'fold ' + pid + ' (anim ' + fold.FOLD.ms + ' ms)');
  } else {
    // unfold: the members are drawn at once, seeded at the head, and fly out
    ctl.foldLocal.set(pid, false);
    redrawNow(ctl);
    ctl.dlog.add('space', 'unfold ' + pid);
    if (!animate) return server;
    const head = ctl.scene.itemLocal('project', pid);
    const members = memberKeys()
      .map((id) => {
        const it = ctl.scene.itemLocal('agent', id);
        return it ? { key: 'agent:' + id, pos: it.pos } : null;
      })
      .filter(Boolean);
    if (!head || !members.length) return server;
    ctl.foldAnim = {
      pid,
      dir: 'unfold',
      anim: fold.begin({ pid, dir: 'unfold', head: head.pos, members, now: Date.now() }),
    };
    foldTick(ctl, Date.now()); // the first frame is already at the head
  }
  return server;
}

export function foldTick(ctl, now) {
  const a = ctl.foldAnim;
  if (!a) return;
  const f = fold.frame(a.anim, now, fold.FOLD);
  for (const [k, v] of f.disp) ctl.scene.disp.set(k, v);
  if (f.done) finishFold(ctl);
}

export function addSample(ctl, hand, p, t, d = null) {
  if (!fin3(p)) return; // a tracking blip never reaches a trace (the release fit would be NaN)
  gravity.pushTrace(ctl.samples[hand] || (ctl.samples[hand] = []), d ? { t, p, d } : { t, p });
}

export const legacyGrab = (ctl) => Number(xrgrab.GRAB.legacy) === 1;

export function jitBegin(ctl, hand, ctrl, kind, id) {
  if (!ctrl) return;
  const pose = xrgrab.pickPose(posesOf(ctl, ctrl));
  ctl.jit[hand] = {
    st: xrjitter.createJitter(
      pose ? (xrgrab.pickPose(posesOf(ctl, ctrl), 'grip') ? 'grip' : pose.src) : '-',
      legacyGrab(ctl) ? 'older-grab' : 'rigid',
    ),
    at: Date.now(),
    kind,
    id,
    ctrl,
  };
}

function jitFrame(ctl, hand, pos) {
  const j = ctl.jit[hand];
  if (!j || !j.ctrl) return;
  const poses = posesOf(ctl, j.ctrl);
  const ref = poses.grip || poses.ray;
  let rot = null;
  try {
    const b = bodyOf(ctl, j.kind, j.id);
    rot = b && Array.isArray(b.q) && Array.isArray(b.q[0]) ? b.q[0] : null;
  } catch {
    rot = null;
  }
  if (ref) j.st = xrjitter.jitterAdd(j.st, ref, pos, rot);
  const now = Date.now();
  if (now - j.at >= xrjitter.JITTER.logMs) {
    jitLog(ctl, hand, 'held');
    j.st = xrjitter.createJitter(j.st.src, j.st.path);
    j.at = now;
  }
}

function jitLog(ctl, hand, why) {
  const j = ctl.jit[hand];
  if (!j) return;
  const sum = xrjitter.jitterSummary(j.st);
  if (!sum.n) return;
  ctl.lastJit[hand] = sum;
  const line = xrjitter.jitterLine(hand, sum, why);
  ctl.dlog.add('near', line);
  ctl.jitLines.push(line);
  while (ctl.jitLines.length > 4) ctl.jitLines.shift();
}

function jitEnd(ctl, hand) {
  if (ctl.jit[hand]) {
    jitLog(ctl, hand, 'release');
    delete ctl.jit[hand];
  }
}

export function holdBody(ctl, hand, kind, id, pos, handPos = null) {
  if (!ctl.scene.bodies || !fin3(pos)) return; // never a non-finite position into a body or a trace
  ctl.scene.bodies.hold(kind, id, pos);
  const t = Date.now();
  gravity.pushTrace(ctl.objTraces[hand] || (ctl.objTraces[hand] = []), { t, p: pos.slice(0, 3) });
  if (fin3(handPos))
    gravity.pushTrace(ctl.handTraces[hand] || (ctl.handTraces[hand] = []), {
      t,
      p: handPos.slice(0, 3),
    });
  jitFrame(ctl, hand, pos);
}

// held in place without a trace or a jitter sample (the two-hand release grace)
export function holdBodyQuiet(ctl, kind, id, pos) {
  if (ctl.scene.bodies && fin3(pos)) ctl.scene.bodies.hold(kind, id, pos);
}

function objVelocity(ctl, hand) {
  const tr = ctl.objTraces[hand] || [];
  // a desktop (mouse) drag places, never throws; a trace shorter than 30 ms has no meaningful speed
  if (hand === 'mouse' || tr.length < 2 || tr[tr.length - 1].t - tr[0].t < 30) return [0, 0, 0];
  // the grab point's velocity (the grip), not the object centre's (a wrist turn adds omega x r to the centre)
  const r = xrthrow.releaseVelocity({ handTrace: ctl.handTraces[hand] || [], objTrace: tr });
  ctl.velFrom[hand] = r.src;
  const v = r.v;
  return Math.hypot(v[0], v[1], v[2]) >= gravity.FLICK2.throwMin ? v : [0, 0, 0];
}

// `ray`: a trigger (ray) drag: the body coasts in zero-g, never a parabola, never amplified
// `near`: the body is in the user space: a plain coast, never a throw (decided now, and by the caller at the grab)
export function releaseBody(ctl, hand, kind, id, why, { ray = false, near = false } = {}) {
  const v = objVelocity(ctl, hand);
  const from = ctl.velFrom[hand] || 'object';
  (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
  delete ctl.velFrom[hand];
  jitEnd(ctl, hand);
  if (!ctl.scene.bodies) return v;
  ctl.scene.bodies.hold(kind, id, null);
  const nr = near || (kind === 'group' && groupNear(ctl, id));
  const region = kind === 'group' ? farRegionNow(ctl, id) : null;
  const how =
    typeof ctl.scene.bodies.release === 'function'
      ? ctl.scene.bodies.release(kind, id, v, { ray, near: nr, region })
      : null;
  ctl.dlog.add(
    'space',
    'release ' +
      kind +
      ' ' +
      id +
      ' (' +
      why +
      (nr ? ', near' : '') +
      ') at ' +
      Math.hypot(v[0], v[1], v[2]).toFixed(2) +
      ' m/s' +
      (how ? ' ' + how : '') +
      (how === 'throw' && region
        ? ' region ' +
          (region.fallback
            ? 'shell'
            : region.c.map((x) => x.toFixed(2)).join(',') + ' r ' + region.R.toFixed(2))
        : '') +
      ' from ' +
      from,
  );
  ctl.lastRegion = region;
  return v;
}

export function farRegionNow(ctl, skip) {
  const head = localHead(ctl).pos;
  const far = (ctl.scene.bodies ? ctl.scene.bodies.list() : []).filter(
    (b) =>
      b.kind === 'group' && b.id !== skip && !b.fade && !logicUserSpace(dist3(head, b.pos), b.r),
  );
  return xrphys.farRegion(
    head,
    far.map((b) => ({ pos: b.pos, r: b.r })),
    { rMin: xrspace.SPACE.rMin, rMax: xrspace.SPACE.rMax },
  );
}

// the scale a group keeps: its saved place's, else the model's (the layout may not have the group yet)
function savedScale(ctl, gid) {
  const lg = ctl.layout && ctl.layout.groups && ctl.layout.groups[gid];
  if (lg && Number.isFinite(Number(lg.scale))) return clampScale(lg.scale);
  const gm = ctl.model && ctl.model.groups ? ctl.model.groups.find((x) => x.id === gid) : null;
  return gm && Number(gm.scale) ? gm.scale : null;
}

// a pulled object's new rest place keeps a pulled group's own scale
export function pulledPlace(ctl, ref, pos) {
  const pl = logicPlace(pos, [0, 0, 0, 1]);
  const old = pulledRaw(ctl)[ref];
  if (old && Number.isFinite(Number(old.scale))) pl.scale = clampScale(old.scale);
  return pl;
}

// a free body came to rest: its place is saved where it is (a pulled one keeps its workspace entry, moved), no spring back
export function settleTick(ctl) {
  if (!ctl.scene.bodies || typeof ctl.scene.bodies.settled !== 'function') return;
  for (const s of ctl.scene.bodies.settled()) {
    if (ctl.ro) continue;
    const pos = s.pos.map((x) => Math.round(x * 1e4) / 1e4);
    if (isPulled(ctl, s.id)) {
      // at rest outside the user space it stops being pulled (a group keeps the landing as its place)
      const sb = bodyOf(ctl, s.kind, s.id);
      if (
        !logicUserSpace(
          dist3(localHead(ctl).pos, pos),
          sb ? sb.r * (sb.s || 1) : xrspace.SPACE.wsMaxR,
        )
      ) {
        layoutOps(ctl, leaveOpsFor(ctl, s.id, pos));
        ctl.dlog.add('space', 'workspace leave ' + s.id);
      } else layoutOp(ctl, { op: 'pull', ref: s.id, place: pulledPlace(ctl, s.id, pos) });
    } else if (s.kind === 'group') {
      const b = bodyOf(ctl, 'group', s.id);
      const sc = savedScale(ctl, s.id);
      const to = xrspace.clampFree(pos, b ? b.r * (sc || 1) : 0.3, [0, xrspace.SPACE.eye, 0], {
        inside: (sc || 1) > 1,
      });
      const pl = logicPlace(to, facing(to, [0, xrspace.SPACE.eye, 0]));
      // a facing the stick gave (left / right on the held sphere) is the place's facing: turned about the vertical
      if (ctl.stickFacing[s.id]) {
        const a = ctl.stickFacing[s.id],
          q = pl.rot,
          sy = Math.sin(a / 2),
          cy = Math.cos(a / 2);
        pl.rot = [
          cy * q[0] + sy * q[2],
          cy * q[1] + sy * q[3],
          cy * q[2] - sy * q[0],
          cy * q[3] - sy * q[1],
        ].map((v) => Math.round(v * 1e4) / 1e4);
        delete ctl.stickFacing[s.id];
      }
      if (sc && sc !== 1) pl.scale = sc; // a landing never drops the two-hand scale
      layoutOp(ctl, { op: 'place-group', gid: s.id, place: pl });
    } else continue;
    ctl.dlog.add(
      'space',
      'landed ' + s.kind + ' ' + s.id + ' at ' + pos.map((x) => x.toFixed(2)).join(','),
    );
    const fh = ctl.flyHand.get(s.kind + ':' + s.id); // the hand that threw / pulled it feels the arrival
    if (fh) {
      ctl.flyHand.delete(s.kind + ':' + s.id);
      if (Date.now() - fh.at < 20000) hap(ctl, 'land', fh.hand);
    }
  }
}

export function ctrlOf(ctl, hand) {
  return ctl.xrControllers.find((c) => c.hand === hand) || null;
}

export function hapSrcTick(ctl) {
  if (!ctl.xrSession) return;
  let list = [];
  try {
    list = sessionSources(ctl);
  } catch {
    list = [];
  }
  const line = hapdiag.sourcesLine(list);
  if (line === ctl.hapSrcSig) return;
  ctl.hapSrcSig = line;
  try {
    ctl.dlog.add('haptic', 'sources: ' + line);
  } catch {
    /* no log */
  }
}

export function hapticDiag(ctl, hand) {
  if (ctl.hapDiagBusy) return;
  ctl.hapDiagBusy = true;
  ctl.hapDiagLine = 'testing every haptic method…';
  redrawTools(ctl);
  hapdiag
    .runDiag(hand === 'left' ? 'left' : 'right', {
      sources: () => sessionSources(ctl),
      navPads: () =>
        typeof navigator !== 'undefined' && navigator.getGamepads
          ? Array.from(navigator.getGamepads()).filter(Boolean)
          : [],
      log: (t) => {
        try {
          ctl.dlog.add('haptic', t);
        } catch {
          /* no log */
        }
      },
    })
    .then(
      (lines) => {
        ctl.hapDiagLine = hapdiag.summaryOf(lines);
      },
      (e) => {
        ctl.hapDiagLine = 'diag failed: ' + hapdiag.errName(e);
      },
    )
    .finally(() => {
      ctl.hapDiagBusy = false;
      redrawTools(ctl);
    });
}

export function hapticTestFor(ctl, hand, how) {
  try {
    let m = how;
    if (!m) {
      const ms = ctl.hx.stats().methods || {};
      m = ms[hand] && ms[hand].chosen;
    }
    if (!m) m = 'pulse';
    return ctl.hx.test(hand, m);
  } catch {
    return false;
  }
}

export function noteFly(ctl, hand, kind, id) {
  if (hand) ctl.flyHand.set(kind + ':' + id, { hand, at: Date.now() });
}

export function hap(ctl, name, hand) {
  try {
    return ctl.hx.emit(name, hand);
  } catch {
    return 0;
  }
}

export function haptic(ctl, hand, v, ms) {
  try {
    ctl.hx.raw(hand, v, ms);
  } catch {
    /* no haptics */
  }
}

export function fbButtonOf(ctl, panelId, id) {
  try {
    const po = panelObjOf(ctl, panelId);
    const sp = po && po.panel && po.panel._spec;
    return sp && Array.isArray(sp.buttons) ? sp.buttons.find((b) => b.id === id) || null : null;
  } catch {
    return null;
  }
}
