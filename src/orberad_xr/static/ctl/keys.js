import { previewHoverAt } from './aim.js';
import { focusedChat, toast } from './chats.js';
import { feed } from './fx.js';
import { localRayOf } from './gravity.js';
import { ctrlOf, hap } from './hold.js';
import { setSide } from './save.js';
import { homeObj, localHead } from './view.js';
import * as xrspace from '../fleet/space.js';
import { bound } from '../kernel/bound.js';
import { localToWorld } from '../math/geom.js';

function holdsSomething(ctl, hand) {
  return !!(
    ctl.nearGrabs[hand] ||
    ctl.alyxHolds[hand] ||
    ctl.gravHolds[hand] ||
    ctl.bodyDrags[hand] ||
    (ctl.inputSt.drag && ctl.inputSt.drag[hand]) ||
    (ctl.pinchSt && ctl.pinchSt.hands.includes(hand)) ||
    (ctl.panelRs && ctl.panelRs.hands.includes(hand))
  );
}

export function maybeWorldRot(ctl, hand) {
  if (ctl.ro || ctl.worldRot || !ctl.scene.bodies || ctl.isoMode !== 'none') return false;
  const me = ctrlOf(ctl, hand),
    other = ctl.xrControllers.find((c) => c.hand !== hand && c.squeezing);
  if (!me || !other) return false;
  const ra = localRayOf(ctl, other.hand),
    rb = localRayOf(ctl, hand);
  if (!ra || !rb || !xrspace.pointingUp(ra.dir) || !xrspace.pointingUp(rb.dir)) return false;
  if (holdsSomething(ctl, hand) || holdsSomething(ctl, other.hand)) return false;
  const st = xrspace.worldRotBegin(ra.origin, rb.origin);
  if (!st) return false;
  const bodies = ctl.scene.bodies
    .list()
    .filter((b) => !b.fade)
    .map((b) => ({ kind: b.kind, id: b.id, pos0: b.pos.slice() }));
  ctl.worldRot = {
    hands: [other.hand, hand],
    st,
    centre: localHead(ctl).pos.slice(),
    bodies,
    side0: { ...ctl.side },
  };
  for (const b of bodies) ctl.scene.bodies.hold(b.kind, b.id, b.pos0);
  hap(ctl, 'grab2', hand);
  hap(ctl, 'grab2', other.hand);
  ctl.dlog.add('space', 'world turn start (' + bodies.length + ' bodies)');
  return true;
}

export function worldRotTick(ctl) {
  if (!ctl.worldRot) return;
  const a = localRayOf(ctl, ctl.worldRot.hands[0]),
    b = localRayOf(ctl, ctl.worldRot.hands[1]);
  if (!a || !b) return;
  const yaw = xrspace.worldRotNow(ctl.worldRot.st, a.origin, b.origin);
  ctl.worldRot.yaw = yaw;
  for (const x of ctl.worldRot.bodies)
    ctl.scene.bodies.hold(x.kind, x.id, xrspace.yawAbout(x.pos0, ctl.worldRot.centre, yaw));
}

export function endWorldRot(ctl) {
  const w = ctl.worldRot;
  ctl.worldRot = null;
  if (!w) return false;
  const yaw = w.yaw || 0;
  for (const x of w.bodies) {
    ctl.scene.bodies.hold(x.kind, x.id, null);
    // let go still where it was turned to: it settles at once and the settle path saves it (a group's place, a pulled entry)
    ctl.scene.bodies.release(x.kind, x.id, [0, 0, 0], { ray: true });
  }
  if (Math.abs(yaw) > 1e-3)
    setSide(ctl, { yaw: w.side0.yaw + yaw, pitch: w.side0.pitch }, 'world turn');
  ctl.dlog.add(
    'space',
    'world turn ' +
      ((yaw * 180) / Math.PI).toFixed(1) +
      ' deg about ' +
      w.centre.map((v) => v.toFixed(2)).join(','),
  );
  return true;
}

export function frameError(ctl, part, err) {
  const now = Date.now(),
    e = ctl.frameErrs[part] || (ctl.frameErrs[part] = { at: 0, n: 0 });
  e.n++;
  if (now - e.at < 1000) return;
  ctl.dlog.add(
    'error',
    'frame ' + part + ': ' + ((err && err.message) || err) + (e.n > 1 ? ' (x' + e.n + ')' : ''),
  );
  e.at = now;
  e.n = 0;
}

export function guard(ctl, part, fn) {
  try {
    if (ctl.faults.size && ctl.faults.has(part)) throw new Error('injected fault');
    return fn();
  } catch (err) {
    frameError(ctl, part, err);
    return undefined;
  }
}

// Back (short B/Y or D-pad): (1) a room mode / placement takes it; (2) the panel under this hand's ray, else the
// last pressed panel within 10 s, if its object has back() (Room page stack, Debug pages, a kind's palette); (3) log and toast.
export function backAction(ctl, hand) {
  try {
    if (ctl.rooms && typeof ctl.rooms.back === 'function' && ctl.rooms.back(hand) === true)
      return true;
  } catch (err) {
    frameError(ctl, 'pad back room', err);
  }
  const h = ctl.inputSt && ctl.inputSt.hover ? ctl.inputSt.hover[hand] : null;
  let id = null;
  if (h && (h.kind === 'panel' || h.kind === 'button'))
    id =
      h.kind === 'panel'
        ? h.id
        : h.panel ||
          (typeof h.id === 'string' && h.id.includes(':')
            ? h.id.slice(0, h.id.lastIndexOf(':'))
            : h.id || null);
  if (!id && ctl.lastPressedPanel && Date.now() - ctl.lastPressedPanel.at <= 10000)
    id = ctl.lastPressedPanel.id;
  if (id) {
    const open = ctl.openChats.get(id);
    const ex = ctl.extraPanels.get(id);
    const obj = (ex && ex.obj) || open || null;
    // Back never opens or closes a menu. A menu-like panel (the headset menu, the Room panel: page
    // stacks) only pops a sub page; at its root Back does nothing (it used to close it, which looked like Back toggling the menu)
    let atRoot = false;
    if (obj) {
      try {
        if (typeof obj.stack === 'function') {
          const st = obj.stack();
          atRoot = Array.isArray(st) && st.length <= 1;
        }
      } catch {
        atRoot = false;
      }
      if (id === 'xr-menu' || (ctl.menu && obj === ctl.menu)) atRoot = true;
    }
    if (obj && typeof obj.back === 'function' && !atRoot) {
      try {
        if (obj.back() !== false) return true;
      } catch (err) {
        frameError(ctl, 'pad back panel', err);
      }
    }
    if (atRoot) {
      ctl.dlog.add('buttons', 'back: ' + id + ' at its root (Back never closes a menu)');
      toast(ctl, 'Nothing to go back to · close the menu with a stick click');
      return false;
    }
  }
  ctl.dlog.add('buttons', 'back: nothing to go back from');
  toast(
    ctl,
    'Nothing to go back to · point at a page with a Back button, or use a stick click for the menu',
  );
  return false;
}

// ---- preview DOM and keyboard --------------------------------------------------------------------------------
function rotateCamera(ctl, dYaw, dPitch) {
  const cam = ctl.scene.camera;
  if (!cam) return;
  try {
    cam.rotation.order = 'YXZ';
    cam.rotation.y += dYaw;
    cam.rotation.x = Math.max(-Math.PI / 3, Math.min(Math.PI / 3, cam.rotation.x + dPitch));
    if (cam.updateMatrixWorld) cam.updateMatrixWorld(true);
  } catch {
    /* ignore */
  }
}

// Preview only: aim the camera at a local point (and stand `dist` metres from it); null restores the default standpoint.
export function previewLook(ctl, pos, dist, from) {
  if (ctl.mode !== 'preview') return false;
  const cam = ctl.scene.camera,
    T = ctl.scene.THREE;
  if (!cam || !T) return false;
  if (Array.isArray(from)) {
    const f = localToWorld(from, homeObj(ctl));
    cam.position.set(f[0], f[1], f[2]);
  }
  if (!Array.isArray(pos)) {
    cam.position.set(0, 1.6, 1.8);
    cam.rotation.set(0, 0, 0);
    cam.updateMatrixWorld(true);
    return true;
  }
  const wp = localToWorld(pos, homeObj(ctl));
  const target = new T.Vector3(wp[0], wp[1], wp[2]);
  if (Number.isFinite(dist) && !Array.isArray(from)) {
    const from = new T.Vector3(0, 1.6, 1.8); // the preview's standpoint: panels face it
    const dir = target.clone().sub(from);
    dir.y = 0;
    dir.normalize();
    cam.position.set(
      target.x - dir.x * dist,
      Math.max(1.2, target.y + 0.35),
      target.z - dir.z * dist,
    );
  }
  cam.rotation.order = 'YXZ'; // before lookAt: the Euler angles are derived in this order (the arrow keys turn yaw, then pitch)
  cam.lookAt(target);
  cam.updateMatrixWorld(true);
  return true;
}

export function bindPreview(ctl) {
  const canvas =
    (ctl.scene.renderer && ctl.scene.renderer.domElement) ||
    (ctl.hasDom ? document.getElementById('xr-canvas') : null);
  if (!canvas || typeof canvas.addEventListener !== 'function') return;
  canvas.addEventListener('mousemove', (e) => {
    if (ctl.middleDrag) {
      rotateCamera(
        ctl,
        -(e.clientX - ctl.middleDrag.x) * 0.005,
        -(e.clientY - ctl.middleDrag.y) * 0.005,
      );
      ctl.middleDrag.x = e.clientX;
      ctl.middleDrag.y = e.clientY;
    }
    previewHoverAt(ctl, e.clientX, e.clientY);
  });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 2) {
      e.preventDefault();
      previewHoverAt(ctl, e.clientX, e.clientY);
      feed(ctl, { t: 'squeezestart', hand: 'mouse' });
    } else if (e.button === 1) {
      e.preventDefault();
      ctl.middleDrag = { x: e.clientX, y: e.clientY };
    }
  });
  canvas.addEventListener('mouseup', (e) => {
    if (e.button === 2) feed(ctl, { t: 'squeezeend', hand: 'mouse' });
    else if (e.button === 1) ctl.middleDrag = null;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('click', (e) => {
    if (e.button !== 0) return;
    previewHoverAt(ctl, e.clientX, e.clientY);
    feed(ctl, { t: 'select', hand: 'mouse', now: Date.now() });
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      previewHoverAt(ctl, e.clientX, e.clientY);
      feed(ctl, { t: 'stick', hand: 'mouse', y: Math.sign(e.deltaY), dt: 0.1, trig: !!e.shiftKey });
    },
    { passive: false },
  );
}

function onKeyDown(ctl, e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key;
  if (key === ' ' || e.code === 'Space') {
    e.preventDefault();
    if (!ctl.spaceDown) {
      ctl.spaceDown = true;
      feed(ctl, { t: 'ptt', hand: 'mouse', down: true });
    }
    return;
  }
  if (key === 'R') {
    e.preventDefault();
    if (!e.repeat) feed(ctl, { t: 'recenter' });
    return;
  }
  if (key === 'Escape') {
    e.preventDefault();
    const hadDrag = !!(ctl.inputSt.drag && Object.keys(ctl.inputSt.drag).length);
    const hadPtt = !!ctl.ptt.held;
    // Esc leaves a room mode before anything else
    if (ctl.rooms && typeof ctl.rooms.mode === 'function' && ctl.rooms.mode() !== 'none') {
      try {
        ctl.rooms.setMode('none');
      } catch {
        /* ignore */
      }
    }
    feed(ctl, { t: 'cancel', hand: 'mouse' });
    if (!hadDrag && !hadPtt) {
      const fc = focusedChat(ctl);
      if (fc && !fc._confirm) fc.press('close');
    }
    return;
  }
  if (key === 'Backspace') {
    const fc = focusedChat(ctl);
    if (fc && !fc.closed && !ctl.ro && !fc.gone) {
      e.preventDefault();
      const arr = Array.from(String(fc.draft || ''));
      arr.pop();
      fc.setDraft(arr.join(''));
    }
    return;
  }
  if (key === 'Enter') {
    const fc = focusedChat(ctl);
    if (fc && !fc.closed) {
      e.preventDefault();
      const p = fc.press('send');
      if (p && p.catch) p.catch(() => {});
    }
    return;
  }
  if (key.startsWith('Arrow')) {
    if (key === 'ArrowLeft') rotateCamera(ctl, 0.08, 0);
    else if (key === 'ArrowRight') rotateCamera(ctl, -0.08, 0);
    else if (key === 'ArrowUp') rotateCamera(ctl, 0, 0.06);
    else if (key === 'ArrowDown') rotateCamera(ctl, 0, -0.06);
    e.preventDefault();
    return;
  }
  if (key.length === 1) {
    const fc = focusedChat(ctl);
    if (fc && !fc.closed && !ctl.ro && !fc.gone) {
      e.preventDefault();
      fc.setDraft(String(fc.draft || '') + key);
    }
  }
}

function onKeyUp(ctl, e) {
  if (e.key === ' ' || e.code === 'Space') {
    e.preventDefault();
    if (ctl.spaceDown) {
      ctl.spaceDown = false;
      feed(ctl, { t: 'ptt', hand: 'mouse', down: false });
    }
  }
}

export function bindKeys(ctl) {
  if (typeof window === 'undefined' || !window.addEventListener) return;
  window.addEventListener('keydown', bound(ctl, onKeyDown));
  window.addEventListener('keyup', bound(ctl, onKeyUp));
  ctl.cleanups.push(() => {
    window.removeEventListener('keydown', bound(ctl, onKeyDown));
    window.removeEventListener('keyup', bound(ctl, onKeyUp));
  });
}
