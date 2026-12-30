// A tiny WebXR mock for the headset page in headless Chromium.
// The test sets window.__XRMOCK before the page loads (a separate init script);
// the mock only implements isSessionSupported / requestSession rejection.
// Immersive sessions are not emulated; with M.fake = true requestSession resolves a bare session object (no render state) that the page
// cannot start on: it ends at once, like a runtime that refuses the session. window.__xrmockCalls records every request.
// With M.live = true the session WORKS: render state, reference space, a frame loop with a viewer pose at eye height, an
// XRWebGLLayer stand-in drawing into the canvas, and two tracked-pointer controllers whose target-ray poses come from
// window.__xrmockPoses[i] (16 numbers, column major; null = untracked). window.__xrmockEnd(i) ends session i like the runtime would.
(function () {
  // Frame pacing of the live mock. 'timer' = setTimeout(16): the page's JS runs ~55 frames/s whatever the (software) GPU
  // does and the GL queue grows without bound. 'fence' = the next frame waits for the previous frame's GPU commands (gl.fenceSync), never less than
  // 16 ms and never more than paceMaxMs after the previous frame started. 'raf' = the real requestAnimationFrame. Per config: window.__XRMOCK.pace;
  // per test, at run time: window.__xrmockPace.
  const DEFAULT_PACE = 'timer';   // 'fence' is opt-in (cfg.pace / window.__xrmockPace), see below
  // fence pacing lets this many frames' GPU commands be in flight before the next frame waits (1 = strictly one at a time, which starves the
  // tests' 5-frame capture windows at the software GPU's 4-14 fps). 120 frames (~2 s at the loop's own rate) fits a burst; a longer run is held
  // to the GPU's rate, so the queue never reaches the 20-30 s that stalls the next new context. Under load some long captures fail with any
  // fence pacing, so the default stays 'timer'.
  const DEFAULT_BACKLOG = 120;
  const realNow = Date.now.bind(Date), realPerf = performance.now.bind(performance), realRaf = window.requestAnimationFrame.bind(window);
  let warpMs = 0, CFG = {};
  const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  function persp() {
    const f = 1 / Math.tan(Math.PI / 4), n = 0.05, fa = 100;
    return new Float32Array([f, 0, 0, 0, 0, f, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, (2 * fa * n) / (n - fa), 0]);
  }
  // a source that carries an XRHand (some controllers do): the 25 joint names, each an object that knows its hand
  const JOINTS = ['wrist', 'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip']
    .concat(...['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'].map(f => [f + '-metacarpal', f + '-phalanx-proximal', f + '-phalanx-intermediate', f + '-phalanx-distal', f + '-tip']));
  const handMap = h => new Map(JOINTS.map(n => [n, { jointName: n, h }]));
  function liveSession(mode) {
    const L = {};
    const fire = (t, ev) => (L[t] || []).slice().forEach(fn => fn(Object.assign({ type: t }, ev || {})));
    // a haptic actuator per gamepad that records every pulse in window.__xrmockPulses ({hand, v, ms, t, how});
    // window.__xrmockHapticMode (read at session start): 'pulse' (default) | 'rumble' (vibrationActuator dual-rumble only) |
    // 'reject' (pulse rejects, rumble works) | 'none' (= window.__xrmockNoHaptics: no actuator)
    const hapticMode = window.__xrmockNoHaptics ? 'none' : (['pulse', 'rumble', 'reject', 'none'].includes(window.__xrmockHapticMode) ? window.__xrmockHapticMode : 'pulse');
    const recordPulse = (h, v, ms, how) => (window.__xrmockPulses = window.__xrmockPulses || []).push({ hand: h, v, ms, t: performance.now(), how });
    const rumbleActuator = h => ({ effects: ['dual-rumble'], playEffect: (type, o) => {
      if (type === 'dual-rumble') recordPulse(h, o && o.strongMagnitude, o && o.duration, 'rumble');
      return Promise.resolve(type === 'dual-rumble' ? 'complete' : 'invalid-parameter');
    } });
    const padFor = h => {
      if (hapticMode === 'none') return {};
      if (hapticMode === 'rumble') return { vibrationActuator: rumbleActuator(h) };
      if (hapticMode === 'reject') return {
        hapticActuators: [{ type: 'vibration', pulse: () => Promise.reject(new Error('invalid-parameter')) }],
        vibrationActuator: rumbleActuator(h),
      };
      return { hapticActuators: [{ type: 'vibration', pulse: (v, ms) => { recordPulse(h, v, ms, 'pulse'); return Promise.resolve(true); } }] };
    };
    const pad = h => Object.assign({ buttons: Array.from({ length: 7 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0], mapping: 'xr-standard' }, padFor(h));
    const hands = Array.isArray(window.__xrmockHands) ? window.__xrmockHands : [false, false];   // read at session start
    const sources = ['left', 'right'].map((h, i) => {
      const o = { handedness: h, h0: h, targetRayMode: 'tracked-pointer', profiles: hands[i] ? ['oculus-touch', 'mock-controller'] : ['mock-controller'], targetRaySpace: { h }, gripSpace: { h, grip: true }, gamepad: pad(h) };
      if (hands[i]) o.hand = handMap(h);
      return o;
    });
    const sourceOf = i => sources.find(x => x.h0 === ['left', 'right'][i]) || sources[i];
    let rafId = 0, queue = [], tick = null, announced = false, over = false, lastStart = 0, syncs = [];
    const stats = { waitedMs: 0, maxWaitMs: 0 };
    const eye = ident(); eye[13] = 1.6;
    const view = { eye: 'none', projectionMatrix: persp(), transform: { matrix: new Float32Array(eye), inverse: { matrix: new Float32Array(ident()) } } };
    // a reference space may be an offset space: poses in it are the base poses less its origin's height
    const lift = (m, ref) => { const dy = ref && Number.isFinite(ref.y) ? ref.y : 0; if (!dy) return m; const o = Array.from(m); o[13] -= dy; return new Float32Array(o); };
    const frame = {
      get session() { return ses; },
      // a source that carries an XRHand answers a joint from window.__xrmockJoints[i] (column major 16), else with its ray's matrix
      // (`window.__xrmockJoints = true`, a controller with fingers, takes the ray's matrix too)
      getJointPose: (joint, ref) => {
        if (!joint || !joint.h) return null;
        const i = joint.h === 'left' ? 0 : 1;
        const m = (Array.isArray(window.__xrmockJoints) && window.__xrmockJoints[i]) || (window.__xrmockPoses || [])[i];
        return m ? { transform: { matrix: lift(m, ref) }, radius: 0.01 } : null;
      },
      // window.__xrmockHeadYaw turns the head about the vertical (a user who stands turned); unset = looking down -Z as before
      // window.__xrmockHead = {pos: [x, y, z], yaw} (the replay) places the head anywhere; unset = as before
      // window.__xrmockViewer = 'lost' (no viewer pose) | 'emulated' (emulatedPosition true); unset = tracked
      getViewerPose: (ref) => {
        if (window.__xrmockViewer === 'lost') return null;
        const H = window.__xrmockHead && typeof window.__xrmockHead === 'object' ? window.__xrmockHead : null;
        const yaw = H && Number.isFinite(H.yaw) ? H.yaw : (Number(window.__xrmockHeadYaw) || 0);
        let m = view.transform.matrix, inv = view.transform.inverse;
        if (yaw || H) {
          const c = Math.cos(yaw), s = Math.sin(yaw);
          const [x, y, z] = H && Array.isArray(H.pos) ? H.pos.map(Number) : [0, 1.6, 0];
          m = new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1]);
          inv = { matrix: new Float32Array([c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, -(c * x - s * z), -y, -(s * x + c * z), 1]) };
        }
        const t = { matrix: lift(m, ref), inverse: inv };
        const emu = window.__xrmockViewer === 'emulated';
        return { views: [{ ...view, transform: t, emulatedPosition: emu }], transform: t, emulatedPosition: emu };
      },
      getPose: (space, ref) => {
        const i = space && space.h === 'left' ? 0 : 1;
        // a grip space answers from window.__xrmockGrips[i] when that array exists (null = no grip pose this frame),
        // else with the target-ray matrix, exactly as before there was a grip space
        const m = space && space.grip && Array.isArray(window.__xrmockGrips) ? window.__xrmockGrips[i] : (window.__xrmockPoses || [])[i];
        return m ? { transform: { matrix: lift(m, ref) } } : null;
      },
    };
    const paceOf = () => {
      const p = window.__xrmockPace || CFG.pace || DEFAULT_PACE;
      if (p === 'fence' && !(ses.gl && typeof ses.gl.fenceSync === 'function')) return 'timer';   // no WebGL2 / no layer yet: today's behaviour
      return p === 'fence' || p === 'raf' ? p : 'timer';
    };
    const cancelTick = () => { if (tick) { tick.cancel(); tick = null; } };
    const backlog = () => Math.max(1, Number(window.__xrmockPaceBacklog) || (Number.isFinite(CFG.paceBacklog) ? CFG.paceBacklog : DEFAULT_BACKLOG));
    const maxWait = () => Number.isFinite(CFG.paceMaxMs) ? CFG.paceMaxMs : 1000;
    function schedule() {
      if (tick || over || !queue.length || ses.visibilityState === 'hidden') return;   // a hidden session gets no frames
      const mode = paceOf();
      if (mode === 'raf') { const h = realRaf(() => { tick = null; run(); }); tick = { cancel: () => window.cancelAnimationFrame(h) }; return; }
      if (mode === 'timer') { const h = setTimeout(() => { tick = null; run(); }, 16); tick = { cancel: () => clearTimeout(h) }; return; }
      // fence: poll the previous frame's sync object; 16 ms <= gap <= paceMaxMs
      let h = 0;
      const poll = () => {
        h = 0;
        if (over) return;
        const gap = realPerf() - lastStart;
        let done = true;
        if (gap < maxWait()) { try { while (syncs.length && ses.gl.getSyncParameter(syncs[0], ses.gl.SYNC_STATUS) === ses.gl.SIGNALED) ses.gl.deleteSync(syncs.shift()); done = syncs.length < backlog(); } catch (e) { syncs = []; done = true; } }
        if (gap >= 16 && done) {
          const w = Math.max(0, gap - 16);
          stats.waitedMs += w; stats.maxWaitMs = Math.max(stats.maxWaitMs, w);
          tick = null; run(); return;
        }
        h = setTimeout(poll, gap < 16 ? Math.max(1, 16 - gap) : 4);
      };
      tick = { cancel: () => { if (h) clearTimeout(h); h = 0; } };
      h = setTimeout(poll, 1);       // never synchronously: run() -> schedule() -> run() would not return
    }
    function run() {
      tick = null;
      if (over) return;
      const batch = queue; queue = [];
      lastStart = realPerf();
      if (!announced) { announced = true; fire('inputsourceschange', { session: ses, added: sources.slice(), removed: [] }); }
      if (typeof window.__xrmockBeforeFrame === 'function') { try { window.__xrmockBeforeFrame(performance.now()); } catch (e) { setTimeout(() => { throw e; }); } }
      for (const q of batch) {
        if (over) break;
        ses.frames++;
        try { q.cb(performance.now(), frame); } catch (e) { setTimeout(() => { throw e; }); }
      }
      // the fence of this frame's GPU commands: the next frame waits for it (fence pacing only)
      if (paceOf() === 'fence' && !over) {
        try { syncs.push(ses.gl.fenceSync(ses.gl.SYNC_GPU_COMMANDS_COMPLETE, 0)); ses.gl.flush(); } catch (e) { syncs = []; }
      }
      schedule();
    }
    const refSpace = y => ({ kind: 'ref', y, getOffsetReferenceSpace: t => refSpace(y + ((t && t.position && t.position.y) || 0)) });
    const ses = {
      mode, inputSources: sources, enabledFeatures: ['local-floor'], environmentBlendMode: mode === 'immersive-ar' ? 'alpha-blend' : 'opaque',
      visibilityState: 'visible', renderState: { baseLayer: null, depthNear: 0.1, depthFar: 1000 }, ended: 0, frames: 0,
      addEventListener(t, fn) { (L[t] = L[t] || []).push(fn); },
      removeEventListener(t, fn) { L[t] = (L[t] || []).filter(x => x !== fn); },
      updateRenderState(o) { Object.assign(ses.renderState, o || {}); },
      requestReferenceSpace: () => Promise.resolve(refSpace(0)),
      requestAnimationFrame(cb) {
        const id = ++rafId;
        queue.push({ id, cb });
        schedule();
        return id;
      },
      cancelAnimationFrame(id) { queue = queue.filter(q => q.id !== id); },
      pace: () => paceOf(),
      stats: () => ({ frames: ses.frames, pace: paceOf(), waitedMs: Math.round(stats.waitedMs), maxWaitMs: Math.round(stats.maxWaitMs) }),
      // the viewer pose the page would read now (debug / tests): a pose object with transform.matrix
      viewer: () => frame.getViewerPose(refSpace(0)),
      // run the pending frame NOW (time warp): no 16 ms, no fence
      runNow() { if (over || !queue.length) return false; cancelTick(); run(); return true; },
      // i: 0 = the left source, 1 = the right one, wherever it sits in inputSources (they may be reordered)
      fire(type, i) { fire(type, { inputSource: sourceOf(i), frame }); },
      pad(i, patch) {
        const src = sourceOf(i);
        if (!src || !patch || !src.gamepad) return;   // a pure hand has no gamepad
        if (Array.isArray(patch.axes)) src.gamepad.axes = patch.axes.slice();
        if (patch.buttons) for (const [k, v] of Object.entries(patch.buttons)) {
          // a button beyond the default 7-slot xr-standard pad (a 16-button gamepad with a D-pad) grows the array
          const idx = Number(k);
          // a D-pad button needs the 16-button standard layout: the Mock Pad grows to 16 so dpadOf sees buttons 12..15
          const need = Number.isInteger(idx) && idx >= 0 ? (idx >= 12 ? Math.max(16, idx + 1) : idx + 1) : 0;
          while (src.gamepad.buttons.length < need) src.gamepad.buttons.push({ pressed: false, touched: false, value: 0 });
          const b = src.gamepad.buttons[idx];
          if (b) { b.pressed = !!v; b.value = v ? 1 : 0; }
        }
      },
      // the runtime drops both sources and adds them back in the other order (three.js gives each the first free slot)
      swap() {
        const old = sources.slice();
        fire('inputsourceschange', { session: ses, added: [], removed: old });
        sources.reverse();
        fire('inputsourceschange', { session: ses, added: sources.slice(), removed: [] });
      },
      // one source leaves for `ms` milliseconds (tracking lost, the controller put down), then comes back
      drop(i, ms) {
        const src = sourceOf(i), at = sources.indexOf(src);
        if (!src || at < 0) return;
        sources.splice(at, 1);
        fire('inputsourceschange', { session: ses, added: [], removed: [src] });
        setTimeout(() => { if (over || sources.includes(src)) return; sources.splice(Math.min(at, sources.length), 0, src); fire('inputsourceschange', { session: ses, added: [src], removed: [] }); }, ms);
      },
      // both sources become pure hands (same handedness, an XRHand, no gamepad) and back
      handMode(on) {
        const old = sources.slice();
        if (on) {
          if (ses._ctrl) return;
          ses._ctrl = old;
          const pure = old.map(o => ({ handedness: o.handedness, h0: o.h0, targetRayMode: 'tracked-pointer', profiles: ['generic-hand'], targetRaySpace: o.targetRaySpace, gripSpace: null, hand: handMap(o.h0) }));
          fire('inputsourceschange', { session: ses, added: [], removed: old });
          sources.splice(0, sources.length, ...pure);
          fire('inputsourceschange', { session: ses, added: pure.slice(), removed: [] });
        } else if (ses._ctrl) {
          const back = ses._ctrl;
          ses._ctrl = null;
          fire('inputsourceschange', { session: ses, added: [], removed: old });
          sources.splice(0, sources.length, ...back);
          fire('inputsourceschange', { session: ses, added: back.slice(), removed: [] });
        }
      },
      // the runtime REPLACES both sources with new objects in ONE change event (removed + added together, as Chromium sends
      // it), optionally in the other order (three.js gives the first added the first free slot); with noneMs > 0 the new sources read
      // handedness 'none' for that long and then report their own handedness IN PLACE (no event), as some headset sources do
      renew(opts) {
        const o = opts || {}, old = sources.slice();
        const fresh = old.map(x => {
          const n = { handedness: o.noneMs > 0 || o.none ? 'none' : x.h0, h0: x.h0, targetRayMode: 'tracked-pointer', profiles: x.profiles.slice(), targetRaySpace: { h: x.h0 }, gripSpace: x.gripSpace ? { h: x.h0, grip: true } : null, gamepad: pad(x.h0) };
          if (x.hand) n.hand = handMap(x.h0);
          return n;
        });
        if (o.swap) fresh.reverse();
        sources.splice(0, sources.length, ...fresh);
        fire('inputsourceschange', { session: ses, added: fresh.slice(), removed: old });
        ses._renewed = fresh;
        if (o.noneMs > 0) setTimeout(() => ses.tell(), o.noneMs);
      },
      // the renewed sources report their own handedness now (in place); the replay calls it on its virtual clock
      tell() { for (const n of ses._renewed || []) n.handedness = n.h0; },
      // a source whose handedness reads 'none' (a hand-tracking toggle, a reconnect before it reports one), and back
      none(i, on) { const src = sourceOf(i); if (src) src.handedness = on ? 'none' : src.h0; },
      // the runtime takes the view (outside the play space) and gives it back: 'hidden' holds every
      // frame callback (WebXR: none run while hidden), 'visible-blurred' keeps them coming
      vis(state) {
        if (over || ses.visibilityState === state) return;
        ses.visibilityState = state;
        fire('visibilitychange', { session: ses });
        if (state !== 'hidden') schedule();
      },
      end() {
        if (over) return Promise.resolve();
        over = true; ses.ended++;
        cancelTick(); queue = [];
        setTimeout(() => fire('end', { session: ses }), 0);
        return Promise.resolve();
      },
    };
    return ses;
  }
  function installLive() {
    if (typeof window.XRRigidTransform !== 'function') window.XRRigidTransform = function (p) { this.position = { x: (p && p.x) || 0, y: (p && p.y) || 0, z: (p && p.z) || 0, w: 1 }; this.orientation = { x: 0, y: 0, z: 0, w: 1 }; };
    window.XRWebGLLayer = function (session, gl) {
      const c = gl.canvas;
      if (session) session.gl = gl;      // the fence pacing needs the context the page draws with
      this.framebuffer = null; this.framebufferWidth = c.width || 800; this.framebufferHeight = c.height || 600; this.antialias = true;
      this.getViewport = () => ({ x: 0, y: 0, width: this.framebufferWidth, height: this.framebufferHeight });
    };
    for (const P of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) if (P) P.prototype.makeXRCompatible = () => Promise.resolve();
    // time warp: identity until __xrmockWarp is used (warpMs = 0): only Date.now and performance.now move, timers do not
    Date.now = () => realNow() + warpMs;
    performance.now = () => realPerf() + warpMs;
    window.__xrmockStats = () => { const l = (window.__xrmockSessions || []).filter(s => s.stats); const s = l[l.length - 1]; return s ? s.stats() : { frames: 0, pace: null, waitedMs: 0, maxWaitMs: 0 }; };
    window.__xrmockWarp = async (totalMs, stepMs) => {
      const step = Math.max(1, Number(stepMs) || 100), n = Math.ceil(Math.max(0, Number(totalMs) || 0) / step);
      for (let k = 0; k < n; k++) {
        warpMs += step;
        const l = (window.__xrmockSessions || []).filter(s => s.runNow); const s = l[l.length - 1];
        if (s) s.runNow();
        await new Promise(r => setTimeout(r, 0));      // the page's own promises settle between frames
      }
      return { frames: n, warpMs };
    };
    window.__xrmockEnd = i => { const s = (window.__xrmockSessions || [])[i]; if (s) s.end(); };
    // a controller event on the newest live session (type: selectstart, selectend, squeezestart, squeezeend, ...)
    window.__xrmockFire = (i, type) => { const l = (window.__xrmockSessions || []).filter(s => s.fire); const s = l[l.length - 1]; if (s) s.fire(type, i); };
    window.__xrmockPad = (i, patch) => { const l = (window.__xrmockSessions || []).filter(s => s.pad); const s = l[l.length - 1]; if (s) s.pad(i, patch); };
    window.__xrmockDrop = (i, ms) => { const l = (window.__xrmockSessions || []).filter(s => s.drop); const s = l[l.length - 1]; if (s) s.drop(i, ms); };
    window.__xrmockHandMode = on => { const l = (window.__xrmockSessions || []).filter(s => s.handMode); const s = l[l.length - 1]; if (s) s.handMode(!!on); };
    window.__xrmockNone = (i, on) => { const l = (window.__xrmockSessions || []).filter(s => s.none); const s = l[l.length - 1]; if (s) s.none(i, !!on); };
    window.__xrmockRenew = o => { const l = (window.__xrmockSessions || []).filter(s => s.renew); const s = l[l.length - 1]; if (s) s.renew(o || {}); };
    window.__xrmockTell = () => { const l = (window.__xrmockSessions || []).filter(s => s.tell); const s = l[l.length - 1]; if (s) s.tell(); };
    window.__xrmockVis = st => { const l = (window.__xrmockSessions || []).filter(s => s.vis); const s = l[l.length - 1]; if (s) s.vis(st); };
    window.__xrmockSwap = () => { const l = (window.__xrmockSessions || []).filter(s => s.swap); const s = l[l.length - 1]; if (s) s.swap(); };
    // move controller i from pose a to pose b (column-major 16) over ms milliseconds, a step per 8 ms (a flick, a near grab)
    // a 5th argument {grip: true} moves window.__xrmockGrips[i] (the grip space) instead of the target-ray pose
    window.__xrmockMove = (i, a, b, ms, o) => new Promise(res => {
      const t0 = performance.now();
      const gripOnly = !!(o && o.grip);
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / ms);
        const m = a.map((v, j) => v + (b[j] - v) * k);
        if (gripOnly) { const gs = (Array.isArray(window.__xrmockGrips) ? window.__xrmockGrips : [null, null]).slice(); gs[i] = m; window.__xrmockGrips = gs; }
        else { const ps = (window.__xrmockPoses || [null, null]).slice(); ps[i] = m; window.__xrmockPoses = ps; }
        if (k < 1) setTimeout(step, 8); else res();
      };
      step();
    });
  }
  function apply(M) {
    if (!M || typeof M !== 'object') return;
    CFG = M;
    if (M.xr) {
      if (M.live) installLive();
      Object.defineProperty(navigator, 'xr', {
        configurable: true,
        enumerable: true,
        value: {
          isSessionSupported: mode => Promise.resolve(!!(mode === 'immersive-vr' ? M.vr : M.ar)),
          requestSession: (mode, opts) => {
            (window.__xrmockCalls = window.__xrmockCalls || []).push({ mode, opts, at: Date.now() });
            if (M.live) {
              const ls = liveSession(mode);
              (window.__xrmockSessions = window.__xrmockSessions || []).push(ls);
              return Promise.resolve(ls);
            }
            if (!M.fake) return Promise.reject(new DOMException('mock', 'NotSupportedError'));
            const L = {};
            const ses = {
              inputSources: [], enabledFeatures: ['local-floor'], environmentBlendMode: 'opaque', ended: 0,
              addEventListener(t, fn) { (L[t] = L[t] || []).push(fn); },
              removeEventListener(t, fn) { L[t] = (L[t] || []).filter(x => x !== fn); },
              end() { ses.ended++; (L.end || []).slice().forEach(fn => fn({ type: 'end' })); return Promise.resolve(); },
            };
            (window.__xrmockSessions = window.__xrmockSessions || []).push(ses);
            return Promise.resolve(ses);
          },
        },
      });
      return;
    }
    // M.xr === false: make navigator.xr absent (probeCaps uses `'xr' in navigator`).
    try { delete navigator.xr; } catch (e) {}
    try { delete Object.getPrototypeOf(navigator).xr; } catch (e) {}
    if (navigator.xr !== undefined) {
      try { Object.defineProperty(navigator, 'xr', { configurable: true, value: undefined }); } catch (e) {}
    }
  }

  if (window.__XRMOCK) { apply(window.__XRMOCK); return; }
  // Tolerate either init-script order: if __XRMOCK is assigned after this script runs, apply it then.
  let val;
  try {
    Object.defineProperty(window, '__XRMOCK', {
      configurable: true,
      get() { return val; },
      set(v) { val = v; apply(v); },
    });
  } catch (e) {}
})();
