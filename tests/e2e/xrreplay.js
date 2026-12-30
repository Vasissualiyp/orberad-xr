// Replay of a moveset (rows as input/rec.js records them, decoded to absolute) into the live XR mock.
// An init script loaded AFTER xrmock.js. It uses the mock's hooks: window.__xrmockBeforeFrame (called at the start of every frame),
// __xrmockHead, __xrmockPoses, __xrmockGrips, __xrmockJoints, __xrmockPad, __xrmockFire, __xrmockDrop, __xrmockNone.
//
//   __xrreplay.load(m)          m = {frames: [[31 ints]...], rate, dur}  (absolute rows, replay.py), quirks via m.quirks
//   __xrreplay.start(speed, o)  begin at the next frame; o.virtual (default true) = a VIRTUAL clock: Date.now / performance.now advance
//                               o.frameMs (default 33) per frame whatever the machine does, so a loaded host replays the same frames;
//                               o.virtual = false: the real clock (plus the mock's warp); o.steps = [ms, …] = frames of those
//                               lengths in turn, over and over (a session whose frame times jitter), in place of o.frameMs
//   __xrreplay.runTo(ms)        run frames now (the mock's runNow, no timer wait) until the replay clock reaches ms or the end
//   __xrreplay.state()          {row, t, done, frames}
//   __xrreplay.stop()
// Row fields (input/rec.js FIELDS): t hx hy hz hyaw then per hand src x y z qx qy qz qw btn sx sy trig grip
// (mm, quaternion x1000, stick/trig/grip x100, btn = bit mask). Sample and hold: the row with the largest t <= replay clock.
(function () {
  const HAND = 13, OFF = [5, 5 + HAND];
  let M = null, rows = [], Q = {}, started = false, speed = 1, t0 = 0, vclock = null, done = false, frames = 0, row = -1;
  let prevBtn = [0, 0], zeros = [0, 0], dropped = [false, false], lastPad = [null, null], dropsDone = new Set();
  let rnd = null;
  const realNow = Date.now.bind(Date), realPerf = performance.now.bind(performance);

  function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // quaternion (x, y, z, w) + position (m) -> column-major 4x4
  function mat(q, p) {
    let [x, y, z, w] = q; const n = Math.hypot(x, y, z, w) || 1; x /= n; y /= n; z /= n; w /= n;
    return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
      2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
      2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, p[0], p[1], p[2], 1];
  }
  const arr2 = (a) => (Array.isArray(a) ? a.slice() : [null, null]);

  function pick(tr) {
    // the last row with t <= tr (rows are sorted by t)
    let lo = 0, hi = rows.length - 1, r = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (rows[mid][0] <= tr) { r = mid; lo = mid + 1; } else hi = mid - 1; }
    return r;
  }

  function applyRow(r, tr) {
    const R = rows[r];
    if (R[1] || R[2] || R[3] || R[4]) window.__xrmockHead = { pos: [R[1] / 1000, R[2] / 1000, R[3] / 1000], yaw: R[4] / 1000 };
    const poses = arr2(window.__xrmockPoses), grips = arr2(window.__xrmockGrips), joints = arr2(window.__xrmockJoints);
    const staleFrame = Q.stalePad > 0 && rnd() < Q.stalePad;
    for (let i = 0; i < 2; i++) {
      const o = OFF[i], src = R[o];
      if (!src) {
        poses[i] = null; grips[i] = null; joints[i] = null;
        zeros[i]++;
        if (zeros[i] === 3 && !dropped[i] && typeof window.__xrmockDrop === 'function') { dropped[i] = true; window.__xrmockDrop(i, 50); }
        prevBtn[i] = 0;
        continue;
      }
      zeros[i] = 0; dropped[i] = false;
      const m = mat([R[o + 4] / 1000, R[o + 5] / 1000, R[o + 6] / 1000, R[o + 7] / 1000], [R[o + 1] / 1000, R[o + 2] / 1000, R[o + 3] / 1000]);
      poses[i] = m;
      if (src === 1) { grips[i] = m; joints[i] = null; }
      else if (src === 2) { joints[i] = m; grips[i] = null; }
      else { grips[i] = null; joints[i] = null; }
      const btn = R[o + 8], sx = R[o + 9] / 100, sy = R[o + 10] / 100;
      if (!staleFrame || !lastPad[i]) {
        const buttons = {};
        for (let k = 0; k < 7; k++) buttons[k] = !!(btn & (1 << k));
        window.__xrmockPad(i, { buttons, axes: [0, 0, sx, sy] });
        lastPad[i] = { btn, sx, sy };
      }
      const pb = prevBtn[i];
      if ((btn & 1) && !(pb & 1)) window.__xrmockFire(i, 'selectstart');
      if (!(btn & 1) && (pb & 1)) window.__xrmockFire(i, 'selectend');
      if ((btn & 2) && !(pb & 2)) window.__xrmockFire(i, 'squeezestart');
      if (!(btn & 2) && (pb & 2)) window.__xrmockFire(i, 'squeezeend');
      prevBtn[i] = btn;
    }
    window.__xrmockPoses = poses;
    window.__xrmockGrips = grips;
    if (joints.some(Boolean) || Array.isArray(window.__xrmockJoints)) window.__xrmockJoints = joints;
    // explicit quirks at replay time: dropMs [[at, hand, ms]], none [[at, hand, ms]] (handedness 'none' for ms), renew, handMode
    (Q.dropMs || []).forEach((d, k) => {
      if (!dropsDone.has('d' + k) && tr >= d[0]) { dropsDone.add('d' + k); window.__xrmockDrop(d[1], d[2]); }
    });
    (Q.none || []).forEach((d, k) => {
      if (tr >= d[0] && !dropsDone.has('n' + k)) { dropsDone.add('n' + k); window.__xrmockNone(d[1], true); }
      if (tr >= d[0] + d[2] && !dropsDone.has('e' + k)) { dropsDone.add('e' + k); window.__xrmockNone(d[1], false); }
    });
    // renew (both sources replaced by new objects in one change event, see xrmock renew),
    // handMode [[at, ms]] (pure hands for ms, then the controllers again)
    // renew [[at, {swap}, noneMs]]: the new sources read 'none' until at + noneMs on the replay clock
    (Q.renew || []).forEach((d, k) => {
      if (!dropsDone.has('r' + k) && tr >= d[0]) { dropsDone.add('r' + k); window.__xrmockRenew({ ...(d[1] || {}), none: d[2] > 0 }); }
      if (d[2] > 0 && !dropsDone.has('t' + k) && tr >= d[0] + d[2]) { dropsDone.add('t' + k); window.__xrmockTell(); }
    });
    (Q.handMode || []).forEach((d, k) => {
      if (tr >= d[0] && !dropsDone.has('h' + k)) { dropsDone.add('h' + k); window.__xrmockHandMode(true); }
      if (tr >= d[0] + d[1] && !dropsDone.has('g' + k)) { dropsDone.add('g' + k); window.__xrmockHandMode(false); }
    });
  }

  function clockNow() { return vclock ? vclock.base + vclock.at : realPerf(); }

  function before(nowMs) {
    if (!started || done) return;
    if (vclock) vclock.at += vclock.steps[vclock.n++ % vclock.steps.length];
    const now = vclock ? clockNow() : nowMs;
    if (t0 === null) t0 = now;
    const tr = (now - t0) * speed;
    frames++;
    const r = pick(tr);
    if (r >= 0) { row = r; applyRow(r, tr); }
    if (tr >= (M.dur != null ? M.dur : rows.length ? rows[rows.length - 1][0] : 0) && r >= rows.length - 1) done = true;
  }

  const api = {
    load(m) {
      M = m; rows = (m.frames || []).map(r => r.slice()); Q = m.quirks || {};
      started = false; done = false; frames = 0; row = -1; zeros = [0, 0]; dropped = [false, false]; prevBtn = [0, 0]; lastPad = [null, null];
      dropsDone = new Set(); rnd = mulberry32(Number(Q.seed) || 1);
      return rows.length;
    },
    start(sp, o) {
      speed = Number(sp) > 0 ? Number(sp) : 1;
      const virt = !o || o.virtual !== false;
      vclock = null;
      if (virt) {
        const steps = (o && o.steps) || [Number(o && o.frameMs) || 33];
        vclock = { base: realPerf(), baseDate: realNow(), n: 0, at: 0, steps };
        const fromV = () => vclock ? vclock.baseDate + vclock.at : null;
        Date.now = () => (vclock ? fromV() : realNow());
        performance.now = () => (vclock ? clockNow() : realPerf());
      }
      t0 = null; started = true; done = false;
      window.__xrmockBeforeFrame = before;
      return true;
    },
    // run the mock's frames at once (no 16 ms timer) until the replay clock is at ms (or the replay is over)
    async runTo(ms, maxFrames) {
      let k = 0;
      while (started && !done && k < (maxFrames || 20000)) {
        const tr = t0 === null ? 0 : ((vclock ? clockNow() : realPerf()) - t0) * speed;
        if (tr >= ms) break;
        const l = (window.__xrmockSessions || []).filter(s => s.runNow); const s = l[l.length - 1];
        if (!s) break;
        if (!s.runNow()) await new Promise(r => setTimeout(r, 4));
        await new Promise(r => setTimeout(r, 0));
        k++;
      }
      return api.state();
    },
    state() { return { row, t: t0 === null ? 0 : Math.round(((vclock ? clockNow() : realPerf()) - t0) * speed), done, frames, rows: rows.length }; },
    stop() {
      started = false;
      if (vclock) {   // hand the clock back to the real one without a jump
        const v = vclock, off = (v.base + v.at) - realPerf(), offD = (v.baseDate + v.at) - realNow();
        vclock = null;
        Date.now = () => realNow() + offD; performance.now = () => realPerf() + off;
      }
      if (window.__xrmockBeforeFrame === before) window.__xrmockBeforeFrame = null;
    },
  };
  window.__xrreplay = api;
})();
