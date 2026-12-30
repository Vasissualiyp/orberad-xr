export const LIMITS = {
  layouts: 8,
  panels: 6,
  chats: 4,
  groupsDrawn: 40,
  agentsDrawn: 300,
  labels: 64,
};

export const D = {
  // metres / degrees; the numbers ARE the contract (a native client uses the same)
  // group spheres: groupRadius; scaleMin/Max bound a pinch-zoom
  beadR: 0.09,
  groupR1: 0.2,
  groupRk: 0.11,
  groupRMax: 0.75,
  groupR0: 0.35,
  looseScale: 0.85,
  focusGrow: 1.3,
  groupGap: 0.06,
  crowdN: 24,
  crowdMin: 0.6,
  scaleMin: 0.25,
  scaleMax: 150, // scaleMax 12 -> 150 (no practical cap on a sphere's size)
  rowR: 1.75,
  rowY: 1.1,
  rowR2: 2.4,
  rowY2: 2.2,
  rowSpanDeg: 150,
  sideToDeg: 150,
  backR: 2.2,
  backY: 1.1,
  reachMax: 2.5,
  orbR: 0.05,
  orbHit: 0.045,
  masterScale: 1.5,
  crystalR: 0.05,
  frameW: 1.45,
  frameH: 1.5,
  projectRing: 0.13,
  depthSquash: 0.6,
  ghostMinMove: 0.03,
  projectSnap: 0.14,
  panelDist: 1.2,
  panelW: 0.9,
  panelH: 1.125,
  panelSide: 0.25,
  panelMinDist: 0.6,
  panelMaxDist: 4.0,
  panelScaleMin: 0.5,
  panelScaleMax: 1.6,
  chatSlotDeg: 42,
  chatSlotDist: 1.2,
  chatSlotRise: 0.3,
  pitchMinDeg: -35,
  pitchMaxDeg: 15,
  eye: 1.6,
  stickSpeed: 1.5,
  dragMin: 0.4,
  dragMax: 5.0,
  holdMs: 350,
  recenterMs: 800,
};

export const OLD_PANEL_SIZE = [0.6, 0.75];

// 3D layouts computed by sceneModel (0 = flat rings and planar project members)
export const LAYOUT3D = { on: 1, ringZ: 0.45, capDeg: 110, spread: 1, gap: 0.13 };

// FNV-1a mod 10007 / 10007, the same phase as look.phaseOf (no import cycle)
export const hash01 = (id) => {
  let h = 0x811c9dc5;
  const s = String(id == null ? '' : id);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 10007) / 10007;
};

// sharpness vs GPU time and memory (Tuning sliders): the XR render scale (applied at the next session start; page/hello.js
// reads it from this device's saved tuning) and the raster widths of the focused chat, the other chats and the menu (the
// guards stay: no re-raster during a two-hand resize, a lost canvas keeps the old raster)
export const RASTER = {
  fbScale: 1.5,
  chatFocusPx: 2560,
  chatPx: 1536,
  menuPx: 2048,
  autoLite: 0,
  ppd: 40,
  arLite: 1,
  fbScaleAr: 1.2,
  uploadMpx: 4,
};

// With autoLite on (a 0/1 slider, off by default), a 5 s window whose frame p95 stays above liteP95 ms lowers
// the raster widths (focused 1536, others 1024, menu 1536) until the session ends; never below what the sliders ask
export const RASTER_LITE = {
  on: false,
  liteP95: 40,
  chatFocusPx: 1536,
  chatPx: 1024,
  menuPx: 1536,
};

export function rasterPx(kind) {
  const want = RASTER[kind + 'Px'];
  return RASTER_LITE.on && Number.isFinite(RASTER_LITE[kind + 'Px'])
    ? Math.min(want, RASTER_LITE[kind + 'Px'])
    : want;
}

// should auto-lite switch on after this 5 s summary
export const autoLiteDue = (perf, P = RASTER, L = RASTER_LITE) =>
  !!(P.autoLite && !L.on && perf && perf.p95 > L.liteP95);

export const UNGROUPED = '_ungrouped';

// From afar only GROUPS (spheres) and crystals are targets; the agents inside a sphere become targets of their own
// (the ray, the cone, a trigger click that opens a chat) only while the user works with that single group: it is pulled into the
// workspace, or scaled up so the eye is inside or near it (< near x its drawn radius), or it was focused by a tap (the selected group).
// A master agent is its project's crystal and stays a target; an agent pulled on its own is one too. Pure.
// THE user-space test, the one function targeting, grabbing,
// the flick gestures and the release use, recomputed every frame from where the sphere is NOW and how big it is drawn (never a stored
// "pulled", "thrown" or "focused" flag): the eye is within `reach` of its centre, or inside it, or its glass is within `surfM` of the
// eye. In the user space a group's agents are targets of their own (and win over the glass); outside it the group always wins and
// its agents are never targets.
export const USER = { reach: 1.2, surfM: 0.5 };

// The stick on a panel held by a ray grab. Grip only: up/down moves it farther / nearer along the ray (the grab
// point keeps its direction), no scaling; grip AND trigger: up/down scales it about the grab point, the distance stays. The stick's
// x never scales (a diagonal push used to). Stick up (gamepad y < 0) = farther / bigger, as pushPull. A dead zone, rates and the existing limits (D.dragMin/Max, the panel width limits).
export const STICK = { dead: 0.2, distRate: 1.5, scaleRate: 0.8 };

// Which point of a controller counts in the room tools (calibration, align, check, re-mark, the object tip).
// grip 0: the TARGET-RAY ORIGIN (the tip of the controller as the runtime defines it); 1: the grip centre. fwd: metres
// along the pointing direction added to that point (fine tuning). Hand tracking always uses the fingertip. Here (not in rooms/room.js)
// so the Tuning table (tuning/rows.js, statically imported) can hold it.
export const ROOMTIP = { grip: 0, fwd: 0 }; // the drawn beam starts AT the ray origin (0 m, measured: the scene's beamGeo); the slider room.tipFwd moves it

// The stick on a calibration point held by ray + grip: distance along the ray only. rate: the speed in metres
// per second per metre of distance at full deflection (fine near, fast far; never under minRate m/s); with the trigger, steps of
// `step` metres at stepHz while held; invert 1 flips the sign (stick forward = farther by default); clamped to min .. max metres
export const POINTSTICK = {
  rate: 0.6,
  minRate: 0.1,
  step: 0.01,
  stepHz: 6,
  invert: 0,
  min: 0.05,
  max: 12,
}; // min 0.2 -> 0.05 (a point held closer jumped to 0.2 m)

// ---- rotation model: the held sphere's orientation is ABSOLUTE ------------------------------------------------
// q_sphere = q_controller * q_rel, q_rel = inverse(q_controller) * q_sphere captured ONCE (at the grab, or at the 2 -> 1 hand
// transition: the sphere does not move then). Each frame the shell is given the delta that takes it from where it is to that target
// (an error correction, not an integrated increment: nothing is dropped, nothing accumulates, no deadband). The controller rotation
// goes through a light low-pass (an exponential on the quaternion, cutoff `cutoffHz`; 0 = off) so tracker noise does not swing a
// far lever arm; quaternion sign continuity is kept (the nearest hemisphere to the previous frame). No Euler angles anywhere here.
export const ROTFILTER = { cutoffHz: 90 };
