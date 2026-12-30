import {
  cluesDirty,
  teachBack,
  teachCancel,
  teachNone,
  teachReassign,
  teachSkip,
  teachStart,
  teachState,
} from './buttons.js';
import { capStartNow, capStopNow } from './capture.js';
import { chatClosed, refChanged, toast, togglePtt } from './chats.js';
import {
  bare10,
  closeDebugPanels,
  debugView,
  learnBtn,
  openTuning,
  resetBtn,
  runProbeNow,
  sendReport,
  setTuning,
  showDebugTab,
} from './debug.js';
import { ctrlOf, haptic, hapticDiag, hapticTestFor } from './hold.js';
import { panelObjOf, spawnClear, spawnWrap } from './panelgrab.js';
import { openMovesets, recMark, recToggle, shotToggle } from './record.js';
import { layoutOp } from './save.js';
import { restoreSize } from './size.js';
import { sessionSources } from './sources.js';
import { rotY } from './start.js';
import { homeObj, homeYaw, localHead } from './view.js';
import { zoomAttach } from './zoom.js';
import * as xrready from '../grab/ready.js';
import * as xrspring from '../grab/spring.js';
import { createHaptics } from '../input/haptic.js';
import { createSourceStats } from '../kernel/diag.js';
import { localToWorld } from '../math/geom.js';
import { DEBUG_TABS } from '../menu/debug.js';
import { actionContext } from '../kinds/actions.js';
import { setActionContext } from '../kinds/modes.js';
import { roomState } from '../rooms/prompt.js';
import { setLive } from '../tuning/tune.js';
import * as btncap from '../ui/btncap.js';
import { UIFB, createFeedback, webAudio } from '../ui/feedback.js';
import { createSlides } from '../ui/slide.js';
import * as theme from '../ui/theme.js';

export function initWiring(ctl) {
  ctl.ctx = {
    scene: ctl.scene,
    api: ctl.api,
    store: ctl.store,
    toast: (text) => toast(ctl, text),
    // for the buttons of other plugins (xr.actions)
    log: (text) => ctl.dlog.add('action', String(text)),
    openPanel: (kind) => {
      if (!DEBUG_TABS.includes(kind)) return false;
      showDebugTab(ctl, kind);
      return true;
    },
    mode: ctl.mode,
    now: () => Date.now(),
    get ro() {
      return ctl.ro;
    },
    get voiceOn() {
      return ctl.voiceOn;
    },
    get online() {
      return ctl.online;
    },
    isOnline: () => ctl.online,
    layout: () => ctl.layout,
    layoutOp: (op) => layoutOp(ctl, op),
    head: () => localHead(ctl),
    registerPanel: (obj, kind) => {
      if (obj && obj.panel) {
        ctl.extraPanels.set(obj.panel.id, { kind, obj });
        restoreSize(ctl, obj.panel.id);
        zoomAttach(ctl, obj, obj.panel.id);
        spawnWrap(ctl, obj);
        spawnClear(ctl, obj.panel.id);
      }
    },
    unregisterPanel: (id) => {
      ctl.extraPanels.delete(id);
    },
    chatClosed: (chat) => chatClosed(ctl, chat),
    refChanged: (chat) => refChanged(ctl, chat),
    togglePtt: (ref) => togglePtt(ctl, ref),
    isFocused: (chat) => !!(chat && chat.focused),
    isVoiceHeld: () => ctl.ptt.held,
    voiceBusy: (ref) => !!(ctl.ptt.busy && ctl.ptt.busyTarget === ref),
    side: () => ctl.side,
    glass: () => ctl.glass,
    aim: () => ctl.aim,
    wristHand: () => ctl.wristHand,
    voiceTarget: () => ctl.ptt.target,
    notice: () => ctl.inputNotice,
    debugOn: () => !!(ctl.debugPanel && !ctl.debugPanel.closed),
    menuRoom: () => {
      const rm = ctl.rooms && typeof ctl.rooms.room === 'function' ? ctl.rooms.room() : null;
      const st = ctl.rooms && typeof ctl.rooms.status === 'function' ? ctl.rooms.status() : null;
      const rs = roomState(rm || (ctl.listing && ctl.listing.room) || null, st && st.code);
      return { label: rs.label, accent: !!rs.accent };
    },
    bare10: () => bare10(ctl),
    reducedMotion: () => !!ctl.reduced,
    lite: () => (typeof ctl.scene.isLite === 'function' ? ctl.scene.isLite() : false),
    agentLook: (ref) => {
      const a =
        ctl.model && Array.isArray(ctl.model.agents)
          ? ctl.model.agents.find((x) => x.id === ref)
          : null;
      return a ? { colour: a.hostColour, kind: a.kind, state: a.state } : null;
    },
    debugClosed: () => {
      ctl.debugPanel = null;
      ctl.tuningPanel = null;
      ctl.movesetsPanel = null;
      ctl.shotsPanel = null;
      ctl.toolsPanel = null;
      if (ctl.menu) ctl.menu.draw();
    },
    debugView: (name, host) => debugView(ctl, name, host),
    sendReport: () => sendReport(ctl),
    reportState: () => ({ ...ctl.reportSt }),
    // Debug > Tools
    hapticLine: () => {
      try {
        return ctl.hx.line();
      } catch {
        return '';
      }
    },
    hapticWhy: () => ctl.hapDiagLine || (ctl.xrSession ? ctl.hapSrcSig : ''),
    hapticDiag: (hand) => hapticDiag(ctl, hand),
    hapticTest: (hand, how) => hapticTestFor(ctl, hand, how),
    buttonsLog: () => ctl.btnEdges.slice(-6),
    learn: (action) => learnBtn(ctl, action),
    learnState: () => ({ armed: ctl.btnArmed, learned: ctl.btns.learned(), note: ctl.btnNote }),
    teachState: () => teachState(ctl),
    teachStart: () => teachStart(ctl),
    teachCancel: () => teachCancel(ctl),
    teachSkip: () => teachSkip(ctl),
    teachNone: () => teachNone(ctl),
    teachBack: () => teachBack(ctl),
    teachReassign: () => teachReassign(ctl),
    resetButtons: () => resetBtn(ctl),
    probes: () => (typeof ctl.probesFn === 'function' ? ctl.probesFn() : []),
    runProbe: (id, value) => runProbeNow(ctl, id, value),
    captureState: () => ({
      on: ctl.capSt.on,
      text: btncap.capText(ctl.capSt, Date.now()),
      last: ctl.capSt.lines.length ? ctl.capSt.lines[ctl.capSt.lines.length - 1] : '',
      why: ctl.capSt.why,
    }),
    captureToggle: () => (ctl.capSt.on ? capStopNow(ctl, 'tools button') : capStartNow(ctl)),
    // Debug > Tools > Clue positions (values are ordinary per-device Tuning values `cp.*`)
    cpValues: () => ctl.tuning.values,
    cpLive: (key, v) => {
      setLive(key, v);
    },
    cpCommit: (values, key) => {
      setTuning(ctl, values, key);
    },
    cpShowAll: (on) => {
      ctl.cpShowAll = !!on;
      cluesDirty(ctl);
    },
    cpLog: (text) => {
      const n = Math.ceil(text.length / 130) || 1;
      for (let i = 0; i < n; i++)
        ctl.dlog.add(
          'tuning',
          'clue positions ' + (i + 1) + '/' + n + ' ' + text.slice(i * 130, (i + 1) * 130),
        );
    },
    report: () => sendReport(ctl),
    openTuning: () => openTuning(ctl),
    recState: () => ({
      active: ctl.rec.active,
      elapsed: ctl.rec.elapsed,
      count: ctl.recStore.sets.length,
    }),
    recToggle: () => recToggle(ctl),
    recMark: () => recMark(ctl),
    openMovesets: () => openMovesets(ctl),
    // a tab of the Debug panel (the one panel swaps its page; it opens on that tab when closed)
    showTab: (name) => showDebugTab(ctl, name),
    shotState: () => ({ left: ctl.shotBusy ? 0 : ctl.shotLeft, count: ctl.shotStore.sets.length }),
    shotToggle: () => shotToggle(ctl),
  };
  setActionContext(() => actionContext(ctl.ctx));
  // a carried chat or menu moves its real window (only the mesh: its stored place changes on the drop, so a
  // cancelled carry goes back); its orientation is kept while carried and it turns to face the user on the drop (a tween)
  ctl.panelCarry = {}; // hand -> panel id carried by a ray grab
  ctl.panelGrabs = {}; // hand -> {id, st, place0, w0, stickAt}
  ctl.lockHint = null;
  ctl.lockHintSig = '';
  // the end of a one-hand grab: the panel stays exactly where it is drawn (saved so; no clamp, no turn, no tween)
  // ---- the menu and the other UI panels stay where the user put them in the room ----------------------------------
  // A drop / resize end saves the panel's place in ROOM coordinates (rooms.savePlace: only an aligned room with pin.ui on); after an
  // Align every panel not moved in this session is restored there (rooms.uiPlace). No room selected: nothing here runs.
  ctl.movedThisSession = new Set();
  ctl.roomMath = null;
  // what each hand carries (agent / project): the real one is hidden (scene.setCarried), the ghost is drawn as itself
  ctl.carried = {}; // hand -> {kind, id}
  ctl.ghostAt = {}; // hand -> [{p, t}] the carried ghost's recent local positions
  // after a drop inside a group the OTHER agents and heads are relaxed apart (grab/relax.js: pinned = the dropped one and
  // whatever another hand holds); the result goes out as offsets in a short settle (settleSteps writes over settleMs)
  ctl.relaxTimers = new Set();
  // ---- while a hand carries an agent / project ghost inside its group, every other item of the group is a damped spring
  // around its place (grab/spring.js): it gets out of the way and bounces back. After the drop the field settles critically damped while the
  // relaxation writes the new places once. The displacement is the scene's external disp (model-local: the body rotates and breathes it).
  ctl.springSt = xrspring.create();
  ctl.springGid = null;
  ctl.springItems = [];
  ctl.springKeys = new Set();
  ctl.ambHeld = new Set();
  // ---- hands: samples, haptics, spins, transcript grabs, carried panels
  ctl.samples = {}; // hand -> [{t, p, d}] local positions and pointing directions of the last 250 ms
  ctl.spins = {}; // hand -> {gid, dir}
  ctl.scrollGrabs = {}; // hand -> {panel}
  ctl.facings = {}; // hand -> {id, yaw, pitch, rot0}
  ctl.flickAt = {}; // hand -> last flick time (cooldown)
  // A group moved by a hand is the REAL sphere: its body is held where the hand puts it (no wireframe stand-in);
  // its positions are traced so a release throws it with its own velocity; let go it flies free and its landing place is saved.
  ctl.bodyDrags = {}; // hand -> {kind, id} a body held by a ray drag
  ctl.objTraces = {}; // hand -> [{t, p}] the held object's positions
  ctl.handTraces = {}; // hand -> [{t, p}] the grab point's positions (the grip: a release takes ITS velocity)
  // ---- the grab jitter hook. Every one-hand sphere hold measures the object's frame-to-frame motion in the frame of
  // the REAL grip pose; a line every JITTER.logMs while held and one on release; the last four go into the probe (grabLine).
  ctl.jit = {}; // hand -> {st, at, kind, id}
  ctl.jitLines = [];
  ctl.lastJit = {}; // hand -> the last non-empty summary (the test hook reads it after a window reset or a release)
  ctl.holdFl = {}; // hand -> holdFlick state
  ctl.velFrom = {}; // hand -> 'hand' | 'object': where the last release velocity came from
  // the far region a throw lands in: the far shell's distance from the person, centred on the spheres OUTSIDE the user
  // space now (the thrown one left out); none: the shell about the head
  ctl.lastRegion = null;
  // every pulse goes through input/haptic.js (methods per controller, fallback by handedness, minMs / minV, limiter)
  ctl.hx = createHaptics({
    padOf: (hand) => {
      const c = ctrlOf(ctl, hand);
      try {
        const src = c && c.inputSource;
        if (!src) return null;
        const list = sessionSources(ctl);
        if (ctl.xrSession && list.length && !list.includes(src)) return null;
        return src.gamepad || null;
      } catch {
        return null;
      }
    },
    sources: () => sessionSources(ctl),
    navPads: () =>
      typeof navigator !== 'undefined' && navigator.getGamepads
        ? Array.from(navigator.getGamepads()).filter(Boolean)
        : [],
    log: (kind, line) => {
      try {
        ctl.dlog.add(kind, line);
      } catch {
        /* no log */
      }
    },
  });
  // facts per input source whenever the session's sources change (session start included) and the verbose test
  ctl.hapSrcSig = '';
  ctl.hapDiagLine = '';
  ctl.hapDiagBusy = false;
  ctl.flyHand = new Map(); // kind:id -> {hand, at}: who threw / pulled it, for the landing pulse
  // the panels' feel. Pulses go to the hand that acted; the Tuning page "Feel" (UIFB) switches them, the sound is off by default.
  ctl.feedback = createFeedback({
    haptic: (hand, v, ms) => haptic(ctl, hand, v, ms),
    audio: (snd) => {
      try {
        (ctl.feedback.audio || (ctl.feedback.audio = webAudio()))(snd);
      } catch {
        /* no audio */
      }
    },
    prefs: UIFB,
  });
  ctl.fbHover = {}; // hand -> the panel button its ray last lit (a pulse per NEW control, not per frame)
  // the dropped window's way to its new place: 280 ms, eased (none under reduced motion)
  ctl.panelTweens = new Map(); // panel id -> {panel, from, to, t0, dur}
  // ---- near grab and two-hand pinch-zoom
  ctl.nearTargets = {}; // hand -> {kind, id} the hand touches now
  ctl.nearGrabs = {}; // hand -> {kind, id, off, from, to, lastRot}
  ctl.nearLockKey = {}; // hand -> 'kind:id' of the near target that glows ('' none)
  ctl.grabTraces = {}; // hand -> [{why, pose, pos}] the rigid grab's frames (the test hook grabTrace)
  ctl.pinchSt = null; // {gid, hands: [a, b], st}
  ctl.fadedSet = new Set();
  ctl.fadeFrame = 0;
  // mode isolation. In a room mode (any id of xr.modes) the fleet and the chats are hidden and untargetable;
  // the scene hides them every frame (setIsolation), this part ends the holds on entry and keeps the hands off them.
  ctl.isoMode = 'none';
  ctl.isoIds = new Set();
  // ---- the controller TIP (the room-calibration tip: ray origin + room.tipFwd, a pure hand's fingertip) picks the nearest
  // agent / project by distance to its drawn surface; inside wins, ties go to the smaller one (grab/tip.js). One candidate list per frame.
  ctl.candFrame = -1;
  ctl.candList = null;
  ctl.tipPos = {}; // hand -> the tip's local position this frame (the test hook)
  // ---- swimming inside an expanded sphere. A stroke grip (key 'in:G') grabs the world: the sphere centre follows the mean
  // displacement of the held hands (grab/swim.js), the last hand's release glides it to a stop and saves the place like the walk's end.
  // Two grips pressed together (<= swim.simulMs, both hands slow) still zoom (maybePinch, unchanged); everything else is a stroke.
  ctl.swim = null; // {gid, st, centre, src: {hand: pose source}, pressAt: {hand: t}, wallAt}
  // ---- the double-grip immersion. A grip on a sphere in the user space (or on the empty inside of an expanded sphere the
  // head is in) is held back until it moves more than IMM.stillM or lasts IMM.pendMs; let go before that it is a TAP, and a second
  // press within IMM.dblGripMs of the tap on the same target is the toggle: expand to the immersive size / shrink to the saved small one.
  ctl.imTaps = {}; // hand -> grab/immerse.js tap state
  ctl.imPend = {}; // hand -> {ctrl, key, rest}: the press that waits
  ctl.imAnim = null; // {a, gid, pulled}: the ease in flight
  // ---- per-panel content zoom (ui/zoom.js) -------------------------------------------------------------------------------
  // While BOTH grips hold the same panel (the two-hand resize), the stick forward / back zooms its content: the page is laid out in
  // LW / zoom units and painted zoom times larger, the mesh keeps its size. The zoom of a panel is the context its builders run in
  // (zoomAttach wraps the owner's draw), is remembered per panel id on this device (prefs.panelZ) and reset by a stick click.
  ctl.panelZ = new Map(); // id -> zoom (absent = 1)
  ctl.zoomSector = {}; // hand -> the stick sector of the gesture
  ctl.zoomWarned = null;
  // the zoom a panel is DRAWN at (paced: zoom.paceStep); zoomOf is the wanted one (toast, memory)
  ctl.zApplied = new Map();
  ctl.zPace = new Map();
  ctl.zStats = { applies: 0, deferred: 0, previews: 0, commits: 0 };
  ctl.zoomWins = []; // active zoom gesture / 1 s post-commit frame measurements
  // ---- two hands resize a chat panel or the menu: a similarity solve, the grabbed points stay under the grips
  ctl.panelRs = null; // {id, kind: 'chat'|'menu', hands: [a, b], st, last, limit}
  // ---- gravity gloves: a cone highlights, the grip locks and carries, a flick pulls / sends home, the rest flies free
  ctl.gravTargets = {}; // hand -> {kind, id} highlighted
  ctl.gravHolds = {}; // hand -> {kind, id, carry, body, fl}
  ctl.gravCands = null;
  ctl.gravCandsFrame = -1;
  ctl.lastGrav = {};
  // ---- the Alyx mode: Gravity's cone, but the object stays put while the grip is held and the RELEASE decides
  ctl.alyxHolds = {}; // hand -> {kind, id, pos0, start: {p, d}, dist, body}
  ctl.lastAlyx = {};
  // the force vector of each group held by a grip in Alyx / Gravity: what the release would do now, from its centre
  ctl.arrowNow = {};
  ctl.sphereAx = {}; // hand -> the stick sector state of a held sphere (input/stickaxis.js sphereStick)
  ctl.stickFacing = {}; // gid -> the yaw (radians) the stick turned a sphere by, saved with its place at the landing
  ctl.stickOwners = {}; // hand -> the last owner (for the log line)
  ctl.stickLogAt = {}; // hand -> when the last stick line was written
  // a slider bar of a panel takes the trigger as a drag along the bar (one call at the release, ui/slide.js)
  ctl.slides = createSlides({
    objOf: (id) => {
      const po = panelObjOf(ctl, id);
      return po && po.ex ? po.ex : null;
    },
    hoverOf: (hand) => (ctl.inputSt.hover && ctl.inputSt.hover[hand]) || null,
    rayOf: (hand) => ctl.lastRay[hand] || null,
    panelPoint: (id, ray) =>
      ray && Array.isArray(ray.origin) && Array.isArray(ray.dir)
        ? ctl.scene.panelPoint(
            id,
            localToWorld(ray.origin, homeObj(ctl)),
            rotY(ray.dir, homeYaw(ctl)),
          )
        : null,
    onDetent: (hand) => ctl.feedback.emit({ t: 'detent', hand }),
  });
  ctl.grabTs = {}; // hand -> the grip's target now (input/rules.js grabTarget; the test hook)
  ctl.rayAgents = {}; // hand -> the targetable agent its ray is on (its grab padding counts)
  ctl.rayProjects = {}; // hand -> the project its ray is on (its grab padding counts)
  ctl.lastInputsKey = null;
  ctl.srcStats = createSourceStats();
  // the hand binder. A slot's source is the one its own 'connected' event gave (three.js puts a reconnected
  // source in the first free slot, so inputSources[i] is not slot i: an earlier fallback bound slot i to inputSources[i] and
  // could give a slot the other hand's source, its buttons, haptics and label). Hands come from input/bind.js (handedness, sticky by
  // source, else by position); a slot's samples are dropped only when its hand or its source really changes.
  ctl.bindSticky = new Map();
  ctl.bindTrust = new Map();
  ctl.bindWhy = [];
  ctl.lastBindKey = null;
  ctl.lastBindLine = '';
  ctl.bindLogUntil = 0;
  ctl.bindLogAt = 0;
  // the Exit pill's slot is the live slot whose source's OWN handedness is the stored hand (bind.wristSlot); fallback
  // labels never count; none: the pill waits in the view spot
  ctl.lastWristSlot = undefined;
  ctl.wristHoldSt = { slot: null, lostAt: null, everLost: false };
  ctl.wristSrc = null; // the source the pill's slot had when it was last found (a hold never follows another source)
  ctl.STICK_DEAD = 0.2;
  // ---- both controllers raised (pointing within WORLDROT.upDeg of straight up), both grips pressed on nothing: the
  // world of groups turns about the vertical through the user with the line between the hands. Every group sphere and pulled object is
  // held on its turned place while the grips are held; on release each is let go still, so it settles there and its place is saved
  // (the landing path); the agent side turns by the same angle. Panels and rooms do not move.
  ctl.worldRot = null;
  // an error in one part of the frame is logged with its part (once a second per part, with a count) and the other parts run
  ctl.frameErrs = {};
  // every consumer of the frame (and of the pad) runs in its own guard: one that throws is logged by name (frameError) and
  // never skips the others. `faults` is the test hook (__xr.fault(part)): a named part throws, as a broken consumer would on a headset.
  ctl.faults = new Set();
  // Debug > Log 'pad L: axes [...] buttons [...]' at most every 2 s while the pad changed (values to 2 decimals, * = pressed);
  // also when a slot has no source / no gamepad, or its source is no longer in the session's list (a stale XRInputSource is never updated)
  ctl.PAD_LOG_MS = 2000;
  ctl.staleRefreshAt = 0;
  ctl.pollFrame = 0;
  // ---- recenter, menu, frame loop, unload --------------------------------------------------------------------------
  ctl.menu = null;
  ctl.debugPanel = null;
  ctl.inputNotice = null;
  ctl.startedAt = Date.now();
  ctl.frames = 0;
  ctl.viewSet = ctl.mode === 'preview';
  ctl.lastTick = 0;
  ctl.lastSlow = 0;
  ctl.lastDebug = 0;
  ctl.lastPressRoll = 0;
  ctl.menuGest = null;
  ctl.disposedCtl = false;
  theme.debugUi.set(!!ctl.pref0.debugUi);
  ctl.unDebugUi = theme.debugUi.subscribe((on) => {
    try {
      if (ctl.prefs && typeof ctl.prefs.set === 'function') ctl.prefs.set({ debugUi: !!on });
    } catch {
      /* no storage */
    }
    if (!on) closeDebugPanels(ctl);
    if (ctl.menu) {
      try {
        ctl.menu.draw();
      } catch {
        /* ignore */
      }
    }
  });
  // Debug > Bare 10 s: the scene hidden but the rays and the wrist pill, for ten seconds; the perf windows of that span are logged
  ctl.bareTimer = null;
  // ONE small two-button prompt per launch over the wrist Exit pill: [Align now] [Later]. It is shown for every
  // selected room, aligned or not (the text carries the stored residual and age), never in a wizard or room mode, closes by itself when an
  // alignment starts by other means, and is an ordinary small panel (only rays that point at it, no stick or menu gesture is read).
  ctl.roomPromptPanel = null;
  ctl.roomPromptLater = false;
  ctl.roomPromptDone = false;
  ctl.noRoom = null;
  ctl.roomBusy = false;
  ctl.TEST_ROOM = 'Test room';
  // The wrist Exit pill: always there, on the left hand (or low left in the view), one press ends the session.
  ctl.wristPill = null;
  // is the Alyx flick ready (aim, model, bound live hands with samples, a steady frame rate)? One log line
  // the first time all hold after the start or after switching to Alyx, naming what was missing and for how long
  ctl.frameDts = [];
  ctl.readyTr = xrready.createTracker();
  ctl.readyLast = null;
  // which grab path is active (grab.legacy), logged at session start and when it changes (checked once a second)
  ctl.lastGrabPath = null;
  ctl.lastPathAt = 0;
}
