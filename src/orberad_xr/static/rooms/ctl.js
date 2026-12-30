// The in-space room controller (restore, wizard, debug objects, anchors, persistence test).
// Runtime glue only: the math is room.js, the drawing layer.js, the probe and network probe.js and net.js.
import { bound } from '../kernel/bound.js';
import { modeInitial } from '../kinds/modes.js';
import { computeCaps, requestStageSpace } from './ctlanchors.js';
import { roomHost } from './ctlhost.js';
import { onRefReset } from './ctlprobe.js';
import { loadTipCal, log } from './ctlsave.js';
import { updateLayer } from './ctlviews.js';
import { createRoomLayer } from './layer.js';

export const ROOM_KEYS = [
  'name',
  'layout',
  'pin',
  'calib',
  'aligned',
  'anchors',
  'fingerprint',
  'objects',
  'tests',
  'manual',
  'places',
  'presets',
  'preset',
  'learn',
];

export const LABELS = ['Desk corner', 'Door frame', 'Wall corner', 'Table edge', 'Other'];

export const STRATEGIES = ['anchor', 'stage', 'calib', 'stage+check', 'manual'];

export const RESTARTS = ['none', 'page', 'browser', 'headset', 'other'];

export const API_KEYS = [
  'createAnchor',
  'trackedAnchors',
  'requestPersistentHandle',
  'persistentAnchors',
  'restorePersistentAnchor',
  'deletePersistentAnchor',
  'requestHitTestSource',
  'detectedPlanes',
  'detectedMeshes',
  'depthUsage',
  'boundsGeometry',
  'resetEvent',
];

export const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

export const r2 = (v) => {
  const n = Math.round(Number(v) * 100) / 100;
  return Object.is(n, -0) ? 0 : n;
};

export const r4 = (v) => {
  const n = Math.round(Number(v) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

export const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export const isoNow = () => new Date().toISOString();

export function rotYVec(v, ang) {
  const c = Math.cos(ang),
    s = Math.sin(ang);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

// the -Z axis of an orientation (the way a viewer looks), as a plain array
export function quatForward(o) {
  const x = Number(o && o.x) || 0,
    y = Number(o && o.y) || 0,
    z = Number(o && o.z) || 0,
    w = Number(o && o.w == null ? 1 : o.w);
  return [-(2 * (x * z + w * y)), -(2 * (y * z - w * x)), -(1 - 2 * (x * x + y * y))];
}

export function localToWorld(p, view) {
  const r = rotYVec(p, view.yaw || 0);
  return [r[0] + view.pos[0], r[1] + view.pos[1], r[2] + view.pos[2]];
}

function normalizeQuat(q) {
  const a = Array.isArray(q) ? q.map(Number) : [0, 0, 0, 1];
  if (a.length !== 4 || !a.every(Number.isFinite)) return [0, 0, 0, 1];
  const l = Math.hypot(a[0], a[1], a[2], a[3]);
  return l > 1e-12 ? a.map((v) => v / l) : [0, 0, 0, 1];
}

function qrot(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1];
  const iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0];
  const iw = -x * v[0] - y * v[1] - z * v[2];
  return [
    ix * w + iw * -x + iy * -z - iz * -y,
    iy * w + iw * -y + iz * -x - ix * -z,
    iz * w + iw * -z + ix * -y - iy * -x,
  ];
}

export function poseFromXR(p) {
  if (!p) return null;
  let t = p;
  if (p.transform) t = p.transform;
  const pos = t.position || null;
  const ori = t.orientation || null;
  if (!pos || !ori) return null;
  const px = Number(pos.x),
    py = Number(pos.y),
    pz = Number(pos.z);
  if (![px, py, pz].every(Number.isFinite)) return null;
  return { pos: [px, py, pz], rot: normalizeQuat([ori.x, ori.y, ori.z, ori.w]) };
}

export function poseFromAny(p) {
  if (!p) return null;
  if (Array.isArray(p.pos))
    return { pos: p.pos.slice(0, 3).map(Number), rot: normalizeQuat(p.rot) };
  if (Array.isArray(p.origin))
    return { pos: p.origin.slice(0, 3).map(Number), rot: normalizeQuat(p.rot) };
  return poseFromXR(p);
}

export function rayFromPose(p) {
  if (!p) return null;
  const dir = qrot(p.rot, [0, 0, -1]);
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  return { origin: p.pos.slice(0, 3), dir: [dir[0] / l, dir[1] / l, dir[2] / l] };
}

export function rigidOf(pose) {
  const [x, y, z] = pose.pos,
    [qx, qy, qz, qw] = pose.rot;
  try {
    if (typeof globalThis.XRRigidTransform === 'function') {
      return new globalThis.XRRigidTransform({ x, y, z }, { x: qx, y: qy, z: qz, w: qw });
    }
  } catch {
    /* fall back to a plain transform */
  }
  return { position: { x, y, z }, orientation: { x: qx, y: qy, z: qz, w: qw } };
}

export function withTimeout(p, ms, fallback = null) {
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        resolve(fallback);
      }
    }, ms);
    Promise.resolve(p).then(
      (v) => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(v);
        }
      },
      () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      },
    );
  });
}

export function attachRooms(host) {
  const rc = { host };
  rc.h = rc.host || {};
  rc.listing = rc.h.listing;
  rc.mode = rc.h.mode;
  if (!rc.listing || !rc.listing.room || rc.listing.travel) return null;
  if (!(rc.mode === 'ar' || rc.mode === 'preview')) return null;
  if (rc.h.refType === 'local') return null;
  rc.scene = rc.h.scene || null;
  rc.THREE = rc.scene && rc.scene.THREE;
  rc.parent = rc.scene && (rc.scene.scene || rc.scene.root || rc.scene);
  rc.ro = !!rc.h.ro;
  // per-device prefs (the boot prefs object when the host passes it, else the same browser key `xr-prefs`)
  rc.hostPrefs = (() => {
    if (rc.h.prefs && typeof rc.h.prefs.get === 'function' && typeof rc.h.prefs.set === 'function')
      return rc.h.prefs;
    const KEY = 'xr-prefs';
    return {
      get() {
        try {
          const v = JSON.parse(globalThis.localStorage.getItem(KEY) || '{}');
          return v && typeof v === 'object' ? v : {};
        } catch {
          return {};
        }
      },
      set(patch) {
        try {
          globalThis.localStorage.setItem(KEY, JSON.stringify({ ...this.get(), ...(patch || {}) }));
        } catch {
          /* no storage */
        }
      },
    };
  })();
  loadTipCal(rc);
  rc.alignLines = [];
  rc.room = clone(rc.listing.room);
  rc.rid = rc.room && rc.room.id ? rc.room.id : null;
  if (!rc.rid || !rc.room) return null;
  if (!Array.isArray(rc.room.objects)) rc.room.objects = [];
  if (!Array.isArray(rc.room.anchors)) rc.room.anchors = [];
  if (!Array.isArray(rc.room.tests)) rc.room.tests = [];
  if (!rc.room.pin || typeof rc.room.pin !== 'object')
    rc.room.pin = { chats: false, groups: false };
  if (!rc.room.pin.chats) rc.room.pin.chats = !!rc.room.pin.chats;
  if (!rc.room.pin.groups) rc.room.pin.groups = !!rc.room.pin.groups;
  rc.deleted = false;
  rc.disposed = false;
  rc.roomT = null;
  rc.baseT = null; // the restored/aligned frame; roomT = baseT (composed) with room.manual
  rc.handCtl = null;
  rc.kindsHost = null;
  rc.modeSt = modeInitial(); // 'none' or an id of xr.modes (session-local, never saved)
  rc.activeStrategy = null;
  rc.needsCheck = false;
  rc.lastResidualCm = null;
  rc.lastFloorDyCm = null;
  rc.stageDcm = null;
  rc.anchorDcm = null;
  rc.pendingOps = [];
  rc.saveTimer = null;
  rc.saving = false;
  rc.conflicts = 0;
  rc.restartChoice = null;
  rc.driftRows = [];
  rc.resets = 0;
  rc.emulatedSeen = false;
  rc.lostAt = 0;
  rc.tried = [];
  rc.triedStarted = false;
  rc.xrSession = rc.h.xrSession || null;
  rc.lastXrFrame = null;
  rc.frameCount = 0;
  // ---- room layer -------------------------------------------------------------------------------------------
  rc.layer = null;
  try {
    if (rc.THREE && rc.parent) rc.layer = createRoomLayer({ THREE: rc.THREE, parent: rc.parent });
  } catch (err) {
    log(rc, 'room', 'layer failed: ' + ((err && err.message) || err));
  }
  rc.lastTransformSig = '';
  rc.lastObjectsSig = '';
  rc.lastMarkersSig = '';
  rc.lastGhostSig = '';
  rc.lastAnchorsSig = '';
  rc.lastTipSig = {};
  rc.lastRedrawSig = '';
  rc.wizMarkers = new Map();
  rc.wizGhosts = new Map();
  rc.predGhosts = new Map();
  // the predicted (ghost) places of the stored points the approximate alignment has not confirmed yet, and its prompt
  rc.approxGhosts = new Map();
  rc.approxPrompt = null;
  rc.approxSig = '';
  rc.hoverObjectId = null;
  rc.selectedObjectId = null;
  rc.placingKind = null;
  rc.placingGhostPos = null;
  rc.placingExt = null;
  rc.tipMode = false;
  rc.snapMode = true;
  rc.gotoUntil = 0;
  rc.gotoPos = null;
  rc.gotoLabel = ''; // Room > Points > Go to: a ring at that point for 8 s
  rc.activityAt = 0; // last wizard / placement activity (ROOM.wizIdleMs cancels a forgotten one)
  rc.wizStartedAt = 0;
  rc.tipWarned = false;
  rc.lastCaptureAt = -1e9; // debounce: select and tup both arrive for one trigger press
  rc.lastHit = {}; // hand -> the last hover hit (what the normal handler has under the pointer)
  rc.dragObj = null;
  rc.lastRayRef = {};
  rc.tips = {};
  rc.tipFlags = { grip: false, fingertip: false };
  rc.activeTipHand = null;
  rc.lastTipLine = '';
  rc.menu = null;
  // the why of a write (opWhy) is local, never part of the op sent to the server: it names the write for the room kinds'
  // write guards (xr.room_kinds `guardWrite(before, after, why, log)`: a text refuses the write and is shown as a toast)
  rc.opWhy = '';
  rc.restoredAnchors = [];
  rc.sessionAnchor = null;
  // debug shapes are cleaned off the room once an alignment wizard has ended (they are NOT deleted: Room > Objects / Test >
  // "Debug objects" brings them back). Device-local per room (localStorage), shown while a wizard or the hand mode runs, and a
  // newly dropped debug shape shows again. Rooms without debug objects never differ.
  rc.DEBUG_HIDE_KEY = 'xr-room-debug-hidden';
  rc.menuSoonAt = 0;
  // ---- alignment presets (the room's `calib` is the default one) ---------------------------------------
  rc.presetSel = null;
  rc.presetDelArmed = false;
  rc.caps = computeCaps(rc);
  rc.stageReq = 'idle';
  rc.stageSpace = null;
  rc.stageBounds = null;
  rc.stagePose = null;
  rc.boundsNow = null;
  rc.anchorRestore = { started: false, settled: false, settledAt: 0 };
  // The wizard never starts by itself (it used to swallow every input while open): the user starts it from the menu.
  rc.hintShown = false;
  rc.planState = null;
  rc.planStarted = false;
  // ---- wizard (wiz.step) ------------------------------------------------------------------------------------
  rc.wizState = {
    active: false,
    mode: null,
    st: null,
    labelIndex: 0,
    labels: LABELS.slice(),
    result: null,
    nextType: null,
    sessPts: [],
    remarkId: null,
    remarkLabel: '',
    note: '',
    acceptArmed: false,
    checkDone: false,
    lastSample: null,
    manualCheck: false,
    count: 0,
    captured: false,
    refused: false,
    // far placement (a point along the ray, the stick sets the distance), the point being edited, the one
    // dragged by ray + grip, the name draft (voice or typed) and the per-point residuals of the last solve
    far: { on: false, dist: 1.0, acc: 0 },
    editI: null,
    pointDrag: null,
    nameDraft: '',
    perCm: null,
    voice: false,
    approx: null,
  };
  // controller tip pivot calibration recording
  rc.tipCal = { active: null, startedAt: 0, samples: [] };
  rc.RECENT_KEY = 'xr-room-names';
  rc.tipMovedAt = null; // the tip position the idle timer last saw move (walking about is activity)
  // The room tools never swallow input: hover, squeeze, the menu, spheres and chats always reach the normal handler.
  // Only a trigger press (select) is taken, and only when nothing else is under the pointer.
  rc.pttTaken = {}; // hand -> true while an A/X press taken by a room mode is held
  rc.resetListener = null;
  if (rc.h.refSpace && typeof rc.h.refSpace.addEventListener === 'function') {
    try {
      rc.resetListener = bound(rc, onRefReset);
      rc.h.refSpace.addEventListener('reset', rc.resetListener);
    } catch {
      rc.resetListener = null;
    }
  }
  rc.wantMode = null;
  // while an alignment wizard (create / align / re-mark / check) runs only the room points, the debug
  // objects and the wizard page are shown and targetable: every kind layer is hidden like in a room mode (the pseudo mode 'align').
  // Align by HAND is not isolated: it moves the room objects (every kind), so they stay visible and movable.
  rc.alignIso = false;
  roomHost(rc);
  if (rc.caps.stage) requestStageSpace(rc);
  updateLayer(rc, true);
  return rc.ctl;
}
