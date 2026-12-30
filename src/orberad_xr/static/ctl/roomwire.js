import { controllerRay } from './aim.js';
import { startPtt, stopPtt, toast, togglePtt } from './chats.js';
import { handIdleNow } from './drop.js';
import { onRoomAligned, resetRoomPlaces, restoreUiPlaces } from './panelgrab.js';
import { layoutOp, redrawNow } from './save.js';
import { isLive } from './sources.js';
import { forwardDir } from './start.js';
import { homeObj, localHead } from './view.js';
import { isPureHand } from '../input/rules.js';
import { facing, localToWorld, place as logicPlace, worldToLocal } from '../math/geom.js';
import { roomPromptSpec } from '../menu/fit.js';
import { roomHint, roomPromptStep } from '../rooms/prompt.js';
import { createPanel } from '../ui/panel.js';

// the menu's Room row is part of the menu's own page (menuSpec): ctx.menuRoom says its label and tone; here only its press
export function decorateRoomMenu(ctl) {
  if (!ctl.menu || !ctl.menu.panel) return;
  const basePress = ctl.menu.press;
  ctl.menu.press = (button) => {
    if (button === 'page-room') {
      openRoomPage(ctl).catch((err) =>
        ctl.dlog.add('error', 'room page: ' + ((err && err.message) || err)),
      );
      return;
    }
    return basePress(button);
  };
  try {
    ctl.menu.draw();
  } catch {
    /* ignore */
  }
}

// Rooms attach when this device has a room selected; the menu's Room button exists either way.
const roomsSupported = (ctl) =>
  (ctl.mode === 'ar' || ctl.mode === 'preview') && ctl.refType !== 'local';

export async function attachRoomsNow(ctl) {
  if (ctl.rooms || !ctl.listing || !ctl.listing.room || ctl.listing.travel || !roomsSupported(ctl))
    return !!ctl.rooms;
  try {
    const mod = await import('../rooms/ctl.js');
    try {
      ctl.roomMath = await import('../rooms/math.js');
    } catch {
      ctl.roomMath = null;
    }
    let refSpace = null;
    try {
      refSpace =
        ctl.scene &&
        ctl.scene.renderer &&
        ctl.scene.renderer.xr &&
        typeof ctl.scene.renderer.xr.getReferenceSpace === 'function'
          ? ctl.scene.renderer.xr.getReferenceSpace()
          : null;
    } catch {
      refSpace = null;
    }
    ctl.rooms = mod.attachRooms({
      scene: ctl.scene,
      xrSession: ctl.xrSession,
      refSpace,
      refType: ctl.refType,
      mode: ctl.mode,
      listing: ctl.listing,
      ro: ctl.ro,
      log: ctl.dlog,
      toast: (text) => toast(ctl, text),
      view: () => ctl.view,
      head: () => localHead(ctl),
      viewerPose: () => {
        try {
          const hd = ctl.scene.head();
          return hd && hd.quat ? { pos: hd.pos.slice(), rot: hd.quat.slice() } : null;
        } catch {
          return null;
        }
      },
      controllers: () => roomControllers(ctl),
      nearPanel: (hand) => !!(ctl.nearTargets[hand] && ctl.nearTargets[hand].kind === 'panel'),
      handIdle: (hand) => handIdleNow(ctl, hand),
      layoutOp: (op) => layoutOp(ctl, op),
      layout: () => ctl.layout,
      redraw: () => redrawNow(ctl),
      now: () => Date.now(),
      registerPanel: ctl.ctx.registerPanel,
      unregisterPanel: ctl.ctx.unregisterPanel,
      // a point's name by voice: the recording fills the room's name field only (never applied by itself)
      nameVoice: (on) => {
        if (on) startPtt(ctl, ctl.ROOM_NAME_REF);
        else stopPtt(ctl);
      },
      prompt: (q, v) => {
        try {
          return ctl.hasDom && typeof window.prompt === 'function' ? window.prompt(q, v) : null;
        } catch {
          return null;
        }
      },
      // what other plugins put on the headset session for their kinds (xr.session_fields on the server), by plugin id
      flags: ctl.session && ctl.session.x && typeof ctl.session.x === 'object' ? ctl.session.x : {},
      voice: {
        on: ctl.voiceOn,
        toggle: (ref) => togglePtt(ctl, ref),
        held: (ref) => !!(ctl.ptt.held && ctl.ptt.target === ref),
        reduced: () => !!ctl.reduced,
        claim: (ref, fn) => {
          ctl.kindVoice = { ref, fn };
        },
      },
      onAligned: () => onRoomAligned(ctl),
      resetPlaces: (which) => resetRoomPlaces(ctl, which),
      // room-tool haptics through the driver, the panel nearer-hit distance on this hand's ray, its log
      haptic: (hand, v, ms) => ctl.hx.raw(hand, v, ms, 'room'),
      panelRayDist: (hand) => {
        const h = ctl.inputSt && ctl.inputSt.hover ? ctl.inputSt.hover[hand] : null;
        return h && (h.kind === 'panel' || h.kind === 'button') && Number.isFinite(h.dist)
          ? h.dist
          : null;
      },
    });
    // a kind whose layer must run from the start (it follows a server state) says `attach(flags)`; it gets {kind: 'attach'} now
    if (ctl.rooms && typeof ctl.rooms.attachKinds === 'function') {
      try {
        ctl.rooms.attachKinds(
          ctl.session && ctl.session.x && typeof ctl.session.x === 'object' ? ctl.session.x : {},
        );
      } catch {
        /* ignore */
      }
    }
  } catch (err) {
    ctl.dlog.add('room', 'attach failed: ' + ((err && err.message) || err));
  }
  try {
    if (ctl.rooms && typeof ctl.rooms.T === 'function' && ctl.rooms.T()) restoreUiPlaces(ctl);
  } catch {
    /* ignore */
  } // restored at once (a restored frame)
  if (ctl.menu) {
    try {
      ctl.menu.draw();
    } catch {
      /* ignore */
    }
  }
  return !!ctl.rooms;
}

function roomPromptHint(ctl) {
  try {
    return roomHint(ctl.rooms.room(), ctl.rooms.status() && ctl.rooms.status().code, Date.now());
  } catch {
    return null;
  }
}

function roomPromptState(ctl) {
  let wizard = false,
    mode = 'none';
  try {
    wizard = !!ctl.rooms.wizard().active;
    mode = ctl.rooms.mode();
  } catch {
    /* ignore */
  }
  return {
    open: !!(ctl.roomPromptPanel && !ctl.roomPromptPanel.closed),
    done: ctl.roomPromptDone,
    room: ctl.rooms && ctl.rooms.room(),
    preview: ctl.ro,
    wizard,
    mode,
  };
}

// the pill's slot (scene.setWristSlot) -> just above it; no live slot: in front of the left hand's side of the view.
// the panel lives in the world group (the local frame: home yaw, room alignment, floor offset), the slot pose is in scene
// space: it is turned into the local frame first (a room aligned with a 180 degree yaw drew it mirrored, in front of the user)
function roomPromptPlace(ctl) {
  const h = localHead(ctl);
  let p = null;
  try {
    const slot = ctl.lastWristSlot;
    if (
      slot != null &&
      typeof ctl.scene.slotPos === 'function' &&
      (!ctl.xrControllers[slot] || isLive(ctl, ctl.xrControllers[slot].obj))
    ) {
      const q = ctl.scene.slotPos(slot);
      if (q) p = worldToLocal([q[0], q[1] + 0.06 + 0.14, q[2]], homeObj(ctl));
    }
  } catch {
    p = null;
  }
  if (!p) {
    const yaw = (Number(h.yaw) || 0) + (30 * Math.PI) / 180;
    p = [h.pos[0] - Math.sin(yaw) * 0.8, h.pos[1] - 0.3, h.pos[2] - Math.cos(yaw) * 0.8];
  }
  return logicPlace(p, facing(p, h.pos));
}

export function roomPromptDraw(ctl) {
  const hint = roomPromptHint(ctl);
  if (!hint || !ctl.roomPromptPanel) return;
  ctl.roomPromptPanel.panel.draw(
    roomPromptSpec({ state: hint.state, prompt: hint.text }, ctl.roomPromptPanel.panel.measureFn),
  );
  ctl.roomPromptPanel.text = hint.text;
}

export function roomPromptTick(ctl) {
  if (!ctl.rooms) return;
  const act = roomPromptStep(roomPromptState(ctl));
  if (act === 'close') {
    ctl.dlog.add('room', 'launch prompt: closed (alignment started)');
    ctl.roomPromptPanel.close();
    return;
  }
  if (act === 'show') {
    roomPrompt(ctl);
    return;
  }
  if (ctl.roomPromptPanel && !ctl.roomPromptPanel.closed) {
    try {
      ctl.roomPromptPanel.setPlace(roomPromptPlace(ctl));
    } catch {
      /* ignore */
    }
  }
}

function roomPrompt(ctl) {
  if (ctl.ro || ctl.roomPromptLater || ctl.roomPromptDone || !ctl.rooms || ctl.roomPromptPanel)
    return;
  const hint = roomPromptHint(ctl);
  if (!hint) return;
  const THREE = ctl.scene.THREE;
  const panel = createPanel({ id: 'xr-room-prompt', w: 0.3, h: 0.14, kind: 'room-prompt', THREE });
  const place = roomPromptPlace(ctl);
  panel.setPlace(place);
  const obj = { id: 'xr-room-prompt', panel, place, kind: 'room-prompt', closed: false };
  obj.close = () => {
    if (obj.closed) return;
    obj.closed = true;
    ctl.extraPanels.delete(obj.id);
    try {
      ctl.scene.removePanel(obj.id);
    } catch {
      /* gone */
    }
    try {
      panel.dispose();
    } catch {
      /* gone */
    }
    ctl.roomPromptPanel = null;
  };
  obj.setPlace = (pl) => {
    obj.place = pl;
    panel.setPlace(pl);
  };
  obj.press = (b) => {
    if (b === 'later') {
      ctl.roomPromptLater = true;
      ctl.dlog.add('room', 'launch prompt: later');
      obj.close();
      return;
    }
    if (b === 'calibrate') {
      ctl.dlog.add('room', 'launch prompt: align now');
      obj.close();
      try {
        ctl.rooms.openPage('room');
        ctl.rooms.press('room', 'room-align');
      } catch (err) {
        ctl.dlog.add('error', 'room: ' + ((err && err.message) || err));
      }
    }
  };
  if (typeof ctl.scene.addPanel === 'function') ctl.scene.addPanel(panel);
  ctl.ctx.registerPanel(obj, 'room-prompt');
  ctl.roomPromptPanel = obj;
  ctl.roomPromptDone = true;
  roomPromptDraw(ctl);
  ctl.dlog.add('room', 'launch prompt: ' + hint.text.replace('\n', ' | '));
}

// make (or reuse by name) a room, select it for this device, attach it: no reload, the session goes on
async function makeRoom(ctl, name, reuse) {
  if (ctl.rooms) return true;
  if (ctl.roomBusy || ctl.ro || !roomsSupported(ctl)) return false;
  ctl.roomBusy = true;
  if (ctl.noRoom) ctl.noRoom.setBusy(true);
  try {
    const { roomApi } = await import('../rooms/net.js');
    const have = ctl.listing && Array.isArray(ctl.listing.rooms) ? ctl.listing.rooms : [];
    const same = have.find((r) => r && r.name === name);
    if (same && reuse) await roomApi.select(same.id);
    else {
      let nm = name,
        n = 2;
      while (have.some((r) => r && r.name === nm)) nm = name + ' ' + n++;
      await roomApi.create(nm);
    }
    ctl.listing = (await ctl.api.xrGet()) || ctl.listing;
    ctl.dlog.add(
      'room',
      'room from the menu: ' + ((ctl.listing && ctl.listing.room && ctl.listing.room.name) || '?'),
    );
    return await attachRoomsNow(ctl);
  } catch (err) {
    toast(ctl, (err && err.message) || 'Could not make the room');
    return false;
  } finally {
    ctl.roomBusy = false;
    if (ctl.noRoom) ctl.noRoom.setBusy(false);
  }
}

// a debug shape straight away: 0.6 m in front of the head at chest height, marked as a reference for the persistence test
function quickObject(ctl, kind) {
  if (!ctl.rooms) return null;
  const lh = localHead(ctl),
    f = forwardDir(lh.yaw);
  const local = [lh.pos[0] + f[0] * 0.6, Math.max(0.3, lh.pos[1] - 0.45), lh.pos[2] + f[2] * 0.6];
  let obj = null;
  try {
    obj = ctl.rooms.place(kind, localToWorld(local, homeObj(ctl)), { snap: false });
  } catch {
    obj = null;
  }
  if (obj && obj.id) {
    try {
      ctl.rooms.pressMenu('obj-ref-' + obj.id);
    } catch {
      /* ignore */
    }
  }
  ctl.dlog.add('room', 'quick ' + kind + (obj ? ' #' + obj.n : ' failed'));
  return obj;
}

async function noRoomAct(ctl, button) {
  if (button === 'noroom-new' || button === 'noroom-test') {
    const ok = await makeRoom(
      ctl,
      button === 'noroom-new' ? 'Room' : ctl.TEST_ROOM,
      button === 'noroom-test',
    );
    if (ok) {
      if (ctl.noRoom) ctl.noRoom.close();
      try {
        ctl.rooms.openPage(button === 'noroom-new' ? 'room' : 'objects');
      } catch {
        /* ignore */
      }
    }
    return;
  }
  if (button.startsWith('noroom-obj-')) {
    const kind = button.slice(11);
    const ok = await makeRoom(ctl, ctl.TEST_ROOM, true);
    if (!ok) return;
    if (ctl.noRoom) ctl.noRoom.close();
    quickObject(ctl, kind);
    try {
      ctl.rooms.openPage('objects');
    } catch {
      /* ignore */
    }
  }
  // an ext room object kind makes the Test room like a debug shape and opens the kind's page.
  if (button.startsWith('noroom-kind-')) {
    const kind = button.slice('noroom-kind-'.length);
    const ok = await makeRoom(ctl, ctl.TEST_ROOM, true);
    if (!ok) return;
    if (ctl.noRoom) ctl.noRoom.close();
    try {
      if (ctl.rooms) ctl.rooms.openPage('kind-' + kind);
    } catch {
      /* ignore */
    }
  }
}

async function openRoomPage(ctl) {
  if (ctl.rooms) {
    try {
      ctl.rooms.openPage('room');
    } catch {
      /* ignore */
    }
    return;
  }
  if (!ctl.noRoom) {
    const { createNoRoomMenu } = await import('../rooms/menu.js');
    ctl.noRoom = createNoRoomMenu(
      {
        scene: ctl.scene,
        head: () => localHead(ctl),
        mode: ctl.mode,
        ro: ctl.ro,
        supported: roomsSupported(ctl),
        travel: !!(ctl.listing && ctl.listing.travel),
        registerPanel: ctl.ctx.registerPanel,
        unregisterPanel: ctl.ctx.unregisterPanel,
      },
      (b) => {
        noRoomAct(ctl, b).catch((err) =>
          ctl.dlog.add('error', 'room: ' + ((err && err.message) || err)),
        );
      },
    );
    ctl.cleanups.push(() => {
      try {
        ctl.noRoom.dispose();
      } catch {
        /* gone */
      }
    });
  }
  ctl.noRoom.open();
}

export function roomHooks(ctl) {
  return {
    status: () => ctl.rooms.status(),
    T: () => ctl.rooms.T(),
    // M hooks
    hasPlaces: () => ctl.rooms.hasPlaces(),
    pin: () => ctl.rooms.pin(),
    savePlace: (kind, place, w) => ctl.rooms.savePlace(kind, place, w),
    uiPlace: (kind) => ctl.rooms.uiPlace(kind),
    openPage: (name) => ctl.rooms.openPage(name),
    place: (kind, pos, opts) => ctl.rooms.place(kind, pos, opts),
    objects: () => ctl.rooms.objects(),
    press: (page, button) => ctl.rooms.press(page, button),
    wizard: () => ctl.rooms.wizard(),
    pointsInfo: () => ctl.rooms.pointsInfo(),
    presetsInfo: () => ctl.rooms.presetsInfo(),
    driftInfo: () => ctl.rooms.driftInfo(),
    debugShown: () => ctl.rooms.debugShown(),
    layerObjects: () => ctl.rooms.layerObjects(),
    probeRooms: () => ctl.rooms.probeRooms(),
    onInput: (ev) => ctl.rooms.onInput(ev),
    placing: () => ctl.rooms.placing(),
    // the room modes ('none' or an id of xr.modes); back(hand) is the B/Y short press
    mode: () => ctl.rooms.mode(),
    isoMode: () => ctl.rooms.isoMode(),
    setMode: (m) => ctl.rooms.setMode(m),
    back: (hand) => ctl.rooms.back(hand || 'right'),
    page: () => (ctl.rooms.menu && !ctl.rooms.menu.hidden ? ctl.rooms.menu.page : null),
    pageStack: () =>
      ctl.rooms.menu && !ctl.rooms.menu.hidden && ctl.rooms.menu.stack
        ? ctl.rooms.menu.stack()
        : [],
    menuPanel: () => (ctl.rooms.menu ? ctl.rooms.menu.panel : null),
    pageRows: () =>
      ctl.rooms.menu && ctl.rooms.menu.panel && ctl.rooms.menu.panel._spec
        ? (ctl.rooms.menu.panel._spec.rows || []).map((r) => r.text)
        : [],
    pageButtons: () =>
      ctl.rooms.menu && ctl.rooms.menu.panel && ctl.rooms.menu.panel._spec
        ? (ctl.rooms.menu.panel._spec.buttons || []).map((b) => ({
            id: b.id,
            label: b.label,
            w: b.w,
            h: b.h,
            style: b.style,
          }))
        : [],
    // hand-mode counters and the kinds hook.
    hand: () => ctl.rooms.hand(),
    kinds: () => ctl.rooms.kinds(),
    kind: (k) => {
      const all = ctl.rooms.kinds();
      return (all && all[k]) || null;
    },
    startHand: () => ctl.rooms.pressMenu('room-hand'),
  };
}

function roomControllers(ctl) {
  return ctl.xrControllers.map((c, i) => {
    let gp = null,
      rp = null;
    const pure = isPureHand(c.inputSource); // a fingertip only for a hand without a gamepad
    try {
      if (typeof ctl.scene.gripPose === 'function')
        gp = ctl.scene.gripPose(i, c.inputSource || null);
    } catch {
      gp = null;
    }
    try {
      if (typeof ctl.scene.rayOf === 'function') rp = ctl.scene.rayOf(i);
      else rp = controllerRay(ctl, c);
    } catch {
      rp = null;
    }
    const out = { hand: c.hand, gripPose: gp, rayPose: rp, pure };
    if (pure && gp && gp.from === 'hand') out.fingertip = { pos: gp.pos, rot: gp.rot };
    return out;
  });
}
