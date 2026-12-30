import { clone, r4 } from './ctl.js';
import { dropPlacing, objT } from './ctlobjects.js';
import { finishRemark } from './ctlpins.js';
import { drawMenu } from './ctlpoints.js';
import { applyOp, localRayToRef, log, nowMs } from './ctlsave.js';
import { drawMenuSoon, logTipForHand, rayForHand, setLayerGhost, updateLayer } from './ctlviews.js';
import { cancelTools, wizSend } from './ctlwiz.js';
import * as roomHand from './hand.js';
import { apply } from './room.js';
import { farStick, pointStick, rayPickPoint } from './tip.js';

// ---- in-space input --------------------------------------------------------------------------------------------
export function safePick(rc, ray) {
  if (!ray || !rc.scene || typeof rc.scene.pick !== 'function') return null;
  try {
    return rc.scene.pick(ray.origin, ray.dir);
  } catch {
    return null;
  }
}

function layerPick(rc, ray) {
  if (!ray || !rc.layer || typeof rc.layer.pick !== 'function') return null;
  try {
    return rc.layer.pick(ray.origin, ray.dir);
  } catch {
    return null;
  }
}

// the room tools get first refusal on every grip: is a placed calibration point under this hand's ray?
// Pure query (no side effects), called by the controller before any other grip owner takes the hand.
// placed points and the predicted ghosts of the approximate alignment: both can be gripped and nudged
function grippablePoints(rc) {
  const out = [...rc.wizMarkers.values()].map((m) => ({ i: m.i, pos: m.pos }));
  for (const g of rc.approxGhosts.values()) out.push({ i: g.i, pos: g.pos });
  return out;
}

export function gripClaim(rc, hand) {
  if (
    !rc.ro &&
    !rc.deleted &&
    !rc.disposed &&
    !rc.wizState.active &&
    !(rc.handCtl && rc.handCtl.active()) &&
    rc.kindsHost &&
    rc.kindsHost.claimGrip(hand)
  )
    return true;
  if (rc.ro || rc.deleted || rc.disposed || !rc.wizState.active) return false;
  const ray = rc.lastRayRef[hand];
  if (!ray) return false;
  if (menuButtonAt(rc, ray)) return false;
  return rayPickPoint(ray, grippablePoints(rc)) !== null;
}

// a grip that took the hand for something else while a room wizard is open is logged, so a miss is visible.
export function gripMiss(rc, hand, owner) {
  if (rc.wizState.active) log(rc, 'room', 'grip ' + hand + ' -> ' + owner);
}

// the nearest room object over the debug layer and every ext kind layer.
export function pickAny(rc, ray) {
  if (!ray) return null;
  const a = layerPick(rc, ray);
  const b = rc.kindsHost ? rc.kindsHost.pick(ray.origin, ray.dir) : null;
  let best = null;
  if (a && a.id) best = { kind: 'roomobj', id: a.id, dist: Number(a.dist), point: a.point };
  if (b && b.id && (!best || Number(b.dist) < best.dist)) best = b;
  return best;
}

function menuButtonAt(rc, ray) {
  if (!rc.menu || !rc.menu.panel || rc.menu.hidden || !ray) return null;
  const hit = safePick(rc, ray);
  if (!hit) return null;
  if (hit.kind === 'button' && hit.panel === rc.menu.panel.id) return hit.button || null;
  return null;
}

function rayFromEvent(rc, ev, hand) {
  if (ev && ev.ray && Array.isArray(ev.ray.origin) && Array.isArray(ev.ray.dir)) {
    const r = localRayToRef(rc, ev.ray);
    if (r) return r;
  }
  return rayForHand(rc, hand);
}

// Is something the normal handler owns (panel, menu button, sphere, agent, group) under this pointer?
function otherTarget(rc, ev, hand, ray) {
  const kindOf = (h2) => (h2 && typeof h2.kind === 'string' ? h2.kind : 'none');
  if (kindOf(ev && ev.hit) !== 'none') return true;
  if (kindOf(rc.lastHit[hand]) !== 'none') return true;
  const hit = safePick(rc, ray);
  return !!hit && kindOf(hit) !== 'none';
}

// does a room tool own this hand's stick now? 'room-point' (a point held by ray + grip), 'room-far' (far placement in
// the wizard), else null. Never while no wizard is open: a held point left over from a wizard that closed is dropped here (safety).
export function stickClaim(rc, hand) {
  if (!rc.ro && !rc.deleted && !rc.disposed && rc.kindsHost) {
    const k = rc.kindsHost.stickClaim(hand);
    if (k) return k;
  }
  if (!rc.wizState.active || rc.ro) {
    if (rc.wizState.pointDrag) rc.wizState.pointDrag = null;
    return null;
  }
  const pd = rc.wizState.pointDrag;
  if (pd && pd.hand === hand) return 'room-point';
  if (rc.wizState.far.on && !pd) return 'room-far';
  return null;
}

// the stick of the owner stickClaim named
export function onStick(rc, ev) {
  const hand = ev.hand || 'mouse',
    who = stickClaim(rc, hand);
  if (!who) return false;
  // every claim but the room tools' own two belongs to a kind layer (its layer's stickClaim named it)
  if (who !== 'room-point' && who !== 'room-far') return !!(rc.kindsHost && rc.kindsHost.stick(ev));
  rc.activityAt = nowMs(rc);
  if (who === 'room-point') {
    // along the ray only, speed with the distance, trigger = 1 cm steps; the hand still aims it
    const pd = rc.wizState.pointDrag;
    const r = pointStick(
      { dist: pd.dist, acc: pd.acc || 0 },
      { y: ev.y, dt: ev.dt, trig: !!ev.trig },
    );
    pd.dist = r.dist;
    pd.acc = r.acc;
    // every stick event is logged while a point is held (no throttle, also when it did not move)
    log(
      rc,
      'room',
      'point stick dist ' +
        r.dist.toFixed(3) +
        ' m axes ' +
        (Number.isFinite(ev.axes) ? ev.axes : -1) +
        ' y ' +
        (Number(ev.y) || 0).toFixed(2) +
        ' moved ' +
        (r.moved ? 1 : 0) +
        (ev.trig ? ' fine' : ''),
    );
    return true;
  }
  const r = farStick(rc.wizState.far, ev.y, ev.dt);
  rc.wizState.far.dist = r.dist;
  rc.wizState.far.acc = r.acc;
  drawMenuSoon(rc);
  return true;
}

export function onInput(rc, ev) {
  if (!ev || typeof ev !== 'object' || rc.disposed || rc.deleted) return false;
  const t = ev.t;
  const hand = ev.hand || 'mouse';
  if (t === 'stick') return false; // the controller routes the stick (stickClaim / onStick)
  // A/X (ptt) and a short single stick click belong to the room modes (a mode's layer decides what they do). In a mode a chat's
  // push-to-talk never starts (chats are hidden there); outside one an up whose down a mode took is swallowed.
  if (t === 'ptt' || t === 'stickclick') {
    if (rc.modeSt.mode === 'none') {
      if (t === 'ptt' && !ev.down && rc.pttTaken[hand]) {
        delete rc.pttTaken[hand];
        return true;
      }
      return false;
    }
    if (t === 'ptt') {
      if (!ev.down) {
        if (rc.pttTaken[hand]) {
          delete rc.pttTaken[hand];
          // a mode's layer decides tap vs hold on the release, so the up reaches it
          if (rc.kindsHost && !rc.disposed) {
            const ray1 = rayFromEvent(rc, ev, hand);
            try {
              rc.kindsHost.onInput(ev, {
                ray: ray1,
                blocked: () => false,
                scenePick: () => safePick(rc, ray1),
                now: nowMs(rc),
              });
            } catch {
              /* ignore */
            }
          }
          return true;
        }
        return false;
      }
      rc.pttTaken[hand] = true;
    }
    if (!rc.kindsHost || rc.disposed) return t === 'ptt';
    const ray0 = rayFromEvent(rc, ev, hand);
    let took = false;
    try {
      took = !!rc.kindsHost.onInput(ev, {
        ray: ray0,
        blocked: () => false,
        scenePick: () => safePick(rc, ray0),
        now: nowMs(rc),
      });
    } catch {
      took = false;
    }
    return t === 'ptt' ? true : took;
  }
  // while a point is held by ray + grip the trigger is the stick's precision modifier, never a capture
  if (
    (t === 'select' || t === 'tdown' || t === 'tup') &&
    rc.wizState.active &&
    rc.wizState.pointDrag &&
    rc.wizState.pointDrag.hand === hand
  )
    return true;
  if (!['select', 'tdown', 'tup', 'squeezestart', 'squeezeend', 'hover', 'cancel'].includes(t))
    return false;
  if (t === 'cancel') {
    if (hand === 'mouse') cancelTools(rc); // Esc (other cancels are gestures of the normal handler)
    return false;
  }
  if (ev.ray && Array.isArray(ev.ray.origin) && Array.isArray(ev.ray.dir)) {
    const rr = localRayToRef(rc, ev.ray);
    if (rr) rc.lastRayRef[hand] = rr;
  }
  const ray = rayFromEvent(rc, ev, hand);
  if (t === 'hover') {
    if (ray) rc.lastRayRef[hand] = ray;
    rc.lastHit[hand] = ev.hit || null;
    if (rc.tipFlags) rc.activeTipHand = hand === 'mouse' ? rc.activeTipHand : hand;
    if (
      !rc.ro &&
      rc.roomT &&
      rc.layer &&
      !rc.placingKind &&
      !rc.dragObj &&
      !rc.wizState.active &&
      ray
    ) {
      const hit = layerPick(rc, ray);
      const id = hit && hit.kind === 'roomobj' ? hit.id : null;
      if (id !== rc.hoverObjectId) {
        rc.hoverObjectId = id;
        updateLayer(rc, false);
      }
    }
    if (!rc.ro && rc.placingKind) rc.placingGhostPos = null;
    if (rc.kindsHost) {
      try {
        rc.kindsHost.onInput(ev, { ray, blocked: () => false, now: nowMs(rc) });
      } catch {
        /* ignore */
      }
    }
    return false;
  }
  if (t === 'tdown' || t === 'tup') {
    if (
      !rc.ro &&
      !(rc.handCtl && rc.handCtl.active()) &&
      !rc.wizState.active &&
      !rc.placingKind &&
      rc.kindsHost
    ) {
      if (
        rc.kindsHost.onInput(ev, {
          ray,
          blocked: () => otherTarget(rc, ev, hand, ray),
          scenePick: () => safePick(rc, ray),
          now: nowMs(rc),
        })
      )
        return true;
    }
    return false;
  }
  if (t === 'select') {
    if (ray) rc.lastRayRef[hand] = ray;
    const mb = menuButtonAt(rc, ray);
    if (mb) {
      try {
        if (rc.menu.panel && typeof rc.menu.panel.flash === 'function') rc.menu.panel.flash(mb);
      } catch {
        /* ignore */
      }
      rc.menu.press(mb);
      return true;
    }
    if (rc.handCtl && rc.handCtl.active()) return false;
    // a read-only device still looks at kinds that only read; each layer refuses writes itself
    if (rc.ro)
      return (
        !rc.wizState.active &&
        !rc.placingKind &&
        !!rc.kindsHost &&
        !!rc.kindsHost.onInput(ev, {
          ray,
          blocked: () => otherTarget(rc, ev, hand, ray),
          scenePick: () => safePick(rc, ray),
          now: nowMs(rc),
        })
      );
    if (!rc.wizState.active && !rc.placingKind) {
      if (
        rc.kindsHost &&
        rc.kindsHost.onInput(ev, {
          ray,
          blocked: () => otherTarget(rc, ev, hand, ray),
          scenePick: () => safePick(rc, ray),
          now: nowMs(rc),
        })
      )
        return true;
      return false;
    }
    if (otherTarget(rc, ev, hand, ray)) return false;
    const now = nowMs(rc);
    if (now - rc.lastCaptureAt < 350) return true; // the second event of the same press
    rc.lastCaptureAt = now;
    if (rc.wizState.active) {
      rc.activeTipHand = hand;
      logTipForHand(rc, hand);
      if (rc.wizState.mode === 'remark') {
        const before = rc.wizMarkers.size;
        rc.wizState.captured = false;
        rc.wizState.refused = false;
        wizSend(rc, { t: 'capture', now });
        if (
          rc.wizState.active &&
          rc.wizState.mode === 'remark' &&
          rc.wizMarkers.size === before &&
          !rc.wizState.captured &&
          !rc.wizState.refused &&
          rc.wizState.lastSample
        ) {
          // some wizards report a remark through their result fx; only fall back when neither result nor refusal came
          if (rc.wizState.lastSample.pos) finishRemark(rc, rc.wizState.lastSample.pos);
        }
        return true;
      }
      wizSend(rc, { t: 'capture', now });
      return true;
    }
    if (rc.placingKind) logTipForHand(rc, hand);
    dropPlacing(rc);
    return true;
  }
  if (t === 'squeezestart' && rc.wizState.active && !rc.ro && ray && !menuButtonAt(rc, ray)) {
    // ray + grip on a placed point slides it along the ray (the stick for the distance) / with the hand
    const pick = rayPickPoint(ray, grippablePoints(rc));
    if (pick) {
      rc.wizState.pointDrag = { i: pick.i, hand, dist: pick.t, acc: 0, pos: null };
      log(rc, 'room', 'point grab ' + hand + ' i ' + pick.i + ' t ' + pick.t.toFixed(3));
      rc.wizState.editI = pick.i;
      wizSend(rc, { t: 'edit', i: pick.i });
      rc.activityAt = nowMs(rc);
      drawMenu(rc);
      return true;
    }
  }
  if (t === 'squeezeend' && rc.wizState.pointDrag && rc.wizState.pointDrag.hand === hand) {
    const pd = rc.wizState.pointDrag;
    rc.wizState.pointDrag = null;
    if (pd.pos) {
      logTipForHand(rc, pd.hand);
      wizSend(rc, { t: 'edit-place', i: pd.i, pos: pd.pos, now: nowMs(rc) });
    }
    drawMenu(rc);
    return true;
  }
  if (t === 'squeezestart') {
    if (rc.handCtl && rc.handCtl.active())
      return rc.handCtl.onInput(ev, ray, otherTarget(rc, ev, hand, ray));
    // a kind layer may take the grip first (carry or resize one of its objects)
    if (
      !rc.ro &&
      !rc.wizState.active &&
      !rc.placingKind &&
      rc.kindsHost &&
      rc.kindsHost.onInput(ev, { ray, blocked: () => false, now: nowMs(rc) })
    )
      return true;
    if (rc.ro || rc.wizState.active || rc.placingKind || !rc.roomT || !rc.layer || !ray)
      return false;
    if (menuButtonAt(rc, ray) || otherTarget(rc, ev, hand, ray)) return false;
    const hit = layerPick(rc, ray);
    if (hit && hit.kind === 'roomobj' && hit.id) {
      const o = (rc.room.objects || []).find((x) => x.id === hit.id);
      if (o) {
        rc.dragObj = {
          hand,
          id: o.id,
          dist: Number.isFinite(Number(hit.dist)) ? Number(hit.dist) : 1,
          obj: clone(o),
          ghostPos: clone(o.pos),
          ghostRot: clone(o.rot || [0, 0, 0, 1]),
          // the grab keeps its offset (the hit point on the object stays under the ray: no jump to the object's origin)
          st: roomHand.objBegin(
            { pos: apply(objT(rc), o.pos), rot: o.rot || [0, 0, 0, 1] },
            null,
            ray,
            Number.isFinite(Number(hit.dist)) ? Number(hit.dist) : 1,
          ),
        };
        rc.activityAt = nowMs(rc);
        rc.selectedObjectId = o.id;
        rc.hoverObjectId = o.id;
        return true;
      }
    }
    return false;
  }
  if (t === 'squeezeend') {
    if (rc.handCtl && rc.handCtl.active())
      return rc.handCtl.onInput(ev, ray, otherTarget(rc, ev, hand, ray));
    if (rc.kindsHost && rc.kindsHost.onInput(ev, { ray, blocked: () => false, now: nowMs(rc) }))
      return true;
    if (rc.dragObj && rc.dragObj.hand === hand) {
      const d = rc.dragObj;
      rc.dragObj = null;
      setLayerGhost(rc, null);
      const pos = (d.ghostPos || d.obj.pos).map(r4);
      const rot = (d.obj.rot || [0, 0, 0, 1]).slice();
      applyOp(rc, { op: 'obj-move', id: d.id, pos, rot });
      return true;
    }
    return false;
  }
  return false;
}
