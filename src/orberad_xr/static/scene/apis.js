import * as phys from '../fleet/phys.js';
import { SPACE } from '../fleet/space.js';
import * as spin from '../grab/spin.js';
import { createGpuTimer, perfCreate } from '../kernel/perf.js';
import * as look from './look.js';
import { contVecOf, totalDisp } from './pick.js';
import { MAX, MAXB } from './scene.js';
import * as THREE from '../vendor/three.module.min.js';

export function buildApis(scn) {
  scn.dispApi = {
    set(key, v4) {
      if (v4 == null) scn.dispExt.delete(key);
      else
        scn.dispExt.set(key, [
          Number(v4[0]) || 0,
          Number(v4[1]) || 0,
          Number(v4[2]) || 0,
          Number(v4[3]) || 0,
        ]);
      scn.dispDirty = true;
    },
    setMany(map, prefixToClear = null) {
      if (prefixToClear != null && prefixToClear !== '') {
        const pre = String(prefixToClear);
        for (const k of [...scn.dispExt.keys()]) if (k.startsWith(pre)) scn.dispExt.delete(k);
      }
      if (map) {
        const entries = map instanceof Map ? map.entries() : Object.entries(map);
        for (const [k, v] of entries) {
          if (v == null) scn.dispExt.delete(k);
          else
            scn.dispExt.set(k, [
              Number(v[0]) || 0,
              Number(v[1]) || 0,
              Number(v[2]) || 0,
              Number(v[3]) || 0,
            ]);
        }
      }
      scn.dispDirty = true;
    },
    get(key) {
      return totalDisp(scn, key, [0, 0, 0, 0]).slice();
    },
    contOf(key) {
      const d = contVecOf(scn, key);
      return d ? d.slice() : null;
    },
    keys() {
      const ks = new Set(scn.dispExt.keys());
      if (scn.cont && scn.cont.m && scn.cont.m instanceof Map)
        for (const k of scn.cont.m.keys()) ks.add(k);
      return [...ks];
    },
  };
  // The JS mirror of xrBody(): local -> body (centre + rotate(layer) * (p - home) * scale * (1 + breath)) -> world + drift (+ bob).
  scn.bq = [0, 0, 0];
  scn.bv = [0, 0, 0];
  // id -> agent item, rebuilt when the item list is replaced or grows (the spring field asks for every agent of a group per frame)
  scn.itemIdx = null;
  scn.itemIdxOf = null;
  scn.itemIdxN = -1;
  // -- bodies: physics (fleet/phys.js), spin (grab/spin.js), pull, pinch scale -> the body texture
  // bodyOf[row]: {key, kind, id, home, s / sT (scale / target), fade, spin, b (fleet/phys.js body), held}; rows 0..39 groups,
  // 48.. pulled agents. Groups take rows 0..39 by their order, pulled agents 48.. by ref.
  scn.bodyOf = new Array(MAXB).fill(null);
  scn.bodyByKey = new Map();
  scn.ambHold = new Set();
  scn.ambHeadV = new THREE.Vector3();
  scn.physList = [];
  scn.bodiesDirty = true;
  scn.settledQ = []; // free bodies that came to rest since the controller last asked (their places get saved)
  scn.reducedSpin = false;
  // the controller's handles on the bodies (all positions in local space)
  scn.bodyApi = {
    get(kind, id) {
      const e = scn.bodyByKey.get((kind === 'agent' ? 'a:' : 'g:') + id);
      return e
        ? {
            pos: e.b.p.slice(),
            home: e.home.slice(),
            s: e.s,
            r: e.r,
            pulled: !!e.pulled,
            fade: e.fade,
            held: e.b.held,
            free: !!e.b.free,
            flying: !!e.b.flight,
            spinning: !!(e.spin && !e.spin.sleep && !(e.spin.still === true && e.ambW > 0)),
            q: e.spin ? e.spin.q.map((x) => x.slice()) : null,
            v: e.b.v.slice(),
            br: e.br ? e.br.slice() : [0, 0, 0],
            ambW: e.ambW || 0,
            ambA: e.ambA || 0,
            inside: !!e.inside,
          }
        : null;
    },
    list() {
      return [...scn.bodyByKey.values()].map((e) => ({
        kind: e.kind,
        id: e.id,
        pos: e.b.p.slice(),
        r: e.r * e.s,
        pulled: !!e.pulled,
        fade: e.fade,
      }));
    },
    hold(kind, id, pos) {
      const e = scn.bodyByKey.get((kind === 'agent' ? 'a:' : 'g:') + id);
      if (!e) return;
      if (pos) {
        e.b.held = true;
        e.b.flight = null;
        e.b.p[0] = pos[0];
        e.b.p[1] = pos[1];
        e.b.p[2] = pos[2];
        e.b.v[0] = e.b.v[1] = e.b.v[2] = 0;
        e.b.sleep = false;
      } else e.b.held = false;
      scn.bodiesDirty = true;
    },
    kick(kind, id, v, max) {
      const e = scn.bodyByKey.get((kind === 'agent' ? 'a:' : 'g:') + id);
      if (e) phys.kick(e.b, v, max);
    },
    // let go / throw: the body flies free (no spring) and is reported by settled() when it comes to rest
    // a fast release nearer than the far region is a throw on a parabola under g (phys.fling); returns 'throw'|'coast'
    // `opts.ray` (a trigger drag) always coasts and is not amplified
    release(kind, id, v, opts = {}) {
      const e = scn.bodyByKey.get((kind === 'agent' ? 'a:' : 'g:') + id);
      if (!e) return null;
      e.b.held = false;
      e.reported = false;
      scn.bodiesDirty = true;
      // `near` (in the user space) always coasts; a throw never flies past the far shell's outer radius
      return phys.fling(e.b, v || [0, 0, 0], {
        eye: [0, SPACE.eye, 0],
        farR: SPACE.rMin,
        farOut: SPACE.rMax + 0.4,
        floorY: phys.PHYS.floorGap + e.r * e.s,
        ray: !!(opts && opts.ray),
        near: !!(opts && opts.near),
        curve: !(opts && opts.curve === false),
        region: (opts && opts.region) || null,
      });
    },
    settled() {
      return scn.settledQ.splice(0);
    },
    // Alyx mode: a pull flies on a ballistic arc under g from `from` with `v` (phys.launch); caught by a hold() it stops
    launch(kind, id, from, v, opts) {
      const e = scn.bodyByKey.get((kind === 'agent' ? 'a:' : 'g:') + id);
      if (!e) return false;
      phys.launch(e.b, from, v, opts);
      e.reported = false;
      scn.bodiesDirty = true;
      return true;
    },
    lag(id) {
      const e = scn.bodyByKey.get('g:' + id);
      return e && e.trail ? e.trail.o.map((x) => x.slice()) : null;
    },
    place(kind, id, pos) {
      const e = scn.bodyByKey.get((kind === 'agent' ? 'a:' : 'g:') + id);
      if (e) {
        e.b.p[0] = pos[0];
        e.b.p[1] = pos[1];
        e.b.p[2] = pos[2];
        e.b.sleep = false;
        scn.bodiesDirty = true;
      }
    },
    spin(id, input) {
      const e = scn.bodyByKey.get('g:' + id);
      if (!e || !e.spin) return;
      const prev = e.spinIn && e.spinIn.dq,
        dq = input && input.dq;
      // two turns in one frame compose (the later after the earlier); a rigid turn stays rigid
      e.spinIn = {
        ...(e.spinIn || {}),
        ...input,
        ...(prev && dq
          ? { dq: spin.qmul(dq, prev), rigid: !!(e.spinIn.rigid || input.rigid) }
          : {}),
      };
      // every user turn excites the layers' ambient amplitude; `quiet` turns (the immersion ease's yaw) do not
      if (dq && !(input && input.quiet)) e.kickQ = e.kickQ ? spin.qmul(dq, e.kickQ) : dq.slice();
      e.spin.sleep = false;
    },
    // pinch-zoom: scale and centre follow the hands exactly; null ends it (the scale stays where it is)
    pinch(id, scale, centre) {
      const e = scn.bodyByKey.get('g:' + id);
      if (!e) return;
      if (scale == null) {
        e.pinch = false;
        e.b.held = false;
        scn.bodiesDirty = true;
        return;
      }
      e.pinch = true;
      e.s = e.sT = scale;
      e.b.held = true;
      if (centre) {
        e.b.p[0] = centre[0];
        e.b.p[1] = centre[1];
        e.b.p[2] = centre[2];
      }
      e.b.v[0] = e.b.v[1] = e.b.v[2] = 0;
      scn.bodiesDirty = true;
    },
    setFaded(ids) {
      const set = ids instanceof Set ? ids : new Set(ids || []);
      for (const e of scn.bodyByKey.values()) {
        const f = e.kind === 'group' && set.has(e.id) ? 1 : 0;
        e.b.ghost = f === 1;
        if (e.fade !== f) {
          e.fade = f;
          scn.bodiesDirty = true;
        }
      } // a faint symbol never collides: a sphere scaled around it would push it and be pushed
    },
    setReduced(v) {
      scn.reducedSpin = !!v;
    },
    ambientHold(gid, on) {
      if (on) scn.ambHold.add(gid);
      else scn.ambHold.delete(gid);
    },
    count: () => scn.bodyByKey.size,
  };
  // -- update -----------------------------------------------------------------------------------------------------
  scn.MAXT = 2 * MAX; // thread segments (crystal -> member) and frame lines
  scn.tPos = new Float32Array(scn.MAXT * 2 * 3);
  scn.tPh = new Float32Array(scn.MAXT * 2);
  scn.tCol = new Float32Array(scn.MAXT * 2 * 4);
  scn.tBody = new Float32Array(scn.MAXT * 2 * 2);
  scn.tSlot = new Float32Array(scn.MAXT * 2);
  scn.lineGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(scn.tPos, 3).setUsage(THREE.DynamicDrawUsage),
  );
  scn.lineGeo.setAttribute(
    'aPh',
    new THREE.BufferAttribute(scn.tPh, 1).setUsage(THREE.DynamicDrawUsage),
  );
  scn.lineGeo.setAttribute(
    'aCol',
    new THREE.BufferAttribute(scn.tCol, 4).setUsage(THREE.DynamicDrawUsage),
  );
  scn.lineGeo.setAttribute(
    'aBody',
    new THREE.BufferAttribute(scn.tBody, 2).setUsage(THREE.DynamicDrawUsage),
  );
  scn.lineGeo.setAttribute(
    'aSlot',
    new THREE.BufferAttribute(scn.tSlot, 1).setUsage(THREE.DynamicDrawUsage),
  );
  scn.lineGeo.setDrawRange(0, 0);
  scn.labelSlots = new Map(); // atlas id -> {idx, agent, gph}
  scn.atlasIds = new Set();
  scn.updateCount = 0;
  // empty groups (beads) show their name only when hovered or within 1.2 m
  scn.beadNear = new Set();
  // level of detail for the picker: only the nearest 200 agents are ray targets (recomputed every 20 frames)
  scn.lodFrame = 0;
  // The cheap path for hover: which agent names show and the hover tag (name · state — title) of the first hovered agent.
  // No geometry, no atlas paint: the names are already in the atlas; the tag is a small panel repainted only when its agent changes.
  scn.labelHead = new THREE.Vector3();
  scn.tag = null;
  // agent names fade in / out over LABEL.fadeMs (0 = at once); the far uniform follows the Tuning table
  scn.labelFading = false;
  scn.tagAgent = null;
  scn.tagOut = [0, 0, 0];
  scn.bbHead = new THREE.Vector3();
  scn.bbLocal = new THREE.Vector3();
  scn.errHook = null;
  // Lite mode: in a headset, a frame p95 above 16.5 ms for 3 s drops the particles and the shell haze and runs the
  // auras at half rate, for the rest of the session. The desktop preview never switches by itself (`?lite=1` forces it).
  scn.liteMon = look.createLite();
  scn.autoLite = !!scn.xr;
  scn.liteHook = null;
  // translucent overlays (room markers, kind overlays, carried ghosts) are put before/after the fleet glass by a ray test, 6x a second
  scn._zv = new THREE.Vector3();
  scn._zm = new THREE.Matrix4();
  scn._ze = new THREE.Vector3();
  scn.zoFrame = 0;
  scn.zoOn = true;
  scn.OLD_FLEET = { shell: 2, thread: 3, aura: 3, glyph: 4, label: 8 };
  // the bare baseline. Everything but the camera rig, the rays and the wrist Exit pill is hidden (world = fleet, panels,
  // room, background; the foot ring; ghosts), so a frame without our content shows what the runtime itself costs. Re-applied every frame:
  // a group added while bare stays hidden too. Restored exactly when it ends.
  scn.bare = false;
  scn.bareSaved = new Map();
  // room-mode isolation. spec = {fleet, panels: Set<id>} | null. Re-applied every frame (like bareApply): the fleet
  // root (dyn), the hover tag, carry ghosts, force arrows and the dust motes, and the listed panels' meshes are hidden; what was visible
  // before is saved once and restored exactly when the spec ends or an id leaves the set.
  scn.iso = null;
  scn.isoSaved = new Map();
  // new canvas contents reach the GPU in a block of their own (timed as `upload`), not hidden inside render().
  // A texture is initialised only when its version changed since the last time; hidden panels wait until they are shown.
  scn.upSeen = new WeakMap();
  // GPU time of the main render (a timer query on every 8th frame, null without the extension) and per-layer counts
  scn.gpuTimer = createGpuTimer(scn.renderer.getContext());
  scn.uploadTotals = { granted: 0, deferred: 0, px: 0 };
  scn.layersLast = null;
  scn.workTimes = [];
  scn.physTimes = [];
  scn.perfAcc = perfCreate();
  scn.perfLast = null;
  scn.perfHook = null;
  scn.t0 = null;
  scn.frameNo = 0;
  // a screenshot is ONE extra render of the scene, after the frame's own, for one eye (the left; the camera in the preview)
  // into an offscreen target of its own: the live view is not touched (xr off for that call only, the old target and panels restored).
  // The target is flagged like an XR target so the shaders encode sRGB and tone-map exactly as they do for the headset's layer.
  // Passthrough is not in it: the page cannot read the camera, so the alpha-0 background is composed over a dark grey by the caller.
  scn.shotReq = null;
  // -- transform / info -------------------------------------------------------------------------------------------
  scn.homePos = [0, 0, 0];
  scn.disposed = false;
  scn.onResize = null;
  if (!scn.xr) {
    scn.onResize = () => {
      const w = scn.canvas.clientWidth || globalThis.innerWidth || 800,
        h = scn.canvas.clientHeight || globalThis.innerHeight || 600;
      scn.renderer.setSize(w, h, false);
      scn.camera.aspect = w / Math.max(1, h);
      scn.camera.updateProjectionMatrix();
    };
    globalThis.addEventListener('resize', scn.onResize);
  }
}
