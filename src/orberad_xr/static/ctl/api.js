import { agentOpen, controllerRay, groupNear, objPosOf, pickRay } from './aim.js';
import { teachState } from './buttons.js';
import { capStartNow, capStopNow, capTickNow } from './capture.js';
import { chatByRef, focusChat, focusedChat, handleVoiceText, pressPanel } from './chats.js';
import { debugInfo, hitAt, learnBtn, modelPosFor, panelsHook, resetBtn } from './debug.js';
import { handIdleNow } from './drop.js';
import { dispose, resume } from './frame.js';
import { feed, stickOwner } from './fx.js';
import { farRegionNow, hapticTestFor } from './hold.js';
import { backAction, previewLook } from './keys.js';
import { panelObjOf, panelPose, spawnClear } from './panelgrab.js';
import { immInside } from './pinch.js';
import { recMark, recToggle, shotToggle } from './record.js';
import { roomHooks } from './roomwire.js';
import { bodyOf, layoutOp, pull, pulledRaw, setAim, setGlass, setSide, unpull } from './save.js';
import { fin3, rotY } from './start.js';
import { headState, homeObj, homeYaw, localHead, redraw } from './view.js';
import { setPanelZoom, zoomOf } from './zoom.js';
import * as xrspace from '../fleet/space.js';
import * as fold from '../grab/fold.js';
import * as xrgrab from '../grab/grab.js';
import * as xrjitter from '../grab/jitter.js';
import * as xrswim from '../grab/swim.js';
import * as xrrec from '../input/rec.js';
import { bound } from '../kernel/bound.js';
import { localToWorld } from '../math/geom.js';
import * as xrshot from '../scene/shot.js';
import { TUNE, valueOf } from '../tuning/tune.js';
import * as btncap from '../ui/btncap.js';
import * as spawn from '../ui/spawn.js';

export function controllerApi(ctl) {
  return {
    ready: true,
    mode: ctl.mode,
    ro: ctl.ro,
    resume: (info) => resume(ctl, info),
    visLine: () => (ctl.vis ? ctl.vis.line() : null),
    bindLine: () => ctl.lastBindLine,
    model: () => {
      if (!ctl.model) redraw(ctl);
      const m = ctl.model || { groups: [], agents: [] };
      return {
        groups: (m.groups || []).map((g) => ({
          id: g.id,
          name: g.name,
          count: g.count,
          pos: g.place.pos,
          r: g.r,
          focus: !!g.focus,
          scale: g.scale || 1,
          bead: !!g.bead,
        })),
        agents: (m.agents || []).map((a) => ({
          id: a.id,
          state: a.state,
          gid: a.gid,
          pos: a.pos,
          r: a.r,
          master: !!a.master,
          pid: a.pid,
          shape: a.shape,
          layer: a.layer,
        })),
        projects: (m.projects || []).map((p) => ({
          id: p.id,
          gid: p.gid,
          pos: p.pos,
          master: p.master,
          members: p.members.slice(),
          collapsed: !!p.collapsed,
          folded: p.folded || 0,
        })),
        side: m.side,
      };
    },
    ev: (e) => feed(ctl, e),
    isolation: () => ({
      mode: ctl.isoMode,
      fleet: ctl.isoMode !== 'none',
      panels: [...ctl.isoIds],
      scene: typeof ctl.scene.isolation === 'function' ? ctl.scene.isolation() : null,
      info: typeof ctl.scene.isolationInfo === 'function' ? ctl.scene.isolationInfo() : null,
    }),
    hitAt: (kind, id) => hitAt(ctl, kind, id),
    screenOf: (id) => {
      if (!ctl.model) redraw(ctl);
      let pos = null;
      if (ctl.model.agents && ctl.model.agents.some((a) => a.id === id))
        pos = modelPosFor(ctl, 'agent', id);
      else if (ctl.model.groups && ctl.model.groups.some((g) => g.id === id))
        pos = modelPosFor(ctl, 'group', id);
      else if (ctl.model.projects && ctl.model.projects.some((p) => p.id === id))
        pos = modelPosFor(ctl, 'project', id);
      if (!pos) return { x: 0, y: 0 };
      try {
        const wp = localToWorld(pos, homeObj(ctl));
        const s = ctl.scene.screenOf(wp);
        return { x: s.x, y: s.y };
      } catch {
        return { x: 0, y: 0 };
      }
    },
    panels: () => panelsHook(ctl),
    press: (panelId, button) => {
      pressPanel(ctl, panelId, button);
    },
    feedback: (ev) => ctl.feedback.emit(ev), // panel owners emit arm / confirm / refuse / detent
    feedbackStats: () => ctl.feedback.stats(),
    hapticStats: () => ctl.hx.stats(), // the pulses sent (name, hand, how), for e2e
    hapticLine: () => {
      try {
        return String(ctl.hx.line() || '').slice(0, 600);
      } catch {
        return '';
      }
    },
    hapticTest: (hand, how) => hapticTestFor(ctl, hand, how), // Debug button hook
    buttonsLine: () => {
      const s0 = ctl.btnEdges.slice(-10).join(' | ');
      return s0.length > 600 ? s0.slice(s0.length - 600) : s0;
    },
    buttonsLog: () => ctl.btnEdges.slice(-6),
    learnButtons: (action) => learnBtn(ctl, action),
    // the capture (report field `capture`, e2e hooks)
    captureLine: () => btncap.capReport(ctl.capSt),
    capture: {
      start: () => capStartNow(ctl),
      stop: (why) => capStopNow(ctl, why || 'hook'),
      on: () => ctl.capSt.on,
      lines: () => ctl.capSt.lines.slice(),
      text: () => btncap.capText(ctl.capSt, Date.now()),
      expire: () => {
        if (ctl.capSt.on) {
          ctl.capSt = { ...ctl.capSt, until: Date.now() - 1 };
          capTickNow(ctl);
        }
        return !ctl.capSt.on;
      },
      panel: () => (ctl.capPanel && !ctl.capPanel.closed ? ctl.capPanel.id : null),
    },
    resetButtons: () => resetBtn(ctl),
    teachState: () => teachState(ctl),
    clues: () =>
      ctl.cluesLayer
        ? ctl.cluesLayer.stats()
        : ctl.cluesList.map((c) => ({ ...c, visible: false, alpha: 0 })),
    backAction: (hand) => backAction(ctl, hand),
    voiceText: (text) => {
      const t = String(text ?? '').trim();
      if (!t) return;
      const active = ctl.ptt.held ? ctl.ptt.target : ctl.pttHeldRef;
      const chat = (active && chatByRef(ctl, active)) || focusedChat(ctl);
      if (chat) {
        chat.appendDraft(t);
        focusChat(ctl, chat);
      }
    },
    layout: () => ctl.layout,
    dispose: bound(ctl, dispose),
    view: () => ctl.view,
    rays: () => (typeof ctl.scene.slots === 'function' ? ctl.scene.slots() : []),
    menu: () => ctl.menu,
    pending: () => ctl.pending.length,
    stats: () => (typeof ctl.scene.stats === 'function' ? ctl.scene.stats() : {}),
    toasts: () => ctl.toasts.filter((t) => t.until > Date.now()).map((t) => t.text),
    toastLog: () => ctl.toastLog.slice(),
    prefs: () => (ctl.prefs && typeof ctl.prefs.get === 'function' ? ctl.prefs.get() || {} : {}),
    paints: () => ({
      panels: typeof ctl.scene.panelStats === 'function' ? ctl.scene.panelStats() : [],
      atlas: typeof ctl.scene.atlasPaints === 'function' ? ctl.scene.atlasPaints() : 0,
      updates: typeof ctl.scene.updates === 'function' ? ctl.scene.updates() : 0,
    }),
    beam: (i) => (typeof ctl.scene.beamInfo === 'function' ? ctl.scene.beamInfo(i) : null),
    pickRayOf: (i) => {
      const c = ctl.xrControllers[i];
      return c ? controllerRay(ctl, c) : null;
    },
    wrist: () => {
      const w = ctl.extraPanels.get('xr-exit');
      if (!w) return null;
      const p = w.obj.panel.mesh.position;
      return {
        pos: [p.x, p.y, p.z],
        attached: !!w.obj.panel.attached,
        visible: w.obj.panel.mesh.visible !== false,
        mode: w.obj.panel.mode || null,
      };
    },
    debugInfo: () => debugInfo(ctl),
    reduced: () => ctl.reduced,
    build: ctl.build,
    lookAt: (pos, dist, from) => previewLook(ctl, pos, dist, from),
    pickAt: (origin, dir) => {
      // a ray in local (space) coordinates through the real picker
      const o = localToWorld(origin, homeObj(ctl)),
        d = rotY(dir, homeYaw(ctl));
      return pickRay(ctl, { origin: o, dir: d }).hit;
    },
    // hooks for the tests and the debug panel
    side: () => ctl.side,
    setSide: (key) =>
      xrspace.SIDE_PRESETS[key]
        ? setSide(ctl, xrspace.SIDE_PRESETS[key], key)
        : setSide(ctl, key, 'hook'),
    pulled: () => ({ ...pulledRaw(ctl) }),
    pullRef: (kind, id) => pull(ctl, kind, id, 'hook'),
    // let a body go free with velocity v (the test's throw), as a release does
    throwRef: (kind, id, v) => {
      if (!ctl.scene.bodies || !fin3(v)) return null;
      const b = bodyOf(ctl, kind, id);
      if (!b) return null;
      ctl.scene.bodies.hold(kind, id, b.pos.slice());
      ctl.scene.bodies.hold(kind, id, null);
      const region = kind === 'group' ? farRegionNow(ctl, id) : null;
      const how =
        typeof ctl.scene.bodies.release === 'function'
          ? ctl.scene.bodies.release(kind, id, v, { ray: false, near: false, region })
          : null;
      ctl.lastRegion = region;
      return how;
    },
    grabLine: () => ctl.jitLines.join('; '),
    tipLine: () =>
      ctl.rooms && typeof ctl.rooms.tipLine === 'function' ? ctl.rooms.tipLine() : '',
    jitter: (hand) => {
      const cur = ctl.jit[hand] ? xrjitter.jitterSummary(ctl.jit[hand].st) : null;
      return cur && cur.n >= 10 ? cur : ctl.lastJit[hand] || cur;
    },
    wristSlot: () => (ctl.lastWristSlot === undefined ? null : ctl.lastWristSlot),
    pull: (kind, id) => pull(ctl, kind, id, 'hook'),
    unpull: (kind, id) => unpull(ctl, kind, id, 'hook'),
    body: (kind, id) => bodyOf(ctl, kind, id),
    bodies: () => (ctl.scene.bodies ? ctl.scene.bodies.list() : []),
    glass: () => (typeof ctl.scene.glass === 'function' ? ctl.scene.glass() : null),
    setGlass: (v) => setGlass(ctl, v),
    readPixel: (x, y) =>
      typeof ctl.scene.readPixel === 'function' ? ctl.scene.readPixel(x, y) : null,
    readPixels: (pts) =>
      typeof ctl.scene.readPixels === 'function' ? ctl.scene.readPixels(pts) : null,
    zorder: (on) => (typeof ctl.scene.zorder === 'function' ? ctl.scene.zorder(on) : null),
    fleetShow: (part, on) =>
      typeof ctl.scene.fleetShow === 'function' ? ctl.scene.fleetShow(part, on) : null,
    zorderState: () =>
      typeof ctl.scene.zorderState === 'function' ? ctl.scene.zorderState() : null,
    gaps: () => ctl.watchdog.gaps(),
    frameTimes: () => (typeof ctl.scene.frameTimes === 'function' ? ctl.scene.frameTimes() : []),
    panelLost: (id) => {
      const o = panelObjOf(ctl, id);
      return o && o.panel && typeof o.panel.lostInfo === 'function' ? o.panel.lostInfo() : null;
    },
    layoutAudit: (id) => {
      const f = globalThis.__xrPanelAudit;
      const m = typeof f === 'function' ? f() : null;
      return (m && m.get(id)) || [];
    },
    panelCanvases: (id) => {
      const o = panelObjOf(ctl, id);
      return o && o.panel && typeof o.panel.canvases === 'function' ? o.panel.canvases() : [];
    },
    chatSend: (id) => {
      const c = ctl.openChats.get(id);
      return c ? { ...c.sendSt } : null;
    },
    chatScroll: (id) => {
      const c = ctl.openChats.get(id);
      return c
        ? { ...c.sc, info: typeof c.panel.trInfo === 'function' ? c.panel.trInfo() : null }
        : null;
    },
    gripFrom: () =>
      ctl.xrControllers.map((c, i) => {
        try {
          const gp = ctl.scene.gripPose ? ctl.scene.gripPose(i) : null;
          return gp ? gp.from : null;
        } catch {
          return null;
        }
      }), // the pose source per slot
    near: () => ({
      targets: { ...ctl.nearTargets },
      grabs: Object.fromEntries(
        Object.entries(ctl.nearGrabs).map(([h, g]) => [h, { kind: g.kind, id: g.id, to: g.to }]),
      ),
      pinch: ctl.pinchSt ? { gid: ctl.pinchSt.gid, last: ctl.pinchSt.last || null } : null,
      beamHidden: [0, 1].map((i) =>
        typeof ctl.scene.beamHiddenOf === 'function' ? ctl.scene.beamHiddenOf(i) : false,
      ),
    }),
    faded: () => [...ctl.fadedSet],
    placeOf: (gid) => {
      const l = ctl.layout || {};
      return (l.pulled && l.pulled[gid]) || (l.groups && l.groups[gid]) || null;
    }, // the saved place (pulled first)
    logTail: (n) => ctl.dlog.tail(n || 20),
    cands: () => (typeof ctl.scene.nearCandidates === 'function' ? ctl.scene.nearCandidates() : []), // the drawn item radii (capped), as the hand and ray hit them
    immerse: () => ({
      busy: !!ctl.imAnim,
      anim: ctl.imAnim ? { gid: ctl.imAnim.gid, dir: ctl.imAnim.a.dir } : null,
      pend: Object.keys(ctl.imPend),
      inside: immInside(ctl),
    }),
    voiceBusy: () => !!ctl.ptt.busy,
    // hooks: the swim state, the tip target, an item's displacement, the names shown, the glass level, the spring field, the fold
    swim: () =>
      ctl.swim
        ? {
            gid: ctl.swim.gid,
            held: xrswim.held(ctl.swim.st),
            gliding: !!ctl.swim.st.gliding,
            v: ctl.swim.st.v.slice(),
            centre: ctl.swim.centre.slice(),
          }
        : null,
    tip: (hand) => {
      const t = ctl.tipTargets[hand];
      return t
        ? {
            kind: t.kind,
            id: t.id,
            d: t.d,
            pos: ctl.tipPos[hand] ? ctl.tipPos[hand].slice() : null,
          }
        : null;
    },
    disp: (kind, id) => (ctl.scene.disp ? ctl.scene.disp.get(kind + ':' + id) : null),
    itemLocal: (kind, id) =>
      typeof ctl.scene.itemLocal === 'function' ? ctl.scene.itemLocal(kind, id) : null,
    labelsShown: () =>
      typeof ctl.scene.labelsShown === 'function'
        ? ctl.scene.labelsShown()
        : { agents: [], projects: [] },
    shellLevel: (gid) =>
      typeof ctl.scene.shellLevel === 'function' ? ctl.scene.shellLevel(gid) : 0,
    spring: () => ({
      keys: [...ctl.springKeys],
      awake: ctl.springSt.m.size > 0,
      gid: ctl.springGid,
    }),
    foldAnim: () =>
      ctl.foldAnim
        ? {
            pid: ctl.foldAnim.pid,
            dir: ctl.foldAnim.dir,
            t: Math.min(1, (Date.now() - ctl.foldAnim.anim.now) / Math.max(1, fold.FOLD.ms)),
          }
        : null,
    mic: () => ({ ...ctl.mic, held: !!ctl.ptt.held, target: ctl.ptt.target }),
    hover: () =>
      Object.fromEntries(
        Object.entries(ctl.inputSt.hover || {}).map(([h, x]) => [
          h,
          x
            ? {
                kind: x.kind,
                id: x.id,
                ...(x.agent ? { agent: x.agent } : {}),
                ...(x.project ? { project: x.project } : {}),
                ...(x.near ? { near: true } : {}),
              }
            : null,
        ]),
      ),
    selectedGroup: () => ctl.selectedGid,
    userSpace: (gid) => groupNear(ctl, gid),
    drawnAt: (kind, id) => {
      const q = objPosOf(ctl, kind, id);
      return q ? q.slice() : null;
    },
    agentOpen: (ref) => agentOpen(ctl, ref),
    stickOwner: (hand = 'left') => stickOwner(ctl, hand),
    farRegion: () =>
      ctl.lastRegion
        ? JSON.parse(JSON.stringify(ctl.lastRegion, (k, x) => (x === Infinity ? null : x)))
        : null,
    grabTarget: (hand) => {
      if (ctl.grabTs[hand]) return ctl.grabTs[hand];
      const n = ctl.nearTargets[hand];
      return n ? { kind: n.kind, id: n.id, via: 'near' } : null;
    },
    hands: () => ctl.xrControllers.map((c) => c.hand),
    // hooks: the Alyx readiness, what each hand carries, the menu's place, the rigid grabs' controller-frame offsets
    // (named alyxReady, not ready: window.__xr.ready === true is the page's readiness flag)
    alyxReady: () =>
      ctl.readyLast
        ? JSON.parse(JSON.stringify(ctl.readyLast))
        : { res: null, tracker: ctl.readyTr },
    grabTrace: (hand) => (ctl.grabTraces[hand] || []).map((x) => ({ ...x })),
    nearLock: (hand) => ctl.nearLockKey[hand] || null,
    carried: () => Object.values(ctl.carried).map((c) => ({ kind: c.kind, id: c.id })),
    menuSetPlace: (place) => {
      if (!ctl.menu || !place || !Array.isArray(place.pos)) return false;
      ctl.menu.setPlace({
        pos: place.pos.slice(0, 3),
        rot: (place.rot || [0, 0, 0, 1]).slice(0, 4),
        ...(place.space ? { space: place.space } : {}),
      });
      return true;
    },
    grabs: () => {
      const out = {};
      for (const [hand, g] of Object.entries(ctl.nearGrabs)) {
        if (!g.grab) continue;
        out[hand] = {
          kind: g.kind,
          id: g.id,
          src: g.grab.src,
          rel: g.lastPose ? xrgrab.relTo(g.lastPose, g.to) : null,
        };
      }
      for (const [hand, d] of Object.entries(ctl.inputSt.drag || {})) {
        if (!d.grab) continue;
        const pose = ctl.inputSt.pose && ctl.inputSt.pose[hand];
        out[hand] = {
          kind: d.kind,
          id: d.id,
          src: d.grab.src,
          rel: pose ? xrgrab.relTo(pose, d.to) : null,
        };
      }
      return out;
    },
    drags: () =>
      JSON.parse(
        JSON.stringify({
          drag: ctl.inputSt.drag || {},
          trig: ctl.inputSt.trig || {},
          bodyDrags: ctl.bodyDrags,
        }),
      ),
    handIdle: (hand) => handIdleNow(ctl, hand), // the busy-hand rule (input/rules.js handIdle) as the page sees it
    arrows: () => ({
      now: { ...ctl.arrowNow },
      drawn: [0, 1].map((i) =>
        typeof ctl.scene.arrowOf === 'function' ? ctl.scene.arrowOf(i) : null,
      ),
    }),
    // more hooks
    aim: () => ctl.aim,
    wristHand: () => ctl.wristHand,
    setAim: (v) => setAim(ctl, v),
    alyx: () => ({
      holds: Object.fromEntries(
        Object.entries(ctl.alyxHolds).map(([h, g]) => [
          h,
          { kind: g.kind, id: g.id, pos0: g.pos0 },
        ]),
      ),
      last: { ...ctl.lastAlyx },
    }),
    grav: () => ({
      targets: { ...ctl.gravTargets },
      holds: Object.fromEntries(
        Object.entries(ctl.gravHolds).map(([h, g]) => [
          h,
          { kind: g.kind, id: g.id, pos: g.carry.pos },
        ]),
      ),
      last: { ...ctl.lastGrav },
    }),
    // (e2e): the zoom state of a panel {want, panel (what is painted), W, H, rows, savedZ}
    zoom: (id) => {
      const po = panelObjOf(ctl, id);
      if (!po || !po.panel) return null;
      const p = po.panel,
        c = po.chat;
      let saved = null;
      try {
        const m = ctl.prefs && ctl.prefs.get ? (ctl.prefs.get() || {}).panelZ : null;
        saved = m && typeof m === 'object' ? (m[id] == null ? null : m[id]) : null;
      } catch {
        saved = null;
      }
      return {
        want: zoomOf(ctl, id),
        panel: p.zoom,
        W: p.W,
        H: p.H,
        rows: c ? c.rows : null,
        saved,
        toasts: ctl.toasts.map((t) => t.text),
      };
    },
    setZoom: (id, z) => setPanelZoom(ctl, String(id), Number(z)),
    zoomStats: () => ({ ...ctl.zStats }), // (e2e): the content zoom of a panel, as the two-grip stick sets it
    panelResize: () =>
      ctl.panelRs
        ? {
            id: ctl.panelRs.id,
            kind: ctl.panelRs.kind,
            hands: ctl.panelRs.hands.slice(),
            last: ctl.panelRs.last,
            st: { L: ctl.panelRs.st.L },
          }
        : null,
    // hooks (the recorder)
    rec: () => ({
      active: ctl.rec.active,
      elapsed: ctl.rec.elapsed,
      count: ctl.rec.count,
      note: ctl.recNote,
      panel: !!(ctl.movesetsPanel && !ctl.movesetsPanel.closed),
      sets: ctl.recStore.sets.map((m) => ({
        id: m.id,
        name: m.name,
        attach: m.attach,
        sent: m.sent,
        n: m.n,
        dur: m.dur,
        capped: m.capped,
        marks: m.marks,
        meta: m.meta,
      })),
    }),
    recToggle: () => recToggle(ctl),
    recMark: (text) => recMark(ctl, text),
    recVoice: (id, text) => {
      ctl.recNameId = id;
      ctl.pttHeldRef = ctl.REC_NAME_REF;
      handleVoiceText(ctl, text, 'hook');
    }, // a transcript for the Name of moveset `id`
    recPayload: () => xrrec.payload(ctl.recStore).ids,
    // hooks (screenshots)
    shot: () => ({
      left: ctl.shotLeft,
      busy: ctl.shotBusy,
      at: ctl.shotAt,
      note: ctl.shotNote,
      info: ctl.shotInfo,
      panel: !!(ctl.shotsPanel && !ctl.shotsPanel.closed),
      sets: ctl.shotStore.sets.map((m) => ({
        id: m.id,
        name: m.name,
        attach: m.attach,
        sent: m.sent,
        uploaded: m.uploaded,
        w: m.w,
        h: m.h,
        bytes: m.bytes,
        meta: m.meta,
      })),
    }),
    shotToggle: () => shotToggle(ctl),
    shotVoice: (id, text) => {
      ctl.shotNameId = id;
      ctl.pttHeldRef = ctl.SHOT_NAME_REF;
      handleVoiceText(ctl, text, 'hook');
    },
    shotPending: () => xrshot.pending(ctl.shotStore).map((x) => x.id),
    // decode a stored picture in the page: its size and how many distinct colours a coarse sample holds (a blank picture has one)
    shotB64: (id) => {
      const m = ctl.shotStore.sets.find((x) => x.id === id);
      return m ? m.b64 : '';
    },
    shotImage: (id) =>
      new Promise((res) => {
        const m = ctl.shotStore.sets.find((x) => x.id === id);
        if (!m) {
          res(null);
          return;
        }
        const im = new Image();
        im.onload = () => {
          const c = document.createElement('canvas');
          c.width = im.width;
          c.height = im.height;
          const g = c.getContext('2d');
          g.drawImage(im, 0, 0);
          const seen = new Set();
          for (let y = 0; y < c.height; y += Math.max(1, c.height >> 5))
            for (let x = 0; x < c.width; x += Math.max(1, c.width >> 5)) {
              const d = g.getImageData(x, y, 1, 1).data;
              seen.add((d[0] >> 3) + ',' + (d[1] >> 3) + ',' + (d[2] >> 3));
            }
          res({ w: im.width, h: im.height, distinct: seen.size });
        };
        im.onerror = () => res(null);
        im.src = 'data:image/jpeg;base64,' + m.b64;
      }),
    tuning: () => ({
      rev: ctl.tuning.rev,
      values: { ...ctl.tuning.values },
      open: !!(ctl.tuningPanel && !ctl.tuningPanel.closed),
    }),
    tunedTable: (key) => (TUNE[key] ? valueOf(ctl.tuning.values, key) : null),
    headWorld: () => headState(ctl).pos,
    headLocal: () => localHead(ctl),
    menuButtons: () =>
      ctl.menu &&
      ctl.menu.panel &&
      ctl.menu.panel._spec &&
      Array.isArray(ctl.menu.panel._spec.buttons)
        ? ctl.menu.panel._spec.buttons.map((b) => ({
            id: b.id,
            label: b.label,
            x: b.x,
            y: b.y,
            w: b.w,
            h: b.h,
            style: b.style,
          }))
        : [],
    // the world point (scene space) of a menu button's centre, for aiming a mock controller at it
    menuButtonAt: (bid) => {
      const b =
        ctl.menu && ctl.menu.panel && ctl.menu.panel._spec
          ? ctl.menu.panel._spec.buttons.find((x) => x.id === bid)
          : null;
      if (!b || !ctl.menu.panel.mesh || !ctl.scene.THREE) return null;
      const P = ctl.menu.panel,
        v = new ctl.scene.THREE.Vector3(
          ((b.x + b.w / 2) / P.W - 0.5) * P.w,
          (0.5 - (b.y + b.h / 2) / P.H) * P.h,
          0,
        );
      P.mesh.updateMatrixWorld(true);
      P.mesh.localToWorld(v);
      return [v.x, v.y, v.z];
    },
    // test hooks: any panel's button centre (scene space), a layout op through the real path (pins, saves)
    // the pairs of open windows (spawn kinds and chats) that overlap as seen from the head
    spawnOverlaps: () => {
      const T = ctl.scene.THREE,
        cam = ctl.scene.camera,
        list = [];
      const wp = (m) => {
        m.updateMatrixWorld(true);
        const v = new T.Vector3();
        m.getWorldPosition(v);
        return [v.x, v.y, v.z];
      };
      for (const [oid, e] of ctl.extraPanels) {
        const Q = e.obj && e.obj.panel;
        if (
          Q &&
          Q.mesh &&
          Q.mesh.parent &&
          Q.mesh.visible !== false &&
          !(e.obj && e.obj.hidden) &&
          spawn.isSpawnKind(e.kind)
        )
          list.push({ id: oid, pos: wp(Q.mesh), w: Q.w, h: Q.h });
      }
      for (const [cid, c] of ctl.openChats)
        if (!c.closed && c.panel && c.panel.mesh && c.panel.mesh.parent)
          list.push({ id: cid, pos: wp(c.panel.mesh), w: c.panel.w, h: c.panel.h });
      const head = wp(cam),
        out = [];
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          if (spawn.overlaps(spawn.angularBox(head, list[i]), spawn.angularBox(head, list[j]), 0))
            out.push([list[i].id, list[j].id]);
        }
      return out;
    },
    panelButtonAt: (id, bid) => {
      const o = panelObjOf(ctl, id),
        P = o && o.panel,
        b = P && P._spec ? P._spec.buttons.find((x) => x.id === bid) : null;
      if (!b || !P.mesh || !ctl.scene.THREE) return null;
      const v = new ctl.scene.THREE.Vector3(
        ((b.x + b.w / 2) / P.W - 0.5) * P.w,
        (0.5 - (b.y + b.h / 2) / P.H) * P.h,
        0,
      );
      P.mesh.updateMatrixWorld(true);
      P.mesh.localToWorld(v);
      return [v.x, v.y, v.z];
    },
    layoutOp: (op) => layoutOp(ctl, op),
    menuSetWidth: (w) => {
      if (ctl.menu) {
        ctl.menu.setWidth(w);
        ctl.menu.draw();
      }
      return ctl.menu ? ctl.menu.width() : null;
    },
    // test hooks: a named frame / pad part throws (as a broken consumer would on a headset); the prompt's drawn world point
    fault: (part, on = true) => {
      if (on) ctl.faults.add(String(part));
      else ctl.faults.delete(String(part));
      return [...ctl.faults];
    },
    roomPromptWorld: () => {
      const P =
        ctl.roomPromptPanel && !ctl.roomPromptPanel.closed ? ctl.roomPromptPanel.panel : null;
      if (!P || !P.mesh || !ctl.scene.THREE) return null;
      P.mesh.updateMatrixWorld(true);
      const v = new ctl.scene.THREE.Vector3().setFromMatrixPosition(P.mesh.matrixWorld);
      return {
        pos: [v.x, v.y, v.z],
        slot: ctl.lastWristSlot == null ? null : ctl.lastWristSlot,
        slotPos:
          ctl.lastWristSlot == null || typeof ctl.scene.slotPos !== 'function'
            ? null
            : ctl.scene.slotPos(ctl.lastWristSlot),
      };
    },
    roomPrompt: () =>
      ctl.roomPromptPanel && !ctl.roomPromptPanel.closed
        ? {
            id: ctl.roomPromptPanel.id,
            later: ctl.roomPromptLater,
            text: ctl.roomPromptPanel.text || '',
            done: ctl.roomPromptDone,
            world: (() => {
              try {
                const m = ctl.roomPromptPanel.panel.mesh,
                  v = new ctl.scene.THREE.Vector3();
                m.updateMatrixWorld(true);
                m.getWorldPosition(v);
                return [v.x, v.y, v.z];
              } catch {
                return null;
              }
            })(),
            slot: ctl.lastWristSlot == null ? null : ctl.lastWristSlot,
          }
        : { id: null, later: ctl.roomPromptLater, done: ctl.roomPromptDone },
    worldRot: () =>
      ctl.worldRot
        ? {
            hands: ctl.worldRot.hands.slice(),
            yaw: ctl.worldRot.yaw || 0,
            n: ctl.worldRot.bodies.length,
          }
        : null,
    panelCarry: () => ({ ...ctl.panelCarry }),
    panelGrabs: () =>
      Object.fromEntries(
        Object.entries(ctl.panelGrabs).map(([h, g]) => [
          h,
          {
            id: g.id,
            L: g.st.L.slice(),
            width: g.st.width,
            push: g.st.push,
            full: !!g.st.full,
            locks: g.st.locks || null,
          },
        ]),
      ),
    lockHint: () => (ctl.lockHint ? { id: ctl.lockHint.id, sig: ctl.lockHintSig } : null),
    panelPose: (id) => panelPose(ctl, id),
    debugTab: () =>
      ctl.debugPanel && !ctl.debugPanel.closed
        ? { tab: ctl.debugPanel.tab, switches: ctl.debugPanel.switches, id: ctl.debugPanel.id }
        : null,
    report: () => ({ ...ctl.reportSt }),
    // hooks: put a UI panel at a place, and run the spawn rule on it where it stands (what registerPanel does for a new panel)
    placePanel: (id, place) => {
      const ex = ctl.extraPanels.get(id);
      if (!ex || !ex.obj || !place) return false;
      if (typeof ex.obj.setPlace === 'function') ex.obj.setPlace(place);
      else {
        ex.obj.panel.setPlace(place);
        ex.obj.place = place;
      }
      return true;
    },
    respawn: (id) => (ctl.extraPanels.has(id) ? spawnClear(ctl, id) : false), // turn the panel clear of the open windows now
    // the drawn spec of a panel (its buttons in page units, the page size and the mesh size): a ray through a button's centre for the tests
    panelSpec: (id) => {
      const o = panelObjOf(ctl, id);
      const P = o && o.panel;
      if (!P || !P._spec) return null;
      return {
        W: P.W,
        H: P.H,
        w: P.w,
        h: P.h,
        scale: P.scale || 1,
        buttons: (P._spec.buttons || []).map((b) => ({
          id: b.id,
          x: b.x,
          y: b.y,
          w: b.w,
          h: b.h,
          disabled: !!b.disabled,
          static: !!b.static,
          style: b.style || null,
          widget: b.widget || null,
          on: !!b.on,
        })),
        rows: (P._spec.rows || []).map((r) => String(r.text)),
      };
    },
    drag: (hand) =>
      ctl.inputSt.drag && ctl.inputSt.drag[hand] ? { ...ctl.inputSt.drag[hand] } : null,
    // hooks
    lag: (id) =>
      ctl.scene.bodies && typeof ctl.scene.bodies.lag === 'function'
        ? ctl.scene.bodies.lag(id)
        : null,
    bodyDrags: () => ({ ...ctl.bodyDrags }),
    menuWidth: () => (ctl.menu ? ctl.menu.width() : null),
    menuPlace: () =>
      ctl.menu && ctl.menu.place
        ? { pos: ctl.menu.place.pos.slice(), rot: (ctl.menu.place.rot || [0, 0, 0, 1]).slice() }
        : null,
    tweening: (id) => ctl.panelTweens.has(id),
    log: (n) => ctl.dlog.tail(n || 40),
    ghost: (hand) => (typeof ctl.scene.ghostOf === 'function' ? ctl.scene.ghostOf(hand) : null),
    screenOfPoint: (pos) => {
      try {
        const s = ctl.scene.screenOf(localToWorld(pos, homeObj(ctl)));
        return { x: s.x, y: s.y };
      } catch {
        return { x: 0, y: 0 };
      }
    },
    get rooms() {
      return ctl.rooms ? roomHooks(ctl) : undefined;
    },
    noRoom: () => (ctl.noRoom ? { open: !ctl.noRoom.hidden } : null),
  };
}
