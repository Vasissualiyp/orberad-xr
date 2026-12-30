import {
  agentToGroup,
  controllerRay,
  frameCands,
  markNear,
  objPosOf,
  pickRay,
  rayPoseOf,
  refGid,
} from './aim.js';
import {
  activeModeInfo,
  cluesDirty,
  processPhysicalEdges,
  tableHasAction,
  tableMenuBound,
} from './buttons.js';
import { capPad, capTickNow } from './capture.js';
import { micFeed, micTick, toast } from './chats.js';
import { findLearned, redrawTools, saveBtnMap } from './debug.js';
import { flickTick } from './facing.js';
import { feed, stickOwner } from './fx.js';
import { gravHover } from './gravity.js';
import { addSample, hap } from './hold.js';
import { backAction, frameError, guard, worldRotTick } from './keys.js';
import { isLive, refreshSources, sessionSources, wristReset } from './sources.js';
import { dist3, fin3, noneHit, rotY } from './start.js';
import { homeObj, homeYaw } from './view.js';
import * as xrgrab from '../grab/grab.js';
import * as xrtip from '../grab/tip.js';
import { DEFAULT, boundActions, merge, sample } from '../input/buttons.js';
import { physMap } from '../input/logical.js';
import * as menugest from '../input/menugest.js';
import { grabTarget as logicGrabTarget, stickAxes } from '../input/rules.js';
import { bound } from '../kernel/bound.js';
import { D } from '../kernel/dims.js';
import { worldToLocal } from '../math/geom.js';

const padSig = (ctl, pad) => {
  const f = (v) => (Number(v) || 0).toFixed(2);
  const ax = Array.from(pad.axes || [])
    .slice(0, 6)
    .map(f);
  const bt = Array.from(pad.buttons || [])
    .slice(0, 8)
    .map((b) => (b ? f(b.value) + (b.pressed ? '*' : '') : '-'));
  return 'axes [' + ax.join(',') + '] buttons [' + bt.join(',') + ']';
};

function padLog(ctl, ctrl, now, text) {
  const L = ctrl.hand === 'right' ? 'R' : ctrl.hand === 'left' ? 'L' : String(ctrl.hand || '?');
  if (text === ctrl.padLogSig || now - (ctrl.padLogAt || 0) < ctl.PAD_LOG_MS) return;
  ctrl.padLogSig = text;
  ctrl.padLogAt = now;
  const src = ctrl.inputSource;
  ctl.dlog.add(
    'inputs',
    'pad ' +
      L +
      ': ' +
      text +
      ' (slot ' +
      ctl.xrControllers.indexOf(ctrl) +
      (src ? ', src ' + (src.handedness || '?') + (src.hand ? ' hand' : '') : '') +
      ')',
  );
}

function padSource(ctl, ctrl, now) {
  const src = ctrl.inputSource;
  if (!src || !ctl.xrSession) return src || null;
  const list = sessionSources(ctl);
  if (list.includes(src)) return src;
  // the slot still holds a source the session dropped: its gamepad is frozen. Rebind now (at most once a second), log it, read the new one.
  if (now - ctl.staleRefreshAt >= 1000) {
    ctl.staleRefreshAt = now;
    ctl.dlog.add(
      'inputs',
      'pad ' + ctrl.hand + ': stale source (not in the session list), rebinding',
    );
    try {
      refreshSources(ctl, 'stale pad');
    } catch (err) {
      frameError(ctl, 'stale pad', err);
    }
  }
  return ctrl.inputSource && list.includes(ctrl.inputSource) ? ctrl.inputSource : null;
}

// the controller's buttons and stick, every frame, whatever the hand holds (reading them only after the ray
// part, which is skipped while the hand holds something, so grip + stick never reached a panel held by the HAND)
// the raw read cannot be skipped by a consumer: padDown is stored first, then each consumer (zoom click, ptt, recentre / Back,
// room stick click, the stick) runs in its own guard
function readPad(ctl, ctrl, now, dt) {
  const srcNow = padSource(ctl, ctrl, now);
  const pad = srcNow && srcNow.gamepad;
  if (!pad) {
    padLog(ctl, ctrl, now, !srcNow ? 'no source' : 'no gamepad');
    return;
  }
  const buttons = pad.buttons || [];
  const axes = pad.axes || [];
  const pr = (i) => !!(buttons[i] && buttons[i].pressed);
  // once the stick has been seen on axes 2/3, axes 0/1 are the D-pad / touchpad pair (input/buttons.js dpadOf): the stick
  // stays on 2/3 (a D-pad press on 0/1 used to win stickAxes' "most deflected pair", move the stick there and steer like a stick)
  const sa =
    ctrl.stickAxesI === 2 && axes.length >= 4
      ? { x: Number(axes[2]) || 0, y: Number(axes[3]) || 0, i: 2 }
      : stickAxes(axes);
  const smp = sample(pad, ctrl.stickAxesI);
  const modeInfo = activeModeInfo(ctl);
  const modeOn = !!(modeInfo && modeInfo.mode && modeInfo.table);
  const teachNow = !!ctl.teach;
  const beforeLearn = ctl.btnArmed ? ctl.btns.learned() : null;
  const r = ctl.btns.step(ctrl.hand, smp, now);
  if (ctl.capSt.on) {
    guard(ctl, 'pad capture', () => capPad(ctl, ctrl, smp, now));
    return;
  } // logged and swallowed (before Teach)
  if (!teachNow && ctl.btnArmed && beforeLearn) {
    const afterLearn = ctl.btns.learned();
    if (JSON.stringify(beforeLearn) !== JSON.stringify(afterLearn)) {
      const act = ctl.btnArmed;
      ctl.btnArmed = null;
      const found = findLearned(ctl, beforeLearn, afterLearn, act);
      if (found) {
        const lbl =
          act === 'back' ? 'Back' : act === 'talk' ? 'Talk' : act === 'recentre' ? 'Recentre' : act;
        const sid =
          found.src && found.src.b != null
            ? String(found.src.b)
            : 'dpad-' + (found.src && found.src.dpad);
        ctl.btnNote = lbl + ' = ' + (found.hand === 'right' ? 'R' : 'L') + sid;
        // keep the logical physical map in step with a legacy per-action Learn (a stored btnMap stays usable)
        let lg = null;
        const fsrc = found.src;
        if (fsrc && fsrc.dpad) lg = 'L.' + String(fsrc.dpad).toUpperCase();
        else if (found.hand === 'right')
          lg =
            act === 'talk' ? 'R.A' : act === 'back' ? 'R.B' : act === 'recentre' ? 'R.STICK' : null;
        else
          lg =
            act === 'talk' ? 'L.X' : act === 'back' ? 'L.Y' : act === 'recentre' ? 'L.STICK' : null;
        if (lg && fsrc) {
          const bs = fsrc.b != null ? { b: fsrc.b } : { dpad: fsrc.dpad };
          ctl.taught[lg] =
            bs.b != null ? { hand: found.hand, b: bs.b } : { hand: found.hand, dpad: bs.dpad };
          ctl.phys = physMap(ctl.taught);
          cluesDirty(ctl);
        }
        saveBtnMap(ctl);
        ctl.dlog.add('buttons', 'learned ' + ctl.btnNote);
        toast(ctl, 'Learned: ' + ctl.btnNote);
        redrawTools(ctl);
      }
    }
  }
  const stickDown = smp.down.has(3);
  // this frame's, for the menu gesture (`at`, the poll frame, makes one older than the last frame unusable: a lost pad or a skipped frame must never leave a click held)
  ctrl.padDown = {
    at: ctl.pollFrame,
    a: r.actions.lockFace,
    b: r.actions.lockUpright,
    trig: pr(0),
    grip: pr(1),
    stick: stickDown,
    defl: Math.hypot(sa.x || 0, sa.y || 0),
  };
  for (let bi = 0; bi < buttons.length && bi < 32; bi++) if (pr(bi)) ctrl.pressedNow.add(bi);
  guard(ctl, 'pad log', () => padLog(ctl, ctrl, now, padSig(ctl, pad)));
  guard(ctl, 'pad logical', () => processPhysicalEdges(ctl, ctrl, smp, now, modeInfo));
  // every edge goes into the Debug log at once (never rate-limited) and the report's buttonsLine
  const handL = ctrl.hand === 'right' ? 'R' : ctrl.hand === 'left' ? 'L' : String(ctrl.hand || '?');
  const profs = Array.isArray(srcNow.profiles) && srcNow.profiles.length ? srcNow.profiles : ['?'];
  const p0 = String(profs[0] || '?');
  const nBtns = typeof buttons.length === 'number' ? buttons.length : 0;
  guard(ctl, 'pad buttons log', () => {
    if (modeOn || teachNow) return;
    if (!r.edges.length) return;
    const tbl = merge(DEFAULT, ctl.btns.learned());
    for (const e of r.edges) {
      const bound = boundActions(tbl, ctrl.hand, e.src);
      const boundTxt = bound.length ? bound.join(', ') : '(none)';
      const srcTxt = e.src.b != null ? String(e.src.b) : 'dpad-' + e.src.dpad;
      const line =
        'btn ' +
        handL +
        ' ' +
        srcTxt +
        ' ' +
        (e.down ? 'down' : 'up ' + Math.round(e.ms) + ' ms') +
        ' -> ' +
        boundTxt +
        ' [' +
        p0 +
        ' ' +
        nBtns +
        'b]';
      ctl.dlog.add('buttons', line);
      ctl.btnEdges.push(line);
      if (ctl.btnEdges.length > 40) ctl.btnEdges.shift();
      if (
        e.down &&
        e.src.b != null &&
        e.src.b !== 0 &&
        e.src.b !== 1 &&
        !(e.src.b >= 12 && e.src.b <= 15) &&
        !bound.length
      ) {
        const key = ctrl.hand + '|' + e.src.b;
        if (!ctl.btnWarned.has(key)) {
          ctl.btnWarned.add(key);
          toast(ctl, 'Button ' + handL + e.src.b + ' is not bound: Debug > Tools > Learn');
        }
      }
    }
  });
  const pressed = !modeOn && !teachNow ? r.actions.talk : false;
  // a stick click (rising edge) while two grips hold a panel resets its content zoom
  const sClick = stickDown;
  const twoOnPanel = !!(
    ctl.panelRs &&
    Array.isArray(ctl.panelRs.hands) &&
    ctl.panelRs.hands.includes(ctrl.hand)
  );
  guard(ctl, 'pad zoom click', () => {
    if (
      sClick &&
      !ctrl.zoomClick &&
      (twoOnPanel || /\+click$/.test(String(stickOwner(ctl, ctrl.hand) || '')))
    )
      feed(ctl, { t: 'stick', hand: ctrl.hand, x: 0, y: 0, dt: 0, click: true });
  });
  ctrl.zoomClick = sClick;
  // X/A and Y/B are the panel's lock buttons while that hand holds a panel (no push-to-talk, no Back, no recentre)
  const heldPanel = !!ctl.panelGrabs[ctrl.hand];
  if (pressed && heldPanel) ctrl.pttSwallow = true; // pressed as a lock: it is not push-to-talk even after the panel is let go
  if (!pressed) ctrl.pttSwallow = false;
  const ptt = pressed && !ctrl.pttSwallow;
  if (ptt !== ctrl.pttPressed) {
    ctrl.pttPressed = ptt; // the state moves on even when the consumer throws (no event repeated every frame)
    guard(ctl, 'pad ptt', () => feed(ctl, { t: 'ptt', hand: ctrl.hand, down: ptt }));
  }
  // recentre fires once from a long source (input/buttons.js); back fires on the release of a short source. A held panel swallows both.
  // A lock press (X/A or Y/B while this hand holds a panel) stays a lock until every button is up: letting the panel go first must not
  // turn its release into Back (so it is marked recenterSent).
  if (heldPanel && (r.actions.lockFace || r.actions.lockUpright)) ctrl.lockSwallow = true;
  if (!modeOn && !teachNow)
    guard(ctl, 'pad fired', () => {
      for (const f of r.fired || []) {
        if (f.action === 'recentre') {
          if (heldPanel || ctrl.lockSwallow) {
            ctrl.recenterSent = true;
            continue;
          }
          if (ctrl.recenterSent) continue;
          ctrl.recenterSent = true;
          guard(ctl, 'pad recenter', () => feed(ctl, { t: 'recenter' }));
        } else if (f.action === 'back') {
          if (heldPanel || ctrl.lockSwallow) continue;
          guard(ctl, 'pad back', () => backAction(ctl, ctrl.hand));
        }
      }
    });
  if (!smp.down.size && !smp.dpad) ctrl.lockSwallow = false;
  // a short single stick click keeps its old state (stickclick to the room; the menu gesture reads ctrl.padDown.stick)
  if (stickDown) {
    if (!ctrl.recenterAt) {
      ctrl.recenterAt = now;
      ctrl.stickClick = true;
    }
  } else {
    // a stick click is only offered to the room in a mode whose table has a `stickclick` action
    if (
      ctrl.recenterAt &&
      !ctrl.recenterSent &&
      ctrl.stickClick &&
      modeOn &&
      tableHasAction(ctl, modeInfo.table, 'stickclick') &&
      !heldPanel &&
      !twoOnPanel &&
      now - ctrl.recenterAt < D.holdMs
    ) {
      // two grips on a panel: the click is its zoom reset
      guard(ctl, 'pad stickclick', () => {
        if (feed(ctl, { t: 'stickclick', hand: ctrl.hand }) === true)
          ctrl.stickTaken = ctl.pollFrame;
      });
    }
    ctrl.recenterAt = 0;
    ctrl.recenterSent = false;
    ctrl.stickClick = false;
  }
  // the thumbstick is the deflected pair of axes ([2]/[3] in xr-standard, [0]/[1] on some profiles: the
  // older code read [3] whenever there were four axes, so a stick reported on [0]/[1] never moved anything)
  if (
    sa.i >= 0 &&
    sa.i !== ctrl.stickAxesI &&
    (Math.abs(sa.y) > ctl.STICK_DEAD || Math.abs(sa.x) > ctl.STICK_DEAD)
  ) {
    ctrl.stickAxesI = sa.i;
    ctl.dlog.add('inputs', ctrl.hand + ' stick on axes ' + sa.i + '/' + (sa.i + 1));
  }
  const sy = Math.abs(sa.y) > ctl.STICK_DEAD ? sa.y : 0;
  const sx = Math.abs(sa.x) > ctl.STICK_DEAD ? sa.x : 0;
  ctrl.stickMoving = !!(sy || sx); // this frame's, for the menu gesture
  if (sy || sx)
    guard(ctl, 'pad stick', () =>
      feed(ctl, {
        t: 'stick',
        hand: ctrl.hand,
        y: sy,
        x: sx,
        dt,
        trig: pr(0),
        axes: sa.i,
        raw: Array.from(axes).slice(0, 6),
      }),
    );
}

export function pollXR(ctl, dt, now) {
  ctl.pollFrame++;
  guard(ctl, 'capture tick', bound(ctl, capTickNow));
  guard(ctl, 'world turn', bound(ctl, worldRotTick));
  // both thumbstick clicks together (within menu.stickMs, held menu.holdMs) toggle the menu. Only what the
  // hands are doing NOW blocks it (input/menugest.js blockOf: a grip or trigger down, a stick deflected while it moves something); a held
  // object or a stick owner without any button down is stale state and never locks the menu out. Both sticks held menu.rescueMs
  // more is the rescue: the menu in front (shown, never toggled off) and the Exit pill started over, whatever blocks.
  // guarded as one part: a throw here (a menu that fails to toggle) never skips the pad read below
  guard(ctl, 'menu gesture', () => {
    const byHand = (h) => ctl.xrControllers.find((c) => c.hand === h);
    const L = byHand('left'),
      R = byHand('right');
    const fresh = (c) => !!(c && c.padDown && ctl.pollFrame - c.padDown.at <= 1); // readPad runs after this block: last frame's read, never older
    for (const c of ctl.xrControllers)
      if (c.padDown && c.padDown.stick && !fresh(c) && !c.staleLogged) {
        c.staleLogged = true;
        ctl.dlog.add(
          'view',
          'menu gesture: stale stick click on ' + c.hand + ' ignored (latch re-armed)',
        );
      }
    const clicked = (c) => fresh(c) && !!c.padDown.stick;
    const twoHand = !!ctl.panelRs || !!ctl.pinchSt || !!ctl.worldRot;
    const block = menugest.blockOf(
      ctl.xrControllers.map((c) => {
        const holds = !!(
          ctl.nearGrabs[c.hand] ||
          ctl.panelGrabs[c.hand] ||
          (ctl.inputSt.drag && ctl.inputSt.drag[c.hand]) ||
          c.squeezing ||
          c.pinchGrab ||
          (twoHand &&
            [ctl.panelRs, ctl.pinchSt, ctl.worldRot].some(
              (x) => x && Array.isArray(x.hands) && x.hands.includes(c.hand),
            ))
        );
        return {
          hand: c.hand,
          pad: !!(c.padDown && c.inputSource && c.inputSource.gamepad),
          trig: !!(c.padDown && c.padDown.trig),
          grip: !!(c.padDown && c.padDown.grip),
          stickMoving: !!c.stickMoving,
          owner: stickOwner(ctl, c.hand),
          holds,
        };
      }),
    );
    if (clicked(L) && clicked(R)) for (const c of ctl.xrControllers) c.recenterSent = true; // both sticks: never the one-stick recenter
    const g = menugest.step(ctl.menuGest, {
      now,
      left: clicked(L),
      right: clicked(R),
      blocked: !!block,
    });
    const menuMode = activeModeInfo(ctl);
    // one stick's short, centred click toggles too (clickStep); fires on release, never beside the other stick
    for (const c of [L, R]) {
      if (!c) continue;
      const k = menugest.clickStep(c.menuClick, {
        now,
        down: clicked(c),
        defl: c.padDown ? c.padDown.defl : 0,
        blocked: !!block,
        other: clicked(c === L ? R : L),
      });
      c.menuClick = k.st;
      const menuOk = !menuMode.mode || tableMenuBound(ctl, menuMode.table, c.hand);
      if (k.fire && !menuOk) {
        ctl.dlog.add(
          'view',
          'menu stick click ignored (' + c.hand + '): no menu on this stick in ' + menuMode.name,
        );
      } else if (k.fire && c.stickTaken && ctl.pollFrame - c.stickTaken <= 3) {
        ctl.dlog.add(
          'view',
          'menu stick click ignored (' + c.hand + '): taken by the ' + ctl.isoMode + ' mode',
        );
      } else if (k.fire) {
        if (ctl.menu) ctl.menu.toggle();
        hap(ctl, 'menu', c.hand);
        ctl.dlog.add('view', 'menu (one stick click, ' + c.hand + ')');
      } else if (k.why && k.why !== 'other stick')
        ctl.dlog.add('view', 'menu stick click ignored (' + c.hand + '): ' + k.why);
    }
    if (block && g.st && !g.st.blockLogged && (clicked(L) || clicked(R))) {
      g.st.blockLogged = true;
      ctl.dlog.add('view', 'menu gesture blocked: ' + block);
    }
    ctl.menuGest = g.st;
    if (g.fire) {
      for (const c of ctl.xrControllers) {
        c.recenterSent = true;
        feed(ctl, { t: 'cancel', hand: c.hand });
      } // not a recenter either
      if (ctl.menu) ctl.menu.toggle();
      hap(ctl, 'menu', 'left');
      hap(ctl, 'menu', 'right');
      ctl.dlog.add('view', 'menu (both sticks)');
    }
    if (g.rescue) {
      for (const c of ctl.xrControllers) c.recenterSent = true;
      if (ctl.menu) ctl.menu.show();
      try {
        wristReset(ctl);
      } catch (err) {
        frameError(ctl, 'wrist reset', err);
      }
      ctl.dlog.add(
        'view',
        'menu rescue (both sticks held ' +
          menugest.MENUG.rescueMs +
          ' ms)' +
          (block ? ' past: ' + block : ''),
      );
    }
  });
  guard(ctl, 'mic', () => micTick(ctl, now));
  for (const ctrl of ctl.xrControllers) {
    let live = false;
    try {
      live = isLive(ctl, ctrl.obj);
    } catch {
      live = false;
    }
    if (!live) {
      guard(ctl, 'lost ' + ctrl.hand, () => {
        if (ctrl.micHeld) {
          const mh = ctrl.micHeld;
          ctrl.micHeld = null;
          micFeed(ctl, { t: 'lost', hand: mh.hand });
        } // tracking lost: stop
        if (
          ctl.inputSt.hover &&
          ctl.inputSt.hover[ctrl.hand] &&
          ctl.inputSt.hover[ctrl.hand].kind !== 'none'
        )
          feed(ctl, {
            t: 'hover',
            hand: ctrl.hand,
            hit: noneHit(),
            ray: controllerRay(ctl, ctrl),
            dt,
          });
      });
      // a slot without a target-ray pose this frame still has its buttons and stick (a held object, a stick click)
      guard(ctl, 'pad ' + ctrl.hand, () => readPad(ctl, ctrl, now, dt));
      continue;
    }
    let phys = null;
    guard(ctl, 'sample ' + ctrl.hand, () => {
      phys = controllerRay(ctl, ctrl);
      addSample(
        ctl,
        ctrl.hand,
        worldToLocal(phys.origin, homeObj(ctl)),
        now,
        rotY(phys.dir, -homeYaw(ctl)),
      );
    });
    // the pad is read whatever happens to the ray part (an error there used to end the frame's input pass before the
    // stick was read: the frame loop catches it, so only the polled inputs, the stick and the A/X button, went dead)
    const holds = !!(
      ctl.nearGrabs[ctrl.hand] ||
      (ctl.pinchSt && ctl.pinchSt.hands.includes(ctrl.hand)) ||
      (ctl.panelRs && ctl.panelRs.hands.includes(ctrl.hand))
    ); // the hand holds something: no ray (the pad still counts)
    if (!holds && phys)
      try {
        let { hit, ray } = pickRay(ctl, phys);
        // the item at the controller tip IS this hand's hit (distance 0, no beam); everything else is the ray as before
        let tt = xrtip.TIP.on ? ctl.tipTargets[ctrl.hand] : null;
        // a panel / button on the ray nearer than the tip's item still takes the input (the nearer hit wins)
        if (
          tt &&
          hit &&
          (hit.kind === 'panel' || hit.kind === 'button') &&
          Number.isFinite(hit.dist) &&
          fin3(phys.origin)
        ) {
          const fc0 = frameCands(ctl).find((x) => x.kind === tt.kind && x.id === tt.id);
          if (fc0) {
            const o = worldToLocal(phys.origin, homeObj(ctl));
            if (hit.dist < Math.max(0, dist3(o, fc0.pos) - (fc0.r || 0))) tt = null;
          }
        }
        if (tt) {
          const fc = frameCands(ctl).find((x) => x.kind === tt.kind && x.id === tt.id),
            c = fc ? fc.pos : objPosOf(ctl, tt.kind, tt.id),
            tp = ctl.tipPos[ctrl.hand];
          hit = {
            kind: tt.kind,
            id: tt.id,
            dist: 0,
            point: (tp || c).slice(),
            center: c.slice(),
            tip: true,
          };
        } else hit = agentToGroup(ctl, hit); // a headset ray targets the sphere, not an agent inside it, unless that group is open
        ctl.rayAgents[ctrl.hand] = hit && hit.kind === 'agent' ? hit.id : null;
        ctl.rayProjects[ctrl.hand] = hit && hit.kind === 'project' ? hit.id : null;
        // one decision for the grip and the highlight (the ray's agent is its sphere unless the hand is within its padding)
        const gt = logicGrabTarget({
          near: ctl.nearTargets[ctrl.hand],
          rayHit: hit,
          groupOf: bound(ctl, refGid),
          centerOf: (k, id) => {
            const c = objPosOf(ctl, k, id);
            return c ? c.slice() : null;
          },
        });
        ctl.grabTs[ctrl.hand] = gt.grip;
        hit = gt.hover;
        if ((ctl.aim === 'gravity' || ctl.aim === 'alyx') && ctl.isoMode === 'none') {
          // the plain ray while a room mode is on
          const g = gravHover(ctl, ctrl, hit, ray);
          hit = g.hit;
          try {
            ctl.scene.setBeamHidden(
              ctl.xrControllers.indexOf(ctrl),
              (g.hidden || !!ctl.nearTargets[ctrl.hand]) &&
                !(hit && (hit.kind === 'panel' || hit.kind === 'button')),
            );
          } catch {
            /* ignore */
          } // the beam stays on a panel
        }
        const shown =
          ctl.nearTargets[ctrl.hand] &&
          hit &&
          (hit.kind === 'group' || hit.kind === 'agent' || hit.kind === 'project') && // a panel hover is always shown
          !(
            hit.kind === ctl.nearTargets[ctrl.hand].kind && hit.id === ctl.nearTargets[ctrl.hand].id
          )
            ? null
            : hit;
        feed(ctl, {
          t: 'hover',
          hand: ctrl.hand,
          hit: markNear(ctl, hit),
          show: shown,
          ray,
          pose: xrgrab.pickPose({ ray: rayPoseOf(ctl, phys, now) }),
          dt,
        });
        flickTick(ctl, ctrl.hand, now);
      } catch (err) {
        frameError(ctl, 'ray ' + ctrl.hand, err);
      }
    guard(ctl, 'pad ' + ctrl.hand, () => readPad(ctl, ctrl, now, dt));
  }
}
