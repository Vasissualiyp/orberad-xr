import { bound } from '../kernel/bound.js';
import { createKindsHost, kindEntries, kindEntry } from '../kinds/kinds.js';
import { clone, isoNow } from './ctl.js';
import { deleteForgetHandles } from './ctlanchors.js';
import {
  gripClaim,
  gripMiss,
  onInput,
  onStick,
  pickAny,
  safePick,
  stickClaim,
} from './ctlinput.js';
import { pressMenu } from './ctlmenu.js';
import {
  beginPlace,
  cancelPlace,
  frame,
  isoModeNow,
  leaveModeNow,
  modeBack,
  moveObject,
  pulse,
  refControllers,
  removeObject,
  setMode,
  toolStarts,
  updateObject,
} from './ctlmodes.js';
import { addObjectAt, addObjectsAt, batchOps, place, roomBytes } from './ctlobjects.js';
import {
  effectivePinNow,
  hasPlaces,
  onServer,
  resetPlaces,
  savePlace,
  uiPlace,
} from './ctlpins.js';
import { drawMenu, nameText, pointsInfo, pointsList, presetsInfo } from './ctlpoints.js';
import { probeRooms } from './ctlprobe.js';
import {
  alignLine,
  applyOp,
  calibRoom,
  deviceId,
  flushSave,
  getView,
  log,
  notifyAligned,
  nowMs,
  setBase,
  statusNow,
  toast,
} from './ctlsave.js';
import {
  controllersList,
  debugHiddenNow,
  markerList,
  rayForHand,
  refreshRoomViews,
  toggleDebug,
  updateLayer,
} from './ctlviews.js';
import { currentLabel, nextPointInfo, startWizard } from './ctlwiz.js';
import * as roomHand from './hand.js';
import { attachHand } from './handctl.js';
import { pinPlace as roomMathPinPlace, resolveLayout as roomMathResolveLayout } from './layout.js';
import { createRoomMenu } from './menu.js';
import { IDENTITY, apply, invert } from './room.js';
import { boundsOfKind } from './shapes.js';

const corner = (p) => Array.isArray(p) && p.length >= 3 && p.slice(0, 3).every(Number.isFinite);

// what a kind's `bounds` answers, when it is a box; else the radius sphere is used
function boxOr(b) {
  if (b && typeof b.then === 'function') b.then(undefined, () => {});
  return b && corner(b.min) && corner(b.max) ? b : null;
}

export function roomHost(rc) {
  rc.roomApi = {
    THREE: rc.THREE,
    parent: rc.parent,
    scene: rc.scene,
    xrSession: rc.xrSession,
    mode: rc.mode,
    ro: rc.ro,
    log: (t) => log(rc, 'room', t),
    toast: bound(rc, toast),
    now: bound(rc, nowMs),
    head: rc.h.head,
    view: bound(rc, getView),
    rayForHand: bound(rc, rayForHand),
    handIdle: (hand) => (typeof rc.h.handIdle === 'function' ? !!rc.h.handIdle(hand) : true),
    room: () => ({ id: rc.rid, name: rc.room.name }),
    objects: () => clone(rc.room.objects || []),
    status: bound(rc, statusNow),
    aligned: () => !!rc.roomT && !(rc.handCtl && rc.handCtl.active()),
    T: () => rc.roomT,
    toRef: (p) => apply(rc.roomT || IDENTITY, p),
    toRoom: (p) => apply(invert(rc.roomT || IDENTITY), p),
    uiPlace: bound(rc, uiPlace),
    beginPlace: bound(rc, beginPlace),
    cancelPlace: bound(rc, cancelPlace),
    placing: () => rc.placingKind,
    roomMode: () => isoModeNow(rc),
    setMode: (m, opts) => setMode(rc, m, opts && typeof opts === 'object' ? opts : {}),
    exitMode: (why) => leaveModeNow(rc, why || 'exit'),
    modeBack: bound(rc, modeBack),
    addObject: (kind, roomPos, opts) => addObjectAt(rc, kind, roomPos, opts || {}),
    addObjects: (items, more) => addObjectsAt(rc, items, more === undefined ? [] : more),
    batch: (ops) => batchOps(rc, ops),
    roomBytes: bound(rc, roomBytes),
    updateObject: bound(rc, updateObject),
    removeObject: bound(rc, removeObject),
    moveObject: bound(rc, moveObject),
    controllers: bound(rc, refControllers),
    scenePick: (ray) => safePick(rc, ray),
    nearPanel: (hand) => (typeof rc.h.nearPanel === 'function' ? !!rc.h.nearPanel(hand) : false),
    startHand: () => {
      toolStarts(rc);
      return rc.handCtl ? rc.handCtl.start() : false;
    },
    pulse: bound(rc, pulse),
    // the distance of a panel nearer on this hand's ray (the host's hook, own scene pick fallback so the rooms run alone)
    panelRayDist: (hand) => {
      // the scene pick of this hand's ray first (always current), then the host's last input hover (its hook)
      try {
        const ray = rayForHand(rc, hand);
        const hit = ray ? safePick(rc, ray) : null;
        if (hit && (hit.kind === 'panel' || hit.kind === 'button') && Number.isFinite(hit.dist))
          return hit.dist;
      } catch {
        /* fall through to the host hook */
      }
      if (typeof rc.h.panelRayDist === 'function') {
        try {
          const v = rc.h.panelRayDist(hand);
          return Number.isFinite(v) ? v : null;
        } catch {
          return null;
        }
      }
      return null;
    },
    alignLine: () => alignLine(rc),
    registerPanel: rc.h.registerPanel,
    unregisterPanel: rc.h.unregisterPanel,
    openRoomMenu: (page) => {
      if (rc.menu) rc.menu.open(page);
    },
    hostPage: (hp) =>
      rc.menu && typeof rc.menu.openHosted === 'function' ? rc.menu.openHosted(hp) : false,
    hostBack: () => (rc.menu && typeof rc.menu.back === 'function' ? rc.menu.back() : false),
    hostClose: () => {
      if (rc.menu) rc.menu.close();
    },
    hostShown: (id) =>
      !!(rc.menu && !rc.menu.hidden && rc.menu.hostedId && rc.menu.hostedId() === id),
    hostPanel: () => (rc.menu ? rc.menu.panel : null),
    hostPress: (b) => (rc.menu ? rc.menu.press(b) : false),
    hostDraw: () => {
      if (rc.menu) rc.menu.draw();
    },
    // logical button actions -> the active mode layer, plus its mode table / clue labels
    button: (action, hand, phase) =>
      rc.kindsHost ? rc.kindsHost.button(action, hand, phase) : false,
    bindings: () => (rc.kindsHost ? rc.kindsHost.bindings() : null),
    labels: () => (rc.kindsHost ? rc.kindsHost.labels() : null),
    hostPlace: () => (rc.menu ? rc.menu.place : null),
    voice: rc.h.voice || null,
    flags: rc.h.flags || {},
  };
  rc.handCtl = attachHand({
    ro: rc.ro,
    now: bound(rc, nowMs),
    toast: bound(rc, toast),
    log: (t) => log(rc, 'room', t),
    getT: () => rc.roomT,
    setT: (T) => {
      rc.roomT = T || null;
      updateLayer(rc, true);
      drawMenu(rc);
    },
    objects: () => (rc.room && Array.isArray(rc.room.objects) ? rc.room.objects : []),
    pickAny: bound(rc, pickAny),
    // the object's local box for the near-grab test (the whole extent, not its origin); null = the radius sphere
    boundsOf: (o) => {
      if (!o) return null;
      const d = boundsOfKind(o.kind);
      if (d) return d;
      // a kind of another plugin knows the box of its objects (`bounds(obj)` of its xr.room_kinds item)
      try {
        const ke = kindEntry(o.kind);
        if (ke && typeof ke.bounds === 'function') return boxOr(ke.bounds(o));
      } catch {
        /* the radius sphere */
      }
      return null;
    },
    radiusOf: (kind) => {
      const e = kindEntry(kind);
      const r = e ? Number(e.radius) : NaN;
      return Number.isFinite(r) && r > 0 ? r : 0.1;
    },
    controllers: () => {
      const out = [];
      for (const c of controllersList(rc)) {
        if (!c) continue;
        const gp = c.gripPose;
        out.push({
          hand: c.hand || 'mouse',
          gripPose:
            gp && Array.isArray(gp.pos) && gp.pos.length >= 3
              ? {
                  pos: gp.pos.slice(0, 3).map(Number),
                  rot: Array.isArray(gp.rot) ? gp.rot.slice(0, 4).map(Number) : [0, 0, 0, 1],
                }
              : null,
        });
      }
      return out;
    },
    rayForHand: bound(rc, rayForHand),
    viewerPose: () => (typeof rc.h.viewerPose === 'function' ? rc.h.viewerPose() : null), // the full head pose (rotation too)
    commit: ({ moves, frame, base }) => {
      for (const m of Array.isArray(moves) ? moves : []) {
        applyOp(rc, { op: 'obj-move', id: m.id, pos: m.pos, rot: m.rot });
      }
      if (frame) {
        // The offset is relative to the restored base frame (never to roomT, which already carries an earlier room.manual).
        if (rc.baseT) {
          applyOp(rc, {
            op: 'manual',
            manual: { ...roomHand.manualOf(rc.baseT, frame.T), at: isoNow(), device: deviceId(rc) },
          });
          setBase(rc, rc.baseT);
        } else {
          rc.roomT = frame.T;
          notifyAligned(rc);
        }
        rc.activeStrategy = 'manual';
        rc.needsCheck = false;
        applyOp(rc, {
          op: 'aligned',
          aligned: {
            at: isoNow(),
            strategy: 'manual',
            residual_cm: null,
            floor_dy_cm: null,
            device: deviceId(rc),
          },
        });
      }
      updateLayer(rc, true);
      drawMenu(rc);
    },
    redraw: () => refreshRoomViews(rc, true),
    scene: rc.scene,
    head: () => (typeof rc.h.head === 'function' ? rc.h.head() : { pos: [0, 1.6, 0], yaw: 0 }),
    registerPanel: rc.h.registerPanel,
    unregisterPanel: rc.h.unregisterPanel,
    openRoomMenu: (page) => {
      if (rc.menu) rc.menu.open(page);
    },
    startPoints: () => {
      if (rc.ro) return false;
      if (rc.room.calib && Array.isArray(rc.room.calib.points) && rc.room.calib.points.length >= 2)
        return startWizard(rc, 'align', {});
      return startWizard(rc, 'create', {});
    },
  });
  rc.kindsHost = createKindsHost(rc.roomApi);
  // ---- public RoomCtl -------------------------------------------------------------------------------------------
  rc.ctl = {
    status: () => statusNow(rc),
    T: () => rc.roomT,
    resolveLayout(layout) {
      if (!rc.rid) return layout;
      try {
        return roomMathResolveLayout(layout, { rid: rc.rid, T: rc.roomT, view: getView(rc) });
      } catch {
        return layout;
      }
    },
    pinPlace(place, kind) {
      if (!rc.rid || !rc.room) return place;
      try {
        return roomMathPinPlace(
          place,
          { rid: rc.rid, T: rc.roomT, view: getView(rc), pin: rc.room.pin },
          kind,
        );
      } catch {
        return place;
      }
    },
    pin: () => effectivePinNow(rc),
    savePlace: bound(rc, savePlace),
    uiPlace: bound(rc, uiPlace),
    hasPlaces: bound(rc, hasPlaces),
    resetPlaces: bound(rc, resetPlaces),
    tipLine: () => rc.lastTipLine,
    alignLine: () => alignLine(rc),
    frame: bound(rc, frame),
    onInput: bound(rc, onInput),
    stickClaim: bound(rc, stickClaim),
    onStick: bound(rc, onStick),
    gripClaim: bound(rc, gripClaim),
    gripMiss: bound(rc, gripMiss),
    openPage(name) {
      if (typeof name === 'string' && name.startsWith('kind-') && rc.kindsHost) {
        const ke = kindEntry(name.slice(5));
        if (ke && ke.mode && rc.modeSt.mode !== ke.mode) {
          if (rc.menu) rc.menu.close();
          return setMode(rc, ke.mode, { enterOnly: true });
        } // already in the mode (Back left its page): the page opens again below
        // a kind with a hosted page opens it INSIDE the Room panel (Back returns to the Room page); the others keep their own panel
        const kk = name.slice(5);
        return rc.kindsHost.hosted(kk).then((hp) => {
          if (hp && rc.menu && rc.menu.openHosted(hp)) return true;
          const p = rc.kindsHost.open(kk);
          if (rc.menu) rc.menu.close();
          return p;
        });
      }
      if (rc.menu) return rc.menu.open(name);
      return null;
    },
    onServer: bound(rc, onServer),
    kindEvent: (kind, d) => (rc.kindsHost ? rc.kindsHost.event(kind, d) : Promise.resolve(false)),
    probeRooms: bound(rc, probeRooms),
    dispose() {
      if (rc.disposed) return;
      flushSave(rc);
      leaveModeNow(rc, 'dispose');
      rc.disposed = true;
      try {
        if (rc.handCtl) rc.handCtl.dispose();
      } catch {
        /* ignore */
      }
      try {
        if (rc.approxPrompt) rc.approxPrompt.dispose();
      } catch {
        /* ignore */
      }
      try {
        if (rc.kindsHost) rc.kindsHost.dispose();
      } catch {
        /* ignore */
      }
      try {
        if (
          rc.resetListener &&
          rc.h.refSpace &&
          typeof rc.h.refSpace.removeEventListener === 'function'
        )
          rc.h.refSpace.removeEventListener('reset', rc.resetListener);
      } catch {
        /* ignore */
      }
      try {
        if (
          rc.sessionAnchor &&
          rc.sessionAnchor.anchor &&
          typeof rc.sessionAnchor.anchor.delete === 'function'
        )
          rc.sessionAnchor.anchor.delete();
      } catch {
        /* ignore */
      }
      try {
        if (rc.layer && typeof rc.layer.dispose === 'function') rc.layer.dispose();
      } catch {
        /* ignore */
      }
      if (rc.menu) {
        try {
          if (typeof rc.menu.dispose === 'function') rc.menu.dispose();
          else rc.menu.close();
        } catch {
          /* ignore */
        }
      }
      log(rc, 'room', 'disposed');
    },
    // Extra helpers used by the menu and the hooks.
    isReadOnly: () => rc.ro,
    room: () => rc.room,
    objects: () => clone(rc.room && rc.room.objects ? rc.room.objects : []),
    placeAt: (kind, pos, opts) => place(rc, rc.ctl, kind, pos, opts),
    place: (kind, pos, opts) => place(rc, rc.ctl, kind, pos, opts),
    wizard: () => ({
      ...rc.ctl.wizardInfo(),
      st: rc.wizState.st,
      markers: markerList(rc),
      pointDrag: rc.wizState.pointDrag
        ? {
            i: rc.wizState.pointDrag.i,
            hand: rc.wizState.pointDrag.hand,
            dist: rc.wizState.pointDrag.dist,
          }
        : null,
    }),
    pointsInfo: bound(rc, pointsInfo),
    presetsInfo: bound(rc, presetsInfo),
    nameText: bound(rc, nameText),
    wizardInfo: () => ({
      far: { ...rc.wizState.far },
      active: rc.wizState.active,
      mode: rc.wizState.mode,
      labelIndex: rc.wizState.labelIndex,
      labels: rc.wizState.labels.slice(),
      count: rc.wizMarkers.size,
      label: currentLabel(rc),
      // total stored points (align), the next point and its type/label
      total:
        rc.wizState.mode === 'align' &&
        calibRoom(rc).calib &&
        Array.isArray(calibRoom(rc).calib.points)
          ? calibRoom(rc).calib.points.length
          : null,
      next: nextPointInfo(rc),
      nextLabel:
        rc.wizState.st && typeof rc.wizState.st.nextLabel === 'string'
          ? rc.wizState.st.nextLabel
          : '',
      nextType: rc.wizState.nextType == null ? null : rc.wizState.nextType,
      result: rc.wizState.result
        ? {
            residualCm: rc.wizState.result.residualCm,
            quality: rc.wizState.result.quality,
            floorDyCm: rc.wizState.result.floorDyCm,
            // every point's own residual, by name (align)
            per: rc.wizState.perCm
              ? pointsList(rc)
                  .map((p, i) => ({
                    label: p.label || 'Point ' + (i + 1),
                    cm: rc.wizState.perCm[i],
                  }))
                  .filter((x) => x.cm != null)
              : [],
          }
        : null,
      presetCap: !!(rc.wizState.st && rc.wizState.st.presetCap),
      presetName: rc.wizState.presetName || '',
      approx: rc.wizState.approx ? { ...rc.wizState.approx } : null,
      approxPrompt: !!(rc.approxPrompt && rc.approxPrompt.visible()),
      acceptArmed: rc.wizState.acceptArmed,
      remarkId: rc.wizState.remarkId,
      remarkLabel: rc.wizState.remarkLabel,
      note: rc.wizState.note || '',
    }),
    placing: () => rc.placingKind,
    // the room mode ('none' or an id of xr.modes); back(hand) is the B/Y short press, true when a layer took it
    mode: () => rc.modeSt.mode,
    isoMode: () => isoModeNow(rc),
    perf: () => (rc.kindsHost ? rc.kindsHost.perf() : []),
    setMode: (m) => setMode(rc, m),
    // a pending placement (any kind, in a mode or not) is cancelled by Back first
    button: (action, hand, phase) =>
      rc.kindsHost ? rc.kindsHost.button(action, hand, phase) : false,
    bindings: () => (rc.kindsHost ? rc.kindsHost.bindings() : null),
    labels: () => (rc.kindsHost ? rc.kindsHost.labels() : null),
    back: (hand) => {
      if (rc.ro || rc.deleted || rc.disposed) return false;
      if (rc.placingKind) {
        cancelPlace(rc);
        toast(rc, 'Placement cancelled');
        log(rc, 'room', 'place cancelled by back');
        return true;
      }
      // outside every mode the layers still see Back (each answers only in its own mode, except a kind's layer
      // that shows something Back removes)
      return rc.kindsHost ? rc.kindsHost.back(hand) : false;
    },
    modeInfo: () => ({
      mode: rc.modeSt.mode,
      since: rc.modeSt.since,
      backAt: Number.isFinite(rc.modeSt.backAt) ? rc.modeSt.backAt : null,
      placing: rc.placingKind,
    }),
    tipMode: () => rc.tipMode,
    snapMode: () => rc.snapMode,
    debugShown: () => !debugHiddenNow(rc),
    layerObjects: () => {
      try {
        return rc.layer && typeof rc.layer.stats === 'function' ? rc.layer.stats().objects : 0;
      } catch {
        return 0;
      }
    },
    setDebugShown: (v) => toggleDebug(rc, !!v),
    driftInfo: () => ({ rows: rc.driftRows.map((r) => ({ ...r })), restart: rc.restartChoice }),
    // hooks.
    hand: () =>
      rc.handCtl
        ? rc.handCtl.info()
        : {
            active: false,
            moved: 0,
            cm: 0,
            deg: 0,
            grabs: { left: null, right: null, mouse: null },
            unaligned: false,
          },
    kinds: () => (rc.kindsHost ? rc.kindsHost.hooks() : {}),
    // a server event of another plugin for every loaded layer (xr.server_events item with `t`): layers with onServer get {t, data}
    serverEvent: (t, d) => {
      if (rc.kindsHost) rc.kindsHost.server({ t, data: d });
    },
    // the kinds whose `attach(flags)` says yes get {kind: 'attach'} once the rooms are attached (their layer loads now)
    attachKinds: (flags) => {
      if (!rc.kindsHost) return;
      for (const e of kindEntries()) {
        const ent = kindEntry(e.kind);
        let yes = false;
        try {
          const got = ent && typeof ent.attach === 'function' && ent.attach(flags || {});
          // an async answer is none
          if (got && typeof got.then === 'function') got.then(undefined, () => {});
          else yes = !!got;
        } catch {
          yes = false;
        }
        if (yes) rc.kindsHost.event(e.kind, { kind: 'attach' }).catch(() => {});
      }
    },
    beginPlace: (k, o) => rc.roomApi.beginPlace(k, o),
    pressMenu: bound(rc, pressMenu),
    press(page, button) {
      if (!rc.menu) return false;
      if (!rc.menu.hidden && page && rc.menu.page !== page) rc.menu.open(page);
      if (rc.menu.hidden) rc.menu.open(page || 'room');
      return rc.menu.press(button);
    },
    get menu() {
      return rc.menu;
    },
  };
  try {
    rc.menu = createRoomMenu(
      {
        ...rc.h,
        scene: rc.h.scene,
        head: rc.h.head,
        ro: rc.ro,
        mode: rc.mode,
        registerPanel: rc.h.registerPanel,
        unregisterPanel: rc.h.unregisterPanel,
        toast: rc.h.toast,
      },
      rc.ctl,
    );
  } catch (err) {
    log(rc, 'room', 'menu failed: ' + ((err && err.message) || err));
    rc.menu = null;
  }
  // start the forget cleanup and stage discovery early; the wizard/menu comes up on the first frame
  deleteForgetHandles(rc);
}
