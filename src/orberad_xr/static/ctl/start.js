// The headset controller: data loading, the event stream, input wiring, effects, layout autosave, toasts and the test hook. start()
// builds the one state object `ctl` that every module in ctl/ works on.
import { controllerApi } from './api.js';
import {
  fallbackPanelPlace,
  focusChat,
  handleVoiceText,
  micFeed,
  openChatPanel,
  refreshChatDraw,
  syncWatch,
} from './chats.js';
import { exitOff, keepTune, lsTune, offHook } from './debug.js';
import { frameLoop, onUnload, startMenu, startWrist } from './frame.js';
import { bindKeys, bindPreview } from './keys.js';
import { attachRoomsNow, decorateRoomMenu } from './roomwire.js';
import { pruneAtLoad } from './save.js';
import { setupControllers } from './sources.js';
import { applyLayoutToScene, effectiveLayout, redraw, startStream } from './view.js';
import { initWiring } from './wire.js';
import * as xrspace from '../fleet/space.js';
import * as xrstore from '../fleet/store.js';
import { DEFAULT, createButtons } from '../input/buttons.js';
import * as input from '../input/input.js';
import { cleanPhys, migrateBtnMap, physMap } from '../input/logical.js';
import * as xrrec from '../input/rec.js';
import { bound } from '../kernel/bound.js';
import { createLog, createWatchdog } from '../kernel/diag.js';
import { RASTER_LITE, autoLiteDue } from '../kernel/dims.js';
import * as net from '../kernel/net.js';
import { perfLine } from '../kernel/perf.js';
import { items as pointItems } from '../kernel/points.js';
import { createDictation, dictationItem, dictationOn } from '../kinds/dictate.js';
import { CTL_CASES } from '../menu/fit.js';
import * as xrshot from '../scene/shot.js';
import { apply, clean, pullTables } from '../tuning/tune.js';
import * as btncap from '../ui/btncap.js';

// the worst strings of the panels this module owns (toasts, the room prompt, the wrist pill) live with their specs in menu/fit.js
export const FIT_CASES = CTL_CASES;

// the alias of a panel id (xr.panels items' `aliases`)
export const panelAlias = (id) => {
  for (const it of pointItems('xr.panels')) {
    const a = it && it.aliases && it.aliases[id];
    if (a && a.of) return a;
  }
  return null;
};

function randomHex(n) {
  let s = '';
  try {
    const a = new Uint8Array(Math.ceil(n / 2));
    crypto.getRandomValues(a);
    s = Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    s = Math.floor(Math.random() * 1e16)
      .toString(16)
      .padStart(n, '0');
  }
  return s.slice(0, n);
}

export function dist3(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function rotY(v, a) {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

export const fin3 = (v) =>
  Array.isArray(v) &&
  v.length >= 3 &&
  v.slice(0, 3).every((x) => typeof x === 'number' && Number.isFinite(x));

export function forwardDir(yaw) {
  return [-Math.sin(yaw), 0, -Math.cos(yaw)];
}

export function noneHit() {
  return { kind: 'none', id: null, point: null, dist: Infinity };
}

export async function start({
  scene,
  mode,
  session,
  csrf,
  xrSession,
  log,
  onExit,
  onInputs,
  build = '',
  inputsLive = null,
  prefs = null,
  fakeCam = false,
  vis = null,
  sendReport: reportFn = null,
  probes: probesFn = null,
  runProbe: runProbeFn = null,
} = {}) {
  const ctl = {
    scene,
    mode,
    session,
    csrf,
    xrSession,
    log,
    onExit,
    onInputs,
    build,
    inputsLive,
    prefs,
    fakeCam,
    vis,
    reportFn,
    probesFn,
    runProbeFn,
  };
  ctl.dlog = ctl.log || createLog();
  ctl.api = net.api;
  net.init({ csrf: ctl.csrf });
  ctl.ownDevice = String((ctl.session && ctl.session.device) || '').slice(0, 8);
  // dictation comes from another plugin (xr.dictation); without one the microphone buttons say that voice is off
  ctl.dictation = dictationItem();
  ctl.voiceOn = !!ctl.dictation && dictationOn(ctl.dictation, ctl.session);
  ctl.tab = 'xr' + randomHex(8); // server TAB_RE allows [A-Za-z0-9] only, so no hyphen ('xr-' would be refused by /api/watch)
  ctl.store = xrstore.createStore();
  ctl.layout = null;
  ctl.ro = false;
  ctl.online = true;
  ctl.listing = null;
  ctl.rooms = null;
  ctl.kindVoice = null; // a room-object kind that claimed the dictation (its own search field, for example)
  ctl.refType = ctl.xrSession
    ? (() => {
        try {
          return Array.from(ctl.xrSession.enabledFeatures || []).includes('local-floor')
            ? 'local-floor'
            : 'local';
        } catch {
          return 'local';
        }
      })()
    : null;
  try {
    const [fleet, groups, xr] = await Promise.all([
      ctl.api.fleet(),
      ctl.api.groups(),
      ctl.api.xrGet(),
    ]);
    ctl.listing = xr || null;
    xrstore.loadFleet(ctl.store, fleet);
    xrstore.setGroups(ctl.store, groups);
    ctl.ro = !!(xr && xr.ro);
    ctl.layout = (xr && xr.layout) || {
      id: (xr && xr.active) || 'x-00000000',
      name: 'Main',
      rev: (xr && xr.rev) || 0,
      home: { yaw: 0 },
      background: 'auto',
      groups: {},
      agents: {},
      panels: [],
      anchors: {},
      calib: null,
    };
  } catch (err) {
    if (err && err.status === 404) {
      exitOff(ctl);
      return offHook(ctl);
    }
    throw err;
  }
  ctl.hasDom = typeof document !== 'undefined';
  // ---- the tuning sliders, per device (web-xr.json through /api/x/xr/tuning; a copy in localStorage `xr-tune` so the
  // next session start can read the render scale before the network answers). Applied into the constants tables at once.
  // The tables of other plugins (xr.tuning) go in first: clean() drops a saved value whose key it does not know.
  pullTables();
  ctl.TUNE_LS = 'xr-tune';
  ctl.tuning = { rev: 0, values: {} };
  if (ctl.listing && ctl.listing.tuning && typeof ctl.listing.tuning === 'object')
    ctl.tuning = {
      rev: Number(ctl.listing.tuning.rev) || 0,
      values: clean(ctl.listing.tuning.values),
    };
  else ctl.tuning = { rev: 0, values: clean(lsTune(ctl)) };
  apply(ctl.tuning.values);
  keepTune(ctl, ctl.tuning.values);
  ctl.tuneTimer = null;
  ctl.tuneSaving = false;
  ctl.tuneAgain = false;
  // every 5 s the frame breakdown goes into the debug log (and the probe); Quality's auto-lite lowers the rasters
  if (typeof ctl.scene.onPerf === 'function')
    ctl.scene.onPerf((p) => {
      // a room kind's own perf entry (layer perf(): {key, line, data}); also in the probe, p is the summary the probe sends
      try {
        const pf = ctl.rooms && typeof ctl.rooms.perf === 'function' ? ctl.rooms.perf() : [];
        if (pf.length) p.kinds = Object.fromEntries(pf.map((e) => [e.key, e.data]));
        p.kindLines = pf.map((e) => e.line);
      } catch {
        /* ignore */
      }
      ctl.dlog.add('perf', perfLine(p));
      for (const line of p.kindLines || []) ctl.dlog.add('perf', line);
      delete p.kindLines;
      if (autoLiteDue(p)) {
        RASTER_LITE.on = true;
        ctl.dlog.add(
          'perf',
          'auto-lite: frame p95 ' +
            p.p95 +
            ' ms > ' +
            RASTER_LITE.liteP95 +
            ' ms: smaller chat and menu rasters',
        );
        for (const c of ctl.openChats.values()) if (!c.closed) c.draw();
        if (ctl.menu) ctl.menu.draw();
      }
    });
  // ---- the movement recorder (Debug > Record). Head, both hands, buttons and sticks, ~30 rows a second, 60 s at most;
  // the named movesets (Debug > Sets) travel with the probe report (page/probe.js report()). Reads poses only; never touches a grab or an aim.
  ctl.rec = xrrec.createRecorder();
  ctl.recStore = xrrec.session;
  ctl.movesetsPanel = null;
  ctl.recNameId = null;
  ctl.recNote = '';
  ctl.REC_NAME_REF = '#moveset-name'; // the push-to-talk target of a moveset's name (never an agent ref)
  // ---- screenshots (Debug > Shot). A countdown (Tuning > shot.delay, 3 s), then ONE extra render of the scene for one eye
  // into an offscreen target (scene.capture), JPEG <= 600 KB, named "shot N" with its metadata; Debug > Sets > Screenshots lists them
  // (Name / Attach / Discard like the movesets) and the attached ones are posted with the next report. Passthrough is NOT in them.
  ctl.shotStore = xrshot.session;
  ctl.shotsPanel = null;
  ctl.shotNameId = null;
  ctl.shotNote = '';
  ctl.shotAt = 0;
  ctl.shotLeft = 0;
  ctl.shotBusy = false;
  ctl.shotInfo = null;
  ctl.SHOT_NAME_REF = '#shot-name';
  ctl.tuningPanel = null;
  // the page of a Debug tab, made when the panel shows it (the previous page is detached by the panel)
  ctl.toolsPanel = null;
  // the Send report of the Debug panel: the same probe report as the 2D page's button (the page's report(): the log, the attached
  // unsent movesets, then the attached shots one by one); the result is a toast, a log line and the Log page's report row
  ctl.reportSt = { busy: false, ok: null, text: '', at: 0 };
  ctl.model = null;
  ctl.selectedGid = null;
  ctl.inputSt = input.initial(ctl.ro);
  ctl.lastRedraw = 0;
  ctl.redrawTimer = null;
  ctl.lastHoverKey = '';
  ctl.lastRay = {};
  ctl.resyncing = false;
  ctl.openChats = new Map();
  ctl.extraPanels = new Map();
  ctl.focusedId = null;
  ctl.focusSeq = 0;
  ctl.onlineKnown = ctl.online;
  ctl.pending = [];
  ctl.saveTimer = null;
  ctl.saving = false;
  ctl.conflicts = 0;
  ctl.toasts = [];
  ctl.toastLog = []; // test hook: the last 20 toasts, kept past their 3 s (a headless frame stall can outlast one)
  ctl.pref0 = ctl.prefs && typeof ctl.prefs.get === 'function' ? ctl.prefs.get() || {} : {};
  // per-hand button bindings (the legacy table, agent view), beside the logical buttons + mode tables
  ctl.btnMap0 =
    ctl.pref0.btnMap && typeof ctl.pref0.btnMap === 'object' && !Array.isArray(ctl.pref0.btnMap)
      ? ctl.pref0.btnMap
      : {};
  ctl.btns = createButtons({ table: DEFAULT, learned: ctl.btnMap0, now: () => Date.now() });
  ctl.btnArmed = null;
  ctl.btnNote = '';
  ctl.btnEdges = []; // the last press-edge lines (full lines, same as the Debug log)
  ctl.btnWarned = new Set(); // hand|index of an unbound press already toasted this session
  // taught physical map (prefs.btnPhys); a stored older btnMap is migrated once and dropped.
  ctl.taught = cleanPhys(ctl.pref0.btnPhys);
  if (
    !Object.prototype.hasOwnProperty.call(ctl.pref0, 'btnPhys') &&
    ctl.pref0.btnMap &&
    typeof ctl.pref0.btnMap === 'object'
  ) {
    const mig = migrateBtnMap(ctl.pref0.btnMap);
    if (Object.keys(mig).length) {
      ctl.taught = mig;
      if (ctl.prefs && typeof ctl.prefs.set === 'function') {
        try {
          ctl.prefs.set({ btnPhys: ctl.taught, btnMap: undefined });
        } catch {
          /* no storage */
        }
      }
      ctl.dlog.add('buttons', 'migrated btnMap to btnPhys');
    }
  }
  ctl.phys = physMap(ctl.taught);
  ctl.dpadSeen = false;
  ctl.teach = null; // {i, note} while Debug > Tools > Teach buttons walks LOGICAL
  ctl.physDown = { left: new Map(), right: new Map() }; // key -> {src, at, slot, action, gesture, holdFired, suppress, logged}
  ctl.lastTableSig = '';
  ctl.cluesLayer = null;
  ctl.cluesList = [];
  // the clue texts of a mode come from its item (xr.modes `labels`) or from its layer's labels()
  ctl.MODE_LABELS = {};
  // Capture buttons (log only). Every pad edge is logged (`cap ...` lines, Debug log tag 'buttons') and swallowed;
  // the select / squeeze events too, except a trigger on the indicator's Stop. Ends on the timer, Stop or the Tools button.
  ctl.capSt = btncap.capOff();
  ctl.capPanel = null;
  ctl.capDrawn = '';
  // ---- active mode table, logical dispatch and clues --------------------------------------------
  ctl.resolveCache = { sig: '', res: null };
  ctl.lastClueSig = '';
  ctl.cpShowAll = false; // Debug > Tools > Clue positions > Show all: every control gets a clue (unbound ones too)
  ctl.HELD_ACTIONS = new Set(['snapOff', 'talk']); // actions that last while the button is held
  ctl.reduced = !!ctl.pref0.reducedMotion;
  // the agent side: the hemisphere's centre, per device, relative to the session's forward; default ahead
  ctl.side = xrspace.normSide(ctl.pref0.side || xrspace.SIDE_PRESETS.front);
  // glass strength over passthrough, per device, 0..1
  ctl.glass = Number.isFinite(Number(ctl.pref0.glass))
    ? Math.max(0, Math.min(1, Number(ctl.pref0.glass)))
    : 0.7;
  // targeting, per device: 'ray' (the visible ray grabs and drags at any distance), 'gravity' (gravity gloves:
  // a cone highlights, the grip locks and carries, a flick while held pulls) or 'alyx' (the same cone; the object stays put
  // while held and the release decides: nudge, flick = ballistic pull, still = nothing); panels and the menu are ray targets in all
  ctl.AIMS = ['ray', 'gravity', 'alyx'];
  ctl.aim = ctl.AIMS.includes(ctl.pref0.aim) ? ctl.pref0.aim : 'ray';
  // the wrist with the Exit pill: a per-device pref (default left), never switched by the binder
  ctl.wristHand = ctl.pref0.wristHand === 'right' ? 'right' : 'left';
  ctl.watchdog = createWatchdog({ log: ctl.dlog });
  ctl.snapItems = new Set(); // agents / projects whose new place is a drop: they stay exactly there (no continuity glide)
  ctl.foldLocal = new Map(); // pid -> collapsed (optimistic, until the server's answer agrees)
  ctl.foldAnim = null;
  ctl.tipTargets = {}; // hand -> {kind, id, d, r} the item at the controller tip
  ctl.snapOnce = new Set(); // groups whose new home is a drop: they land there at once (no flight across the space)
  ctl.toastPanel = null;
  ctl.toastPos = null;
  ctl.toastSig = '';
  ctl.pttHeldRef = null;
  ctl.xrControllers = [];
  ctl.xrSetup = false;
  ctl.middleDrag = null;
  ctl.panelBase = {};
  ctl.cleanups = [];
  ctl.spaceDown = false;
  ctl.unloaded = false;
  ctl.streamHandle = null;
  // The view origin of this session: where the user stood and looked when the space opened (or when they last pressed Recenter).
  // It is never saved (the server's home holds a yaw only); saved places stay in the store and simply follow it.
  ctl.view = null;
  // which agent / project names show (the whole policy lives in fleet/labels.js)
  // a crowded group (>= label.critN agents) shows only its label.nearK names nearest the head (hysteresis), plus the
  // hovered, the chat in focus and agents needing you
  ctl.crowdPicks = new Set();
  ctl.crowdOn = false;
  ctl.crowdAt = 0;
  // memoised on (layout, room frame, view): pulledRaw() asks for it every frame and resolveLayout clones
  ctl.effMemo = null;
  // once per session, when the first layout and the model are there: pulled entries outside the user space of the default eye heal
  ctl.wsPruned = false;
  ctl.lastWatchKey = null;
  ctl.lastPressedPanel = null; // the last panel pressed (Back falls back to it within 10 s)
  // the record button on a chat is push to talk on the button (input.micStep): the trigger that went down on it holds
  // the recording, its release (wherever the beam is), a lost controller or the session's end stops it; no toggle anywhere
  ctl.mic = input.micCreate();
  ctl.micStopAt = 0;
  ctl.ptt = createDictation(ctl.dictation, {
    now: () => Date.now(),
    onText: (text, why) => {
      handleVoiceText(ctl, text, why);
      if (ctl.mic.state !== 'idle' && !ctl.ptt.held)
        micFeed(ctl, { t: ctl.mic.state === 'stopping' ? 'done' : 'error' }); // a failed start: idle at once
      refreshChatDraw(ctl);
    },
    onState: (st) => {
      if (st && st.busy !== undefined) refreshChatDraw(ctl);
    }, // "Transcribing…" on and off (a dock repaint only)
  });
  ctl.ROOM_NAME_REF = '#room-point-name'; // the push-to-talk target of a room point's name (never an agent ref)
  initWiring(ctl);
  // ---- boot the space -----------------------------------------------------------------------------------------
  try {
    if (typeof ctl.scene.setSide === 'function') ctl.scene.setSide(ctl.side);
  } catch {
    /* ignore */
  }
  try {
    if (typeof ctl.scene.setGlass === 'function') ctl.scene.setGlass(ctl.glass);
  } catch {
    /* ignore */
  }
  if (ctl.reduced) {
    try {
      if (ctl.scene.bodies) ctl.scene.bodies.setReduced(true);
    } catch {
      /* ignore */
    }
  }
  if (ctl.listing && ctl.listing.room && !ctl.listing.travel) await attachRoomsNow(ctl);
  applyLayoutToScene(ctl);
  redraw(ctl);
  pruneAtLoad(ctl);
  bindPreview(ctl);
  bindKeys(ctl);
  if (ctl.mode !== 'preview') {
    if (typeof ctl.scene.addRays === 'function') ctl.scene.addRays();
    setupControllers(ctl);
  }
  // restore open chat panels saved in the active layout
  ctl.rlBoot = effectiveLayout(ctl);
  ctl.savedChats = (Array.isArray(ctl.rlBoot.panels) ? ctl.rlBoot.panels : []).filter(
    (p) => p && p.type === 'chat',
  );
  for (const p of ctl.savedChats.slice(0, 4))
    openChatPanel(
      ctl,
      p.agent,
      p.place && Array.isArray(p.place.pos) ? p.place : fallbackPanelPlace(ctl),
      { focus: false },
    );
  ctl.restored = [...ctl.openChats.values()];
  if (ctl.restored.length) focusChat(ctl, ctl.restored[ctl.restored.length - 1]);
  if (typeof ctl.scene.onLite === 'function') {
    ctl.scene.onLite((on, why) => {
      ctl.dlog.add('perf', 'lite mode ' + (on ? 'on' : 'off') + ' (' + why + ')');
      if (ctl.menu) ctl.menu.draw();
    });
  }
  startMenu(ctl);
  decorateRoomMenu(ctl);
  startWrist(ctl);
  if (ctl.reduced) {
    try {
      if (typeof ctl.scene.setReducedMotion === 'function') ctl.scene.setReducedMotion(true);
    } catch {
      /* ignore */
    }
  }
  startStream(ctl);
  syncWatch(ctl);
  frameLoop(ctl);
  ctl.cleanups.push(ctl.unDebugUi);
  if (ctl.hasDom && typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('pagehide', bound(ctl, onUnload));
    window.addEventListener('beforeunload', bound(ctl, onUnload));
    ctl.cleanups.push(() => {
      window.removeEventListener('pagehide', bound(ctl, onUnload));
      window.removeEventListener('beforeunload', bound(ctl, onUnload));
    });
  }
  if (ctl.xrSession && typeof ctl.xrSession.addEventListener === 'function') {
    ctl.xrSession.addEventListener('end', bound(ctl, onUnload));
    ctl.cleanups.push(() => {
      try {
        ctl.xrSession.removeEventListener('end', bound(ctl, onUnload));
      } catch {
        /* gone */
      }
    });
  }
  return controllerApi(ctl);
}
