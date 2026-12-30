import { groupNear } from './aim.js';
import { capDraw, capLog, capStopNow } from './capture.js';
import { micFeed } from './chats.js';
import { exitNow } from './debug.js';
import { setHoverLocal } from './drop.js';
import { feed } from './fx.js';
import { endAlyx, endGrav, startAlyx, startGrav } from './gravity.js';
import { endWorldRot, maybeWorldRot } from './keys.js';
import { endNear, startNear } from './near.js';
import { panelObjOf } from './panelgrab.js';
import { endTwoHand, immGate, immRelease, maybePinch } from './pinch.js';
import { maybePanelResize } from './size.js';
import { headState } from './view.js';
import * as bind from '../input/bind.js';
import { isPureHand } from '../input/rules.js';
import { bound } from '../kernel/bound.js';
import { describeAll, describeSource, inputsKey, sourceText } from '../kernel/diag.js';
import * as btncap from '../ui/btncap.js';

// Slots 0/1 are the scene's controller objects (tracked-pointer controllers and hands alike). A slot works as soon as it has a pose;
// a 'connected' event only improves what we know (hand, gamepad). The session's own inputSources fill in when it never came.
export function sessionSources(ctl) {
  try {
    return ctl.xrSession && ctl.xrSession.inputSources
      ? Array.from(ctl.xrSession.inputSources)
      : [];
  } catch {
    return [];
  }
}

export function isLive(ctl, obj) {
  try {
    obj.updateMatrixWorld(true);
    const e = obj.matrixWorld.elements;
    return !!obj.visible && Math.abs(e[12]) + Math.abs(e[13]) + Math.abs(e[14]) > 1e-6;
  } catch {
    return false;
  }
}

// the scene's own record of which source three.js put in slot i (its 'connected' / 'disconnected' listeners are attached
// before any session, so this is the truth the ray, the slot pose and the pill are drawn from). null = the scene cannot tell.
function sceneSlotSources(ctl) {
  if (!ctl.scene.renderer || !ctl.scene.renderer.xr || typeof ctl.scene.controllers !== 'function')
    return null;
  try {
    const l = ctl.scene.controllers();
    return Array.isArray(l) && l.length === ctl.xrControllers.length
      ? l.map((e) => (e && e.inputSource) || null)
      : null;
  } catch {
    return null;
  }
}

function slotInfo(ctl, c, i) {
  const src = c.inputSource || null;
  let pos = null;
  try {
    pos =
      isLive(ctl, c.obj) && typeof ctl.scene.slotPos === 'function' ? ctl.scene.slotPos(i) : null;
  } catch {
    pos = null;
  }
  let wrist = false;
  try {
    wrist = !!(src && src.hand && typeof src.hand.get === 'function' && src.hand.get('wrist'));
  } catch {
    wrist = false;
  }
  return {
    i,
    src,
    handedness: src ? src.handedness : null,
    pos,
    hand: !!(src && src.hand),
    profiles: src && Array.isArray(src.profiles) ? src.profiles : [],
    spaces: { grip: !!(src && src.gripSpace), ray: !!(src && src.targetRaySpace), wrist },
  };
}

// a missing slot keeps the pill on its wrist for WRIST_GRACE_MS (a one-frame dropout, a source list that changes);
// then it detaches (the scene hides the pill) and reattaches when the source returns. Both are logged with the reason.
function wristWhy(ctl, slots) {
  const s = slots.find((x) => x.handedness === ctl.wristHand);
  if (!s)
    return ctl.xrControllers.some((c) => c.inputSource)
      ? 'no source with handedness ' + ctl.wristHand
      : 'no input sources';
  return s.live ? 'unknown' : 'pose lost';
}

export function wristTick(ctl) {
  if (!ctl.xrControllers.length) return;
  // a source that tells its handedness late (or a guessed slot that gets its pose) is re-bound in THIS frame, not at the
  // next 5 s 'tick' refresh (the window in which the right controller carried the left hand's label, held point and pill)
  if (ctl.lastBindKey != null) {
    const k = bind.bindKey(
      ctl.xrControllers.map((c) => ({
        handedness: c.inputSource ? c.inputSource.handedness : null,
        live: isLive(ctl, c.obj),
      })),
      ctl.bindWhy,
    );
    if (k !== ctl.lastBindKey) {
      ctl.lastBindKey = k;
      refreshSources(ctl, 'handedness');
      return;
    }
  }
  const slots = ctl.xrControllers.map((c, i) => ({
    i,
    handedness: c.inputSource ? c.inputSource.handedness : null,
    live: isLive(ctl, c.obj),
    pure: isPureHand(c.inputSource),
    bound: c.hand,
    trusted: c.handTrusted !== false,
  }));
  const r = bind.wristSlot(
    slots,
    ctl.wristHand,
    ctl.lastWristSlot == null ? null : ctl.lastWristSlot,
  );
  // the grace holds the pill on its slot through a dropout of ITS source; a slot that now holds ANOTHER source (three.js
  // gave the new right controller the freed slot 0) is not held: that drew the pill on the right controller for the grace and longer
  if (r.slot == null && ctl.wristHoldSt.slot != null) {
    const c = ctl.xrControllers[ctl.wristHoldSt.slot];
    if (c && c.inputSource && ctl.wristSrc && c.inputSource !== ctl.wristSrc) {
      ctl.wristHoldSt.slot = null;
      ctl.wristHoldSt.lostAt = null;
      ctl.wristHoldSt.everLost = true;
    }
  }
  const h = bind.wristHold(ctl.wristHoldSt, r, performance.now());
  if (r.slot != null && ctl.xrControllers[r.slot])
    ctl.wristSrc = ctl.xrControllers[r.slot].inputSource || null;
  if (h.event === 'hold')
    ctl.dlog.add('view', 'exit pill holding on slot ' + h.slot + ' (' + wristWhy(ctl, slots) + ')');
  if (h.slot !== ctl.lastWristSlot) {
    ctl.lastWristSlot = h.slot;
    try {
      if (typeof ctl.scene.setWristSlot === 'function') ctl.scene.setWristSlot(h.slot);
    } catch {
      /* ignore */
    }
    ctl.dlog.add(
      'view',
      'exit hand ' +
        ctl.wristHand +
        ' slot ' +
        (h.slot == null ? 'none' : h.slot) +
        ' (' +
        (h.slot == null ? 'missing' : r.why) +
        ')',
    );
  }
  if (h.event === 'detach')
    ctl.dlog.add(
      'view',
      'exit pill detached: ' +
        wristWhy(ctl, slots) +
        ' for ' +
        bind.WRIST_GRACE_MS +
        ' ms, shown in the view',
    );
  else if (h.event === 'reattach')
    ctl.dlog.add('view', 'exit pill reattached on slot ' + h.slot + ' (' + r.why + ')');
}

// the menu rescue starts the pill over (binding and held pose), whatever state it was stuck in
export function wristReset(ctl) {
  ctl.wristHoldSt.slot = null;
  ctl.wristHoldSt.lostAt = null;
  ctl.wristHoldSt.everLost = false;
  ctl.lastWristSlot = undefined;
  ctl.wristSrc = null;
  try {
    if (typeof ctl.scene.resetWrist === 'function') ctl.scene.resetWrist();
  } catch {
    /* ignore */
  }
  wristTick(ctl);
}

export function refreshSources(ctl, why) {
  const list = sessionSources(ctl);
  const desc = describeAll(list);
  const key = inputsKey(desc);
  if (typeof ctl.onInputs === 'function') {
    try {
      ctl.onInputs(desc);
    } catch {
      /* ignore */
    }
  }
  const changed = key !== ctl.lastInputsKey;
  ctl.lastInputsKey = key;
  // a slot's source is the one three.js drives that slot with (the scene's record): the grip pose, the gamepad and the
  // handedness must come from the same source as the slot's ray and pose. The old guess by index (inputSources[i] for a slot whose
  // source had left) could give slot 0 the other hand's source for seconds: its grip moved the held point, its handedness the pill.
  const truth = sceneSlotSources(ctl);
  ctl.xrControllers.forEach((c, i) => {
    if (truth) {
      const t = truth[i];
      c.inputSource = t && list.includes(t) ? t : null;
      return;
    }
    if (c.inputSource && !list.includes(c.inputSource)) c.inputSource = null;
    // no scene record (a stub scene): only a slot that never got its own 'connected' event guesses its source by index
    if (
      !c.inputSource &&
      !c.connected &&
      list[i] &&
      !ctl.xrControllers.some((o) => o !== c && o.inputSource === list[i])
    )
      c.inputSource = list[i];
  });
  const slots = ctl.xrControllers.map(bound(ctl, slotInfo));
  const res = bind.bindHands(slots, ctl.bindSticky, headState(ctl), ctl.bindTrust);
  ctl.bindSticky = res.sticky;
  ctl.bindTrust = res.trust || new Map();
  ctl.bindWhy = res.why || [];
  ctl.lastBindKey = bind.bindKey(
    slots.map((sl, i) => ({
      handedness: sl.handedness,
      live: isLive(ctl, ctl.xrControllers[i].obj),
    })),
    ctl.bindWhy,
  );
  let relabel = false;
  ctl.xrControllers.forEach((c, i) => {
    const k = res.hands[i];
    if (c.hand !== k || c.boundSrc !== c.inputSource) {
      if (c.hand !== k) relabel = true;
      if (c.hand) {
        feed(ctl, { t: 'cancel', hand: c.hand });
        delete ctl.inputSt.hover[c.hand];
        setHoverLocal(ctl, c.hand, null);
        delete ctl.samples[c.hand];
      }
      delete ctl.samples[k];
      c.hand = k;
      c.boundSrc = c.inputSource;
    }
    c.handTrusted = !!(res.trusted && res.trusted[i]);
    if (typeof ctl.scene.setRayHand === 'function') ctl.scene.setRayHand(i, c.hand);
  });
  wristTick(ctl);
  const now = Date.now();
  if (why === 'start') ctl.bindLogUntil = now + 10000;
  ctl.lastBindLine = bind.bindLine(slots, res, ctl.samples);
  if (
    relabel ||
    changed ||
    why === 'connected' ||
    why === 'disconnected' ||
    (now < ctl.bindLogUntil && now - ctl.bindLogAt >= 1000)
  ) {
    ctl.bindLogAt = now;
    ctl.dlog.add('inputs', 'bind (' + why + ') ' + ctl.lastBindLine);
  }
}

export function setupControllers(ctl) {
  if (ctl.xrSetup) return;
  ctl.xrSetup = true;
  let list = [];
  try {
    list = ctl.scene.controllers ? ctl.scene.controllers() : [];
  } catch {
    list = [];
  }
  if (!list || !list.length) {
    const xr = ctl.scene.renderer && ctl.scene.renderer.xr;
    if (xr && xr.getController) {
      list = [0, 1].map((i) => ({
        hand: i === 0 ? 'left' : 'right',
        object3d: xr.getController(i),
        inputSource: null,
      }));
    }
  }
  for (const entry of list || []) {
    const obj = entry && (entry.object3d || entry.object || entry);
    if (!obj || typeof obj.addEventListener !== 'function') continue;
    const ctrl = {
      obj,
      hand: entry.hand === 'right' ? 'right' : 'left',
      inputSource: entry.inputSource || null,
      pttPressed: false,
      recenterAt: 0,
      recenterSent: false,
      squeezing: false,
      pressedNow: new Set(),
      pressedLast: [],
    };
    const on = (type, fn) => {
      obj.addEventListener(type, fn);
      ctl.cleanups.push(() => obj.removeEventListener(type, fn));
    };
    on('connected', (e) => {
      const src = e && (e.data || e.inputSource);
      if (src) {
        if (ctrl.inputSource !== src) delete ctl.samples[ctrl.hand]; // a new source in this slot: its old trace is not this hand's
        ctrl.inputSource = src;
        ctrl.connected = true;
        ctl.dlog.add('inputs', 'connected: ' + sourceText(describeSource(src)));
      } else ctl.dlog.add('inputs', 'connected without a source');
      refreshSources(ctl, 'connected');
    });
    on('disconnected', () => {
      ctrl.inputSource = null;
      ctrl.connected = false;
      if (ctrl.micHeld) micFeed(ctl, { t: 'lost', hand: ctrl.micHeld.hand });
      ctrl.micHeld = null;
      ctl.dlog.add('inputs', 'disconnected ' + ctrl.hand);
      refreshSources(ctl, 'disconnected');
    });
    on('selectstart', () => {
      // while capturing, the trigger is logged and swallowed; on the indicator's Stop it stops the capture
      if (ctl.capSt.on) {
        const ch = ctl.inputSt.hover && ctl.inputSt.hover[ctrl.hand];
        const onStop = !!(
          ch &&
          ch.kind === 'button' &&
          ch.panel === btncap.CAP_PANEL.id &&
          ch.button === 'cap-stop'
        );
        const r = btncap.capSelect(ctl.capSt, ctrl.hand, onStop);
        ctl.capSt = r.st;
        capLog(ctl, r.lines);
        ctrl.capSel = true;
        if (onStop) capStopNow(ctl, 'stop button');
        else capDraw(ctl);
        return;
      }
      // a hand (or controller) touching the wrist pill presses it, wherever its ray points
      try {
        const i = ctl.xrControllers.indexOf(ctrl);
        if (
          i !== ctl.lastWristSlot &&
          typeof ctl.scene.wristNear === 'function' &&
          ctl.scene.wristNear(ctl.scene.slotPos(i))
        ) {
          exitNow(ctl, 'wrist touch');
          return;
        }
      } catch {
        /* no pose */
      }
      // only a pure hand pinches; a controller whose source also carries fingers (>= 2 buttons) never moves an agent by its trigger
      if (isPureHand(ctrl.inputSource) && ctl.nearTargets[ctrl.hand] && startNear(ctl, ctrl)) {
        ctrl.pinchGrab = true;
        if (ctl.nearGrabs[ctrl.hand]) ctl.nearGrabs[ctrl.hand].pinch = true;
        return;
      } // a hand's pinch grabs what it touches
      const hit = ctl.inputSt.hover && ctl.inputSt.hover[ctrl.hand];
      if (hit && hit.kind === 'button' && hit.button === 'mic' && hit.panel && !ctl.ro) {
        // push to talk on the button: this trigger holds the recording until it is released
        ctrl.micHeld = { panel: hit.panel, hand: ctrl.hand };
        const po = panelObjOf(ctl, hit.panel);
        if (po && po.panel && typeof po.panel.flash === 'function') po.panel.flash('mic');
        const chat = ctl.openChats.get(hit.panel);
        if (chat && !chat.gone && !chat.closed)
          micFeed(ctl, { t: 'down', hand: ctrl.hand, ref: chat.ref });
        return;
      }
      feed(ctl, { t: 'tdown', hand: ctrl.hand });
    });
    on('selectend', () => {
      if (ctrl.capSel) {
        ctrl.capSel = false;
        return;
      } // the end of a swallowed trigger
      if (ctrl.pinchGrab) {
        ctrl.pinchGrab = false;
        if (!endTwoHand(ctl, ctrl.hand)) endNear(ctl, ctrl.hand);
        return;
      }
      if (ctrl.micHeld) {
        const h = ctrl.micHeld.hand;
        ctrl.micHeld = null;
        micFeed(ctl, { t: 'up', hand: h });
        return;
      }
      feed(ctl, { t: 'tup', hand: ctrl.hand });
    });
    // near grab first: a hand touching something takes it with the hand; otherwise the ray grab as before
    on('squeezestart', () => {
      if (ctl.capSt.on) {
        ctrl.capSq = true;
        capLog(ctl, ['cap ' + (ctrl.hand === 'right' ? 'R' : 'L') + ' squeeze swallowed']);
        return;
      }
      ctrl.squeezing = true;
      // the room tools see the grip FIRST: ray + grip on a placed calibration point is the point drag in
      // every aim mode and place (the room feed creates it); anything else that takes the grip is logged while a wizard is open
      if (ctl.rooms && typeof ctl.rooms.gripClaim === 'function') {
        let claim = false;
        try {
          claim = !!ctl.rooms.gripClaim(ctrl.hand);
        } catch {
          claim = false;
        }
        if (claim) {
          feed(ctl, { t: 'squeezestart', hand: ctrl.hand });
          return;
        }
      }
      const miss = (owner) => {
        if (ctl.rooms && typeof ctl.rooms.gripMiss === 'function') {
          try {
            ctl.rooms.gripMiss(ctrl.hand, owner);
          } catch {
            /* log only */
          }
        }
      };
      if (ctrl.pose && maybePanelResize(ctl, ctrl.hand, ctrl.pose)) {
        miss('resize');
        return;
      } // both grips on a chat: resize it
      // the ray on a chat takes the grip for that chat (the panel drag), not the sphere the hand touches
      const gtn = ctl.grabTs[ctrl.hand];
      const panelOnRay = !!(gtn && gtn.via === 'ray' && gtn.kind === 'panel');
      const rest = () => {
        if (!panelOnRay && ctl.nearTargets[ctrl.hand] && startNear(ctl, ctrl)) {
          miss('near');
          return;
        }
        if (ctrl.pose && maybePinch(ctl, ctrl.hand, ctrl.pose)) {
          miss('pinch');
          return;
        }
        if (maybeWorldRot(ctl, ctrl.hand)) {
          miss('worldrot');
          return;
        } // both controllers raised, both grips on nothing: turn the world
        // the force gestures only for a FAR sphere; an agent or a sphere in the user space is the plain grip drag
        const gt = ctl.gravTargets[ctrl.hand],
          forceOk = gt && gt.kind === 'group' && !groupNear(ctl, gt.id);
        if (ctl.aim === 'gravity' && forceOk && startGrav(ctl, ctrl)) {
          miss('gravity');
          return;
        }
        if (ctl.aim === 'alyx' && forceOk && startAlyx(ctl, ctrl)) {
          miss('alyx');
          return;
        }
        miss('input');
        feed(ctl, { t: 'squeezestart', hand: ctrl.hand });
      };
      // a grip on a sphere in the user space (or on the empty inside of an expanded one) waits for a move or pendMs before
      // it grabs, so a double press never throws or nudges; the second press of a double toggles the immersive size
      if (!panelOnRay && immGate(ctl, ctrl, rest)) {
        miss('immerse');
        return;
      }
      rest();
    });
    on('squeezeend', () => {
      if (ctrl.capSq) {
        ctrl.capSq = false;
        return;
      }
      ctrl.squeezing = false;
      if (immRelease(ctl, ctrl)) return; // a tap (kept for the second press) or the release of a toggling press
      if (ctl.worldRot && ctl.worldRot.hands.includes(ctrl.hand)) {
        endWorldRot(ctl);
        return;
      }
      if (endTwoHand(ctl, ctrl.hand)) return; // one of two grips: the other hand carries on
      if (ctl.nearGrabs[ctrl.hand]) {
        endNear(ctl, ctrl.hand);
        return;
      }
      if (ctl.gravHolds[ctrl.hand]) {
        endGrav(ctl, ctrl.hand);
        return;
      }
      if (ctl.alyxHolds[ctrl.hand]) {
        endAlyx(ctl, ctrl.hand);
        return;
      }
      feed(ctl, { t: 'squeezeend', hand: ctrl.hand });
    });
    ctl.xrControllers.push(ctrl);
  }
  if (ctl.xrSession && typeof ctl.xrSession.addEventListener === 'function') {
    const fn = () => refreshSources(ctl, 'change');
    ctl.xrSession.addEventListener('inputsourceschange', fn);
    ctl.cleanups.push(() => {
      try {
        ctl.xrSession.removeEventListener('inputsourceschange', fn);
      } catch {
        /* gone */
      }
    });
  }
  refreshSources(ctl, 'start');
}
