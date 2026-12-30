// A second init script layered on xrmock.js for persistent AR rooms.
// Active when window.__XRROOMS is set before load. It wraps navigator.xr.requestSession of the live mock:
//   - a mock world frame W; __XRROOMS.origin = {yaw, pos} is the local-floor origin in W for the next session;
//     getPose / getViewerPose return inverse(origin) * W-pose (identity origin = today's behaviour);
//     __xrmockPoses are interpreted in W.
//   - __XRROOMS.features = the features the mock grants; enabledFeatures = request intersected with this list.
//   - anchors: frame.createAnchor(pose, space) -> anchor fixed in W, trackedAnchors set, anchor.delete().
//   - __XRROOMS.persist = true: requestPersistentHandle / session.persistentAnchors / restorePersistentAnchor /
//     deletePersistentAnchor backed by localStorage['__xrmockAnchors'].
//   - bounded-floor: __XRROOMS.stage = {yaw, pos, bounds} in W; requestReferenceSpace('bounded-floor') gives boundsGeometry.
//   - __xrroomReset(transform): fires reset on the local-floor space and shifts the origin (a recenter).
(function () {
  function yawQuat(y) {
    const a = Number(y) || 0;
    return [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
  }
  function qmul(a, b) {
    const ax = a[0], ay = a[1], az = a[2], aw = a[3];
    const bx = b[0], by = b[1], bz = b[2], bw = b[3];
    return [
      aw * bx + ax * bw + ay * bz - az * by,
      aw * by - ax * bz + ay * bw + az * bx,
      aw * bz + ax * by - ay * bx + az * bw,
      aw * bw - ax * bx - ay * by - az * bz,
    ];
  }
  function qnorm(q) {
    const l = Math.hypot(q[0], q[1], q[2], q[3]);
    return l > 1e-12 ? q.map(v => v / l) : [0, 0, 0, 1];
  }
  function qinv(q) { return [-q[0], -q[1], -q[2], q[3]]; }
  function qrot(q, v) {
    const x = q[0], y = q[1], z = q[2], w = q[3];
    const vx = v[0], vy = v[1], vz = v[2];
    const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
    return [
      vx + w * tx + (y * tz - z * ty),
      vy + w * ty + (z * tx - x * tz),
      vz + w * tz + (x * ty - y * tx),
    ];
  }
  function poseOf(pos, yaw) {
    const p = Array.isArray(pos) ? pos : [0, 0, 0];
    return { pos: [Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0], q: yawQuat(yaw) };
  }
  function compose(A, B) {
    const r = qrot(A.q, B.pos);
    return { pos: [r[0] + A.pos[0], r[1] + A.pos[1], r[2] + A.pos[2]], q: qnorm(qmul(A.q, B.q)) };
  }
  function invert(T) {
    const iq = qinv(T.q);
    const r = qrot(iq, [-T.pos[0], -T.pos[1], -T.pos[2]]);
    return { pos: r, q: iq };
  }
  function apply(T, p) {
    const r = qrot(T.q, p);
    return [r[0] + T.pos[0], r[1] + T.pos[1], r[2] + T.pos[2]];
  }
  function matToPose(m) {
    const m00 = m[0], m01 = m[4], m02 = m[8];
    const m10 = m[1], m11 = m[5], m12 = m[9];
    const m20 = m[2], m21 = m[6], m22 = m[10];
    const px = m[12] || 0, py = m[13] || 0, pz = m[14] || 0;
    let x, y, z, w;
    const trace = m00 + m11 + m22;
    if (trace > 0) {
      const s = Math.sqrt(trace + 1) * 2;
      w = 0.25 * s; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s;
    } else if (m00 > m11 && m00 > m22) {
      const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
      w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s;
    } else if (m11 > m22) {
      const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
      w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s;
    } else {
      const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
      w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s;
    }
    return { pos: [px, py, pz], q: qnorm([x, y, z, w]) };
  }
  function poseToMat(P) {
    const q = qnorm(P.q);
    const x = q[0], y = q[1], z = q[2], w = q[3];
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    const p = P.pos;
    return new Float32Array([
      1 - (yy + zz), xy + wz, xz - wy, 0,
      xy - wz, 1 - (xx + zz), yz + wx, 0,
      xz + wy, yz - wx, 1 - (xx + yy), 0,
      p[0], p[1], p[2], 1,
    ]);
  }
  function poseFromTransform(t) {
    if (!t) return null;
    if (Array.isArray(t) && t.length >= 16) return matToPose(Array.from(t));
    if (Array.isArray(t.pos) && Array.isArray(t.rot)) return { pos: t.pos.slice(0, 3), q: qnorm(t.rot) };
    if (Array.isArray(t.pos) && t.yaw != null) return poseOf(t.pos, Number(t.yaw) || 0);
    if (t.position && t.orientation) {
      const p = t.position, o = t.orientation;
      return { pos: [Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0], q: qnorm([Number(o.x) || 0, Number(o.y) || 0, Number(o.z) || 0, Number(o.w == null ? 1 : o.w)]) };
    }
    if (t.matrix && typeof t.matrix.length === 'number' && t.matrix.length >= 16) return matToPose(Array.from(t.matrix));
    if (t.q && Array.isArray(t.q)) return { pos: t.pos || [0, 0, 0], q: qnorm(t.q) };
    return null;
  }
  function rigidObject(P) {
    const matrix = poseToMat(P);
    const inv = invert(P);
    const im = poseToMat(inv);
    return {
      position: { x: P.pos[0], y: P.pos[1], z: P.pos[2] },
      orientation: { x: P.q[0], y: P.q[1], z: P.q[2], w: P.q[3] },
      matrix,
      inverse: { matrix: im },
    };
  }
  function xrPose(baseSpaceW, P) {
    if (!P) return null;
    const rel = compose(invert(baseSpaceW), P);
    return { transform: rigidObject(rel), emulatedPosition: false };
  }
  function poseInW(space, originW) {
    if (!space) return null;
    if (space._kind === 'local') return originW;
    if (space._kind === 'viewer') return compose(originW, { pos: [0, 1.6, 0], q: [0, 0, 0, 1] });
    if (space._kind === 'stage') return space._w;
    if (space._kind === 'unbounded') return originW;
    if (space._kind === 'anchor') return space._w;
    if (space._kind === 'targetray') {
      const list = window.__xrmockPoses || [];
      const idx = space._wIndex != null ? space._wIndex : (space.h === 'left' ? 0 : 1);
      const m = list[idx];
      if (!m) return null;
      return matToPose(Array.from(m));
    }
    return null;
  }
  function originPose(cfg) {
    const o = cfg && cfg.origin && typeof cfg.origin === 'object' ? cfg.origin : {};
    return poseOf(o.pos || [0, 0, 0], Number(o.yaw) || 0);
  }
  function readPersist() {
    try {
      const raw = localStorage.getItem('__xrmockAnchors');
      const v = raw ? JSON.parse(raw) : {};
      return v && typeof v === 'object' ? v : {};
    } catch (e) { return {}; }
  }
  function writePersist(map) {
    try { localStorage.setItem('__xrmockAnchors', JSON.stringify(map)); } catch (e) { /* no storage */ }
  }
  let handleSeq = 0;
  function newHandle() {
    handleSeq++;
    const n = (handleSeq + Math.floor(Math.random() * 0xffff)).toString(16).padStart(4, '0');
    return '00000000-0000-4000-8000-0000' + n + 'abcd';
  }

  function decorateSession(ses, cfg) {
    if (!ses || ses.__xrroomWrapped) return ses;
    ses.__xrroomWrapped = true;
    const features = Array.isArray(cfg.features) ? cfg.features.slice() : ['local-floor'];
    const persist = !!cfg.persist;
    const has = f => features.includes(f);
    // enabledFeatures = request inter'section with features
    const requested = [];
    // xrmock recorded the request opts on window.__xrmockCalls; the latest call is ours
    const calls = window.__xrmockCalls || [];
    const last = calls.length ? calls[calls.length - 1] : null;
    const opts = last && last.opts ? last.opts : {};
    const reqList = [];
    for (const f of (Array.isArray(opts.requiredFeatures) ? opts.requiredFeatures : [])) reqList.push(f);
    for (const f of (Array.isArray(opts.optionalFeatures) ? opts.optionalFeatures : [])) reqList.push(f);
    const enabled = [];
    for (const f of reqList) if (features.includes(f) && !enabled.includes(f)) enabled.push(f);
    if (!enabled.length && features.includes('local-floor') && reqList.length === 0) enabled.push('local-floor');
    ses.enabledFeatures = enabled;
    ses.requestedFeatures = reqList.slice();

    let originW = originPose(cfg);
    const resetHandlers = [];
    const localSpace = {
      _kind: 'local',
      addEventListener(t, fn) { if (t === 'reset' && typeof fn === 'function') resetHandlers.push(fn); },
      removeEventListener(t, fn) { if (t === 'reset') { const i = resetHandlers.indexOf(fn); if (i >= 0) resetHandlers.splice(i, 1); } },
      dispatchEvent(ev) { if (ev && ev.type === 'reset') resetHandlers.slice().forEach(fn => { try { fn(ev); } catch (e) { /* ignore */ } }); return true; },
    };
    const viewerSpace = { _kind: 'viewer' };
    const unboundedSpace = { _kind: 'unbounded' };
    const stageCfg = cfg.stage && typeof cfg.stage === 'object' ? cfg.stage : {};
    const stageW = poseOf(stageCfg.pos || [0, 0, 0], Number(stageCfg.yaw) || 0);
    const defaultBounds = [{ x: -1, z: -1 }, { x: 1, z: -1 }, { x: 1, z: 1 }, { x: -1, z: 1 }];
    const bounds = Array.isArray(stageCfg.bounds) && stageCfg.bounds.length ? stageCfg.bounds : defaultBounds;
    const boundedSpace = {
      _kind: 'stage',
      _w: stageW,
      boundsGeometry: bounds.map(b => ({ x: Number(b && b.x) || 0, z: Number(b && b.z) || 0 })),
    };
    const localFloorSpace = localSpace;
    if (activeSession) activeSession.originW = originW;

    ses.requestReferenceSpace = type => {
      if (type === 'local-floor' || type === 'local') return Promise.resolve(type === 'local' ? { _kind: 'local' } : localFloorSpace);
      if (type === 'viewer') return Promise.resolve(viewerSpace);
      if (type === 'bounded-floor') {
        if (!has('bounded-floor')) return Promise.reject(new DOMException('bounded-floor not granted', 'NotSupportedError'));
        return Promise.resolve(boundedSpace);
      }
      if (type === 'unbounded') {
        if (!has('unbounded')) return Promise.reject(new DOMException('unbounded not granted', 'NotSupportedError'));
        return Promise.resolve(unboundedSpace);
      }
      return Promise.reject(new DOMException('unknown reference space ' + type, 'NotSupportedError'));
    };

    const anchors = has('anchors');
    const tracked = new Set();
    const makeAnchor = P => {
      const anchor = {
        anchorSpace: { _kind: 'anchor', _w: { pos: P.pos.slice(), q: P.q.slice() } },
        delete() {
          if (anchor._deleted) return;
          anchor._deleted = true;
          tracked.delete(anchor);
        },
        _w: { pos: P.pos.slice(), q: P.q.slice() },
      };
      if (persist) {
        anchor.requestPersistentHandle = () => {
          const handle = newHandle();
          const map = readPersist();
          map[handle] = { pos: anchor._w.pos.slice(), q: anchor._w.q.slice() };
          writePersist(map);
          return Promise.resolve(handle);
        };
      }
      tracked.add(anchor);
      return anchor;
    };
    if (anchors) {
      if (persist) {
        try {
          Object.defineProperty(ses, 'persistentAnchors', { configurable: true, enumerable: true, get: () => Object.keys(readPersist()) });
        } catch (e) { ses.persistentAnchors = Object.keys(readPersist()); }
        ses.restorePersistentAnchor = uuid => {
          const map = readPersist();
          const stored = map[uuid];
          if (!stored || !Array.isArray(stored.pos) || !Array.isArray(stored.q)) return Promise.reject(new Error('unknown persistent anchor'));
          return Promise.resolve(makeAnchor({ pos: stored.pos.slice(), q: qnorm(stored.q) }));
        };
        ses.deletePersistentAnchor = uuid => {
          const map = readPersist();
          if (Object.prototype.hasOwnProperty.call(map, uuid)) {
            delete map[uuid];
            writePersist(map);
          }
          return Promise.resolve();
        };
      }
    }
    if (has('hit-test')) ses.requestHitTestSource = () => Promise.resolve({ cancel() {} });

    const frame = {
      get session() { return ses; },
      get trackedAnchors() { return tracked; },
      getJointPose: (space) => {   // no joint poses, unless window.__xrmockJoints: then every joint sits at its hand's target-ray pose (a controller that tracks fingers)
        if (!window.__xrmockJoints || !space || !space.h) return null;
        const m = (window.__xrmockPoses || [])[space.h === 'left' ? 0 : 1];
        return m ? { transform: { matrix: new Float32Array(m) }, radius: 0.008 } : null;
      },
      getPose(space, base) {
        const baseW = poseInW(base || localFloorSpace, originW) || originW;
        if (space && space._kind === 'targetray') {
          const list = window.__xrmockPoses || [];
          const idx = space._wIndex != null ? space._wIndex : (space.h === 'left' ? 0 : 1);
          const m = list[idx];
          if (!m) return null;
          return xrPose(baseW, matToPose(Array.from(m)));
        }
        const P = poseInW(space, originW);
        if (!P) return null;
        return xrPose(baseW, P);
      },
      getViewerPose(refSpace) {
        // window.__xrmockHeadYaw turns the head about the vertical (as in xrmock.js); unset = looking down -Z as before
        const rv = { pos: [0, 1.6, 0], q: yawQuat(Number(window.__xrmockHeadYaw) || 0) };
        const tr = rigidObject(rv);
        const view = { eye: 'none', projectionMatrix: window.__xrmockPersp, transform: tr };
        return { views: [view], transform: tr, emulatedPosition: false };
      },
    };
    if (anchors) {
      frame.trackedAnchors = tracked;
      frame.createAnchor = (pose, space) => {
        const local = poseFromTransform(pose);
        if (!local) return Promise.reject(new Error('bad anchor pose'));
        const baseW = poseInW(space || localFloorSpace, originW) || originW;
        const P = compose(baseW, local);
        return Promise.resolve(makeAnchor(P));
      };
    }
    if (has('plane-detection')) frame.detectedPlanes = new Set();
    if (has('mesh-detection')) frame.detectedMeshes = new Set();
    if (has('depth-sensing')) ses.depthUsage = 'cpu-optimized';
    if (has('bounded-floor')) frame.boundsGeometry = boundedSpace.boundsGeometry;
    ses.resetEvent = true;

    if (typeof ses.requestAnimationFrame === 'function') {
      const origRAF = ses.requestAnimationFrame.bind(ses);
      ses.requestAnimationFrame = cb => origRAF((time, _oldFrame) => cb(time, frame));
    }
    // assign world indices to the target-ray spaces
    try {
      (ses.inputSources || []).forEach((s, i) => {
        if (s && s.targetRaySpace) { s.targetRaySpace._kind = 'targetray'; s.targetRaySpace._wIndex = i; }
      });
    } catch (e) { /* ignore */ }

    ses.__xrroomState = {
      getOrigin: () => originW,
      setOrigin: P => { originW = P; },
      fireReset: P => {
        const ev = { type: 'reset', transform: rigidObject(P) };
        resetHandlers.slice().forEach(fn => { try { fn(ev); } catch (e) { /* ignore */ } });
      },
    };
    if (activeSession) activeSession.originW = originW;
    return ses;
  }

  let activeSession = null;
  function wrapXr(xr) {
    if (!xr || xr.__xrroomWrapped || typeof xr.requestSession !== 'function') return xr;
    const origReq = xr.requestSession.bind(xr);
    const wrapped = new Proxy(xr, {
      get(target, prop, recv) {
        if (prop === '__xrroomWrapped') return true;
        if (prop === 'requestSession') {
          return (mode, opts) => Promise.resolve(origReq(mode, opts)).then(ses => {
            const cfg = window.__XRROOMS || {};
            decorateSession(ses, cfg);
            activeSession = ses;
            return ses;
          });
        }
        const v = Reflect.get(target, prop, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    return wrapped;
  }
  function install() {
    const xr = navigator.xr;
    if (!xr) return;
    const wrapped = wrapXr(xr);
    if (wrapped === xr) return;
    try {
      Object.defineProperty(navigator, 'xr', { configurable: true, enumerable: true, value: wrapped });
    } catch (e) { /* ignore */ }
    window.__xrroomReset = transform => {
      const ses = activeSession;
      if (!ses || !ses.__xrroomState) return false;
      let T = poseFromTransform(transform || {});
      const state = ses.__xrroomState;
      const old = state.getOrigin();
      if (!T) T = { pos: [0.2, 0, 0], q: [0, 0, 0, 1] };
      // new origin = old origin * inverse(transform) so ref_new = transform * ref_old
      const next = compose(old, invert({ pos: T.pos, q: T.q }));
      state.setOrigin(next);
      if (window.__XRROOMS) window.__XRROOMS.origin = { yaw: 2 * Math.atan2(next.q[1], next.q[3]), pos: next.pos.slice() };
      state.fireReset(T);
      return true;
    };
  }

  // Provide the projection matrix helper xrmock uses (persp) by capturing it from a live session's view is not possible before
  // request; compute the same standard perspective matrix here.
  window.__xrmockPersp = (function () {
    const f = 1 / Math.tan(Math.PI / 4), n = 0.05, fa = 100;
    return new Float32Array([f, 0, 0, 0, 0, f, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, (2 * fa * n) / (n - fa), 0]);
  })();

  if (navigator.xr && window.__XRMOCK && window.__XRMOCK.xr) {
    install();
  } else if (window.__XRMOCK && window.__XRMOCK.xr) {
    install();
  } else {
    // Allowed to run before xrmock: wait for the mock to install navigator.xr.
    let tries = 0;
    const timer = setInterval(() => {
      tries++;
      if (navigator.xr && window.__XRMOCK && window.__XRMOCK.xr) { clearInterval(timer); install(); }
      else if (tries > 200) clearInterval(timer);
    }, 5);
  }
})();
