import { groupNear, objPosOf } from './aim.js';
import {
  cancelPtt,
  focusChat,
  focusedChat,
  openChatForRef,
  pressPanel,
  startPtt,
  stopPtt,
  toast,
} from './chats.js';
import { modelPosFor, rayForHook } from './debug.js';
import { handleDrop, normDragId, setGhostLocal, setHoverLocal } from './drop.js';
import { endPanelFacing, sphereDir } from './facing.js';
import {
  ctrlOf,
  fbButtonOf,
  foldProject,
  hap,
  holdBody,
  jitBegin,
  legacyGrab,
  releaseBody,
} from './hold.js';
import { frameError, guard } from './keys.js';
import {
  beginPanelGrab,
  carryPanel,
  endPanelGrab,
  panelObjOf,
  panelStick,
  uncarryPanel,
} from './panelgrab.js';
import { bodyOf, redrawNow, scheduleRedraw } from './save.js';
import { noneHit } from './start.js';
import { collectHoverIds, hoverKey, labelPlanNow, localHead, recenterNow } from './view.js';
import { panelZoomStick } from './zoom.js';
import * as xrscale from '../grab/scale.js';
import { arcQuat } from '../grab/spin.js';
import * as input from '../input/input.js';
import { roomOwnsStick } from '../input/menugest.js';
import { remoteDragPos } from '../input/rules.js';
import { sphereStick } from '../input/stickaxis.js';
import * as xrnear from '../math/near.js';

function handleFx(ctl, fx, evt) {
  if (!fx || !fx.fx) return;
  switch (fx.fx) {
    case 'open-chat':
      if (fx.ref) openChatForRef(ctl, fx.ref);
      break;
    case 'press': {
      const fb = fbButtonOf(ctl, fx.panel, fx.button);
      if (!fb || !fb.static)
        ctl.feedback.emit({ t: 'press', hand: evt && evt.hand, disabled: !!(fb && fb.disabled) });
      pressPanel(ctl, fx.panel, fx.button);
      break;
    }
    case 'select-group': {
      if (fx.gid == null) ctl.selectedGid = null;
      else if (ctl.selectedGid === fx.gid) ctl.selectedGid = null;
      else ctl.selectedGid = fx.gid;
      redrawNow(ctl);
      break;
    }
    case 'panel-scale': {
      const o = panelObjOf(ctl, fx.id);
      const base = ctl.panelBase[fx.hand];
      if (o && base && base.id === fx.id) {
        const w = Math.max(xrscale.PANEL.minW, Math.min(xrscale.PANEL.maxW, base.w * fx.scale));
        if (o.chat) o.chat.setWidth(w);
        else o.panel.setSize(w);
      }
      break;
    }
    case 'spin-start': {
      const ray = ctl.lastRay[fx.hand],
        b = bodyOf(ctl, 'group', fx.gid);
      ctl.spins[fx.hand] = { gid: fx.gid, dir: b && ray ? sphereDir(ctl, ray, b) : null };
      try {
        if (ctl.scene.setLock) ctl.scene.setLock(fx.hand, { kind: 'group', id: fx.gid });
      } catch {
        /* ignore */
      }
      hap(ctl, 'grabSphere', fx.hand);
      break;
    }
    case 'spin': {
      const sp = ctl.spins[fx.hand],
        ray = ctl.lastRay[fx.hand],
        b = bodyOf(ctl, 'group', fx.gid);
      if (!sp || !ray || !b) break;
      const dir = sphereDir(ctl, ray, b);
      if (sp.dir && dir) {
        const dq = arcQuat(sp.dir, dir);
        // the body texture rotates in local (space) coordinates: the arc between the two directions is applied as it is
        if (Math.abs(dq[3]) < 0.999999) ctl.scene.bodies.spin(fx.gid, { dq });
      }
      sp.dir = dir;
      break;
    }
    case 'spin-end': {
      if (ctl.scene.bodies) ctl.scene.bodies.spin(fx.gid, { release: true });
      delete ctl.spins[fx.hand];
      try {
        if (ctl.scene.setLock) ctl.scene.setLock(fx.hand, null);
      } catch {
        /* ignore */
      }
      break;
    }
    case 'scroll-grab': {
      const chat = ctl.openChats.get(fx.panel);
      if (chat && !chat.closed) {
        ctl.scrollGrabs[fx.hand] = { panel: fx.panel };
        focusChat(ctl, chat);
      }
      break;
    }
    case 'scroll-release': {
      const g = ctl.scrollGrabs[fx.hand];
      delete ctl.scrollGrabs[fx.hand];
      const chat = g ? ctl.openChats.get(g.panel) : null;
      if (chat) chat.scrollIn.grab = null;
      break;
    }
    case 'scroll-stick': {
      const chat = ctl.openChats.get(fx.panel);
      if (chat && !chat.closed) {
        chat.scrollIn.stick = Number(fx.y) || 0;
        chat.scrollIn.stickAt = Date.now();
      }
      break;
    }
    case 'fold': {
      const pr =
        ctl.model && ctl.model.projects ? ctl.model.projects.find((x) => x.id === fx.pid) : null;
      if (!pr || ctl.ro) break;
      foldProject(ctl, pr, !pr.collapsed);
      break;
    }
    case 'drag-start': {
      const hand = fx.hand;
      if (fx.kind === 'agent' || fx.kind === 'group' || fx.kind === 'project') {
        try {
          if (ctl.scene.setLock) ctl.scene.setLock(hand, { kind: fx.kind, id: fx.id });
        } catch {
          /* ignore */
        }
        ctl.hx.grab(hand, fx.kind);
      }
      if (fx.kind === 'panel') {
        const o = panelObjOf(ctl, fx.id);
        if (o)
          ctl.panelBase[fx.hand] = {
            id: fx.id,
            w: o.chat ? o.chat.width : o.panel.w * o.panel.scale,
          };
      }
      const hit = (ctl.inputSt.hover && ctl.inputSt.hover[hand]) || (evt && evt.hit) || null;
      const { kind, id } = normDragId(ctl, fx, hit);
      // a group sphere: the real one moves with the ray, no stand-in
      if (kind === 'group' && bodyOf(ctl, 'group', id)) {
        ctl.bodyDrags[hand] = { kind, id, near: groupNear(ctl, id) };
        (delete ctl.objTraces[hand], delete ctl.handTraces[hand]);
        delete ctl.jit[hand];
        const dg0 = ctl.inputSt.drag && ctl.inputSt.drag[hand];
        if (dg0 && dg0.rigid) jitBegin(ctl, hand, ctrlOf(ctl, hand), kind, id); // a rigid ray carry is a one-hand sphere hold too
        holdBody(ctl, hand, kind, id, objPosOf(ctl, kind, id));
        break;
      }
      // a chat or the menu is carried as the REAL window: no ghost; it keeps its turn while carried
      if (kind === 'panel') {
        if (beginPanelGrab(ctl, hand, id)) ctl.panelCarry[hand] = id;
        break;
      }
      const p = hit && Array.isArray(hit.point) ? hit.point : modelPosFor(ctl, kind, id);
      setGhostLocal(ctl, hand, { kind, id }, p);
      break;
    }
    case 'ghost': {
      const bd = ctl.bodyDrags[fx.hand];
      if (bd) {
        holdBody(ctl, fx.hand, bd.kind, bd.id, fx.pos, fx.pose && fx.pose.pos);
        break;
      } // the rigid carry's pose is the grab point
      const d = ctl.inputSt.drag && ctl.inputSt.drag[fx.hand];
      const { kind, id } = d ? normDragId(ctl, d, null) : {};
      if (kind === 'panel') {
        if (!ctl.panelGrabs[fx.hand]) carryPanel(ctl, id != null ? id : d.id, fx.pos);
        break;
      }
      setGhostLocal(ctl, fx.hand, d ? { kind, id: id != null ? id : d.id } : null, fx.pos);
      break;
    }
    case 'drag-cancel':
      // a cancelled panel carry puts the window back where it was
      if (ctl.panelGrabs[fx.hand]) {
        endPanelGrab(ctl, fx.hand, false);
        delete ctl.panelCarry[fx.hand];
      }
      if (ctl.panelCarry[fx.hand] != null) {
        uncarryPanel(ctl, ctl.panelCarry[fx.hand]);
        delete ctl.panelCarry[fx.hand];
      }
      // a cancelled carry (Esc, a flick that pulled it): the sphere is let go where it is, still (it is not a throw)
      // (a pulled sphere too: only one a flick already let go of is not held any more; so a cancelled pulled one is not left held)
      if (ctl.bodyDrags[fx.hand]) {
        const bd = ctl.bodyDrags[fx.hand],
          b = bodyOf(ctl, bd.kind, bd.id);
        delete ctl.bodyDrags[fx.hand];
        (delete ctl.objTraces[fx.hand], delete ctl.handTraces[fx.hand]);
        delete ctl.jit[fx.hand];
        if (ctl.scene.bodies && b && b.held) {
          ctl.scene.bodies.hold(bd.kind, bd.id, null);
          ctl.scene.bodies.release(bd.kind, bd.id, [0, 0, 0], { ray: true });
        }
      }
      setGhostLocal(ctl, fx.hand, null, null);
      endPanelFacing(ctl, fx.hand);
      try {
        if (ctl.scene.setLock) ctl.scene.setLock(fx.hand, null);
      } catch {
        /* ignore */
      }
      break;
    case 'drop': {
      delete ctl.panelCarry[fx.hand];
      // a panel stays where it is drawn (placing it again here, clamped and turned to the face, made it snap)
      if (ctl.panelGrabs[fx.hand]) {
        try {
          if (ctl.scene.setLock) ctl.scene.setLock(fx.hand, null);
        } catch {
          /* ignore */
        }
        endPanelFacing(ctl, fx.hand);
        endPanelGrab(ctl, fx.hand);
        break;
      }
      try {
        if (ctl.scene.setLock) ctl.scene.setLock(fx.hand, null);
      } catch {
        /* ignore */
      }
      endPanelFacing(ctl, fx.hand);
      if (ctl.bodyDrags[fx.hand]) {
        const bd = ctl.bodyDrags[fx.hand],
          byRay = !!(fx.drag && fx.drag.by === 'trigger');
        delete ctl.bodyDrags[fx.hand];
        releaseBody(ctl, fx.hand, bd.kind, bd.id, byRay ? 'ray drop' : 'drop', {
          ray: byRay,
          near: bd.near,
        });
        break;
      }
      const v = xrnear.fitVelocity(ctl.samples[fx.hand] || []);
      handleDrop(ctl, fx.hand, Math.hypot(...v) > 0.25 ? { ...fx.drag, throwV: v } : fx.drag);
      break;
    }
    case 'ptt-start':
      startPtt(ctl, fx.target);
      break;
    case 'ptt-stop':
      stopPtt(ctl);
      break;
    case 'ptt-cancel':
      cancelPtt(ctl);
      break;
    case 'recenter':
      recenterNow(ctl, false);
      break;
    case 'toast':
      toast(ctl, fx.text);
      break;
    default:
      break;
  }
}

// a stick event (ev) writes 'stick owner <hand> <owner> axes <i> y <y> x <x> raw [...]' at once on an owner change and
// then every second while the stick is pushed (not only on a change)
export function stickOwner(ctl, hand, ev = null) {
  let who = null;
  try {
    who =
      ctl.rooms && typeof ctl.rooms.stickClaim === 'function' ? ctl.rooms.stickClaim(hand) : null;
  } catch {
    who = null;
  }
  if (!who)
    who = ctl.panelGrabs[hand]
      ? 'panel'
      : ctl.inputSt.drag && ctl.inputSt.drag[hand]
        ? 'drag'
        : 'scroll';
  const changed = ctl.stickOwners[hand] !== who;
  ctl.stickOwners[hand] = who;
  const now = ev && Number.isFinite(ev.now) ? ev.now : Date.now();
  if (ev && (changed || now - (ctl.stickLogAt[hand] || 0) >= 1000)) {
    ctl.stickLogAt[hand] = now;
    const f = (v) => (Number(v) || 0).toFixed(2);
    ctl.dlog.add(
      'inputs',
      'stick owner ' +
        hand +
        ' ' +
        who +
        ' axes ' +
        (Number.isFinite(ev.axes) ? ev.axes : -1) +
        ' y ' +
        f(ev.y) +
        ' x ' +
        f(ev.x) +
        (Array.isArray(ev.raw) ? ' raw [' + ev.raw.map(f).join(',') + ']' : ''),
    );
  } else if (!ev && changed) ctl.dlog.add('inputs', 'stick owner ' + hand + ' ' + who);
  return who;
}

export function feed(ctl, ev) {
  if (!ev || typeof ev !== 'object') return;
  const evt = { ...ev };
  if (evt.now == null) evt.now = Date.now();
  if (evt.dt == null) evt.dt = 0.016;
  if (evt.t === 'hover') {
    if (!evt.ray) evt.ray = rayForHook(ctl, evt.hand, evt.hit, ctl.inputSt);
    if (!evt.hit) evt.hit = noneHit();
  }
  if (
    (evt.t === 'squeezestart' ||
      evt.t === 'squeezeend' ||
      evt.t === 'select' ||
      evt.t === 'tdown' ||
      evt.t === 'tup' ||
      evt.t === 'ptt' ||
      evt.t === 'stickclick' ||
      evt.t === 'stick' ||
      evt.t === 'cancel') &&
    !evt.hand
  )
    evt.hand = 'mouse';
  // a consumer that throws is named in the Debug log (frameError, once a second) and the event goes on to the next one
  try {
    if (ctl.faults.has('slides')) throw new Error('injected fault');
    if (ctl.slides.onEvent(evt)) return;
  } catch (err) {
    frameError(ctl, 'slides ' + evt.t, err);
  }
  if (ctl.rooms) {
    try {
      if (ctl.faults.has('room input')) throw new Error('injected fault');
      if (evt.t === 'tup' && ctl.rooms.onInput({ ...evt, t: 'select', now: evt.now })) return true;
      if (ctl.rooms.onInput(evt)) return true; // a stick click taken by a room mode (lock) never also toggles the menu
    } catch (err) {
      frameError(ctl, 'room input ' + evt.t, err);
    }
  }
  if (evt.t === 'stickclick') return false; // only a room mode takes it
  // ONE owner of each hand's stick, decided per event (stickOwner): a room tool that claims it (a held calibration
  // point, far placement in an open wizard), a held panel (distance, or with the trigger the width), else the input machine
  // (a ray drag's push / pull, a chat's scroll). Nothing keeps a claim: closing a tool simply stops it claiming.
  // the stick of a hand that holds a SPHERE (a trigger / grip ray drag, or a near grab): forward / back = distance (the
  // existing rule), left / right = yaw of the sphere (the agents turn with it as one body), 45-degree diagonals = nothing
  if (evt.t === 'stick' && ctl.panelRs && guard(ctl, 'stick zoom', () => panelZoomStick(ctl, evt)))
    return; // two grips on a panel: the stick is its content zoom
  if (evt.t === 'stick')
    guard(ctl, 'stick sphere', () => {
      const dg = ctl.inputSt.drag && ctl.inputSt.drag[evt.hand];
      const ng = ctl.nearGrabs[evt.hand];
      const gid = dg && dg.kind === 'group' ? dg.id : ng && ng.kind === 'group' ? ng.id : null;
      if (gid && stickOwner(ctl, evt.hand) !== 'panel') {
        const r = sphereStick(ctl.sphereAx[evt.hand], evt);
        ctl.sphereAx[evt.hand] = r.st;
        evt.y = r.y;
        if (r.yaw && ctl.scene.bodies) {
          ctl.scene.bodies.spin(gid, {
            dq: [0, Math.sin(r.yaw / 2), 0, Math.cos(r.yaw / 2)],
            rigid: true,
          });
          ctl.stickFacing[gid] = (ctl.stickFacing[gid] || 0) + r.yaw;
        }
      } else if (ctl.sphereAx[evt.hand]) delete ctl.sphereAx[evt.hand];
    });
  if (evt.t === 'stick') {
    const who = guard(ctl, 'stick owner', () => stickOwner(ctl, evt.hand, evt)) || 'scroll';
    if (roomOwnsStick(who) && guard(ctl, 'stick room', () => ctl.rooms.onStick(evt))) return;
    if (who === 'panel') {
      const d = ctl.inputSt.drag && ctl.inputSt.drag[evt.hand];
      guard(ctl, 'stick panel', () =>
        panelStick(
          ctl,
          evt.hand,
          Number(evt.y) || 0,
          Number(evt.dt) || 0,
          !!(evt.trig || (d && d.trig)),
          Number.isFinite(evt.axes) ? evt.axes : -1,
        ),
      );
      return;
    }
  }
  const lh = localHead(ctl);
  const stepCtx = {
    head: { pos: lh.pos, yaw: lh.yaw },
    holdDrag: ctl.aim === 'ray',
    triggerDrag: ctl.aim === 'gravity' || ctl.aim === 'alyx',
    aim: ctl.aim,
    legacyGrab: legacyGrab(ctl),
  };
  let res;
  try {
    if (ctl.faults.has('input')) throw new Error('injected fault');
    res = input.step(ctl.inputSt, evt, stepCtx);
  } catch (err) {
    frameError(ctl, 'input ' + evt.t, err);
    return;
  }
  if (!res) return;
  ctl.inputSt = res.st || ctl.inputSt;
  if (evt.t === 'hover') {
    if (evt.ray) ctl.lastRay[evt.hand] = evt.ray;
    setHoverLocal(ctl, evt.hand, 'show' in evt ? evt.show : evt.hit); // the near target is the highlight then
  }
  if (evt.t === 'stick') {
    const d = ctl.inputSt.drag && ctl.inputSt.drag[evt.hand];
    const ray = ctl.lastRay[evt.hand];
    if (d && ray) {
      const bd = ctl.bodyDrags[evt.hand];
      if (bd) holdBody(ctl, evt.hand, bd.kind, bd.id, remoteDragPos(ray, d.dist, d.off, d.dir0));
      else
        setGhostLocal(
          ctl,
          evt.hand,
          { kind: d.kind, id: d.id },
          remoteDragPos(ray, d.dist, d.off, d.dir0),
        );
    }
  }
  const fxList = Array.isArray(res.fx) ? res.fx : res.fx ? [res.fx] : [];
  for (const fx of fxList) {
    try {
      handleFx(ctl, fx, evt);
    } catch (err) {
      frameError(ctl, 'fx ' + (fx && fx.t), err);
    }
  }
  const fc = focusedChat(ctl);
  const want = fc ? fc.ref : null;
  if (ctl.inputSt.focusChat !== want) ctl.inputSt.focusChat = want;
  const key = hoverKey(ctl);
  if (key !== ctl.lastHoverKey) {
    ctl.lastHoverKey = key;
    applyLabels(ctl);
  }
}

// Hover changes only which names show and the hover tag (scene.setLabelState): no fleet rebuild, no atlas repaint.
export function applyLabels(ctl) {
  if (!ctl.model) return;
  const hoverIds = collectHoverIds(ctl, ctl.model);
  const plan = labelPlanNow(ctl, ctl.model);
  try {
    if (typeof ctl.scene.setLabelState === 'function')
      ctl.scene.setLabelState({ labels: plan.agents, hoverIds, projects: plan.projects });
    else scheduleRedraw(ctl);
  } catch (err) {
    console.error(err);
  }
}
