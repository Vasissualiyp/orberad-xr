import { qinv, qrot } from '../math/near.js';

export const GRAB = { maxSpeed: 12, holdFrames: 30, legacy: 0, releaseGraceMs: 150 };

// The two-hand release grace window (no carry-on while it runs; a release inside it drops the body
// where the pinch left it with zero velocity).
export function graceBegin(now, P = GRAB) {
  const ms = Number(P && P.releaseGraceMs);
  if (!(ms > 0)) return null;
  return { until: Number(now) + ms };
}

export function inGrace(gr, now) {
  return !!gr && Number(now) < gr.until;
}

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

const ok3 = (v) => Array.isArray(v) && v.length === 3 && fin(v[0]) && fin(v[1]) && fin(v[2]);

const ok4 = (v) =>
  Array.isArray(v) && v.length === 4 && fin(v[0]) && fin(v[1]) && fin(v[2]) && fin(v[3]);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

// pose: {pos: [x,y,z], rot: [x,y,z,w], src: 'grip'|'hand'|'ray'|null, t: ms}
export function poseOk(pose) {
  if (!pose || typeof pose !== 'object') return false;
  if (!ok3(pose.pos) || !ok4(pose.rot)) return false;
  const n = Math.hypot(pose.rot[0], pose.rot[1], pose.rot[2], pose.rot[3]);
  return n >= 0.9 && n <= 1.1;
}

// the first valid pose of grip, hand, ray (or the wanted one only; never another source), with its src set
export function pickPose(poses, want = null) {
  const ps = poses && typeof poses === 'object' ? poses : {};
  const keys = want == null ? ['grip', 'hand', 'ray'] : [want];
  for (const k of keys) {
    const p = ps[k];
    if (poseOk(p)) return { ...p, src: k };
  }
  return null;
}

export function grabBegin(pose, objPos, P = GRAB) {
  if (!poseOk(pose) || !ok3(objPos)) return null;
  const local = qrot(qinv(pose.rot), sub(objPos, pose.pos));
  const p = pose.pos.slice(0, 3),
    r = pose.rot.slice(0, 4);
  return {
    local,
    src: pose.src || null,
    last: { pos: p, rot: r, t: pose.t },
    objPos: objPos.slice(0, 3),
    bad: 0,
  };
}

export function grabFollow(st, pose, P = GRAB) {
  const s = {
    ...st,
    local: st.local.slice(0, 3),
    last: { ...st.last },
    objPos: st.objPos.slice(0, 3),
    bad: Number(st.bad) || 0,
  };
  const ok = poseOk(pose);
  const followPos = () => {
    const d = qrot(pose.rot, s.local);
    return add(pose.pos, d);
  };
  const reject = (why) => {
    s.bad = (Number(st.bad) || 0) + 1;
    if (s.bad > P.holdFrames && ok) {
      const pos = followPos();
      if (ok3(pos)) {
        s.last = { pos: pose.pos.slice(0, 3), rot: pose.rot.slice(0, 4), t: pose.t };
        s.objPos = pos.slice(0, 3);
        s.bad = 0;
        return { st: s, pos: pos.slice(0, 3), ok: true, why: 'rebase' };
      }
    }
    return { st: s, pos: s.objPos.slice(0, 3), ok: false, why };
  };
  if (!ok) return reject('bad');
  if (s.src && pose.src && pose.src !== s.src) return reject('src');
  const raw = (Number(pose.t) - Number(s.last.t)) / 1000;
  const dt = Math.max(Number.isFinite(raw) ? raw : 0, 1 / 90);
  const jump = Math.hypot(
    pose.pos[0] - s.last.pos[0],
    pose.pos[1] - s.last.pos[1],
    pose.pos[2] - s.last.pos[2],
  );
  if (jump > P.maxSpeed * dt) return reject('jump');
  const pos = followPos();
  if (!ok3(pos)) return reject('bad');
  s.last = { pos: pose.pos.slice(0, 3), rot: pose.rot.slice(0, 4), t: pose.t };
  s.objPos = pos.slice(0, 3);
  s.bad = 0;
  return { st: s, pos: pos.slice(0, 3), ok: true, why: 'ok' };
}

// move the object `d` metres along the pose's -Z (forward) axis; it stays at least 0.05 m from the pose's origin
export function grabPush(st, d) {
  const local = st.local.slice(0, 3);
  const prev = local.slice();
  local[2] -= Number(d) || 0;
  const l = Math.hypot(local[0], local[1], local[2]);
  if (l < 0.05) {
    const pl = Math.hypot(prev[0], prev[1], prev[2]);
    if (pl > 1e-9) {
      const k = 0.05 / pl;
      local[0] = prev[0] * k;
      local[1] = prev[1] * k;
      local[2] = prev[2] * k;
    } else {
      local[0] = 0;
      local[1] = 0;
      local[2] = -0.05;
    }
  }
  return { ...st, local, last: { ...st.last }, objPos: st.objPos.slice(0, 3) };
}

// the object in the pose's frame (for the tests and the log)
export function relTo(pose, pos) {
  return qrot(qinv(pose.rot), sub(pos, pose.pos));
}

// the two-hand gesture reads each hand from ONE pose source fixed when it begins (like the rigid grab above). A frame
// where either hand has no valid pose of its source, or jumps faster than maxSpeed, holds the sphere (`poses` null: a grip dropout
// used to hand that hand's pose to the target ray, 4-6 cm and ~40 degrees away, and the sphere jumped and spun for the frame). After
// holdFrames bad frames the poses are accepted again as a 'rebase': the caller begins the solve again from the sphere as it is.
// poses: [{grip, hand, ray}, {grip, hand, ray}] (posesOf for each hand)
export function twoBegin(poses) {
  const ps = Array.isArray(poses) ? poses : [];
  const a = pickPose(ps[0]),
    b = pickPose(ps[1]);
  if (!a || !b) return null;
  return {
    src: [a.src, b.src],
    last: [
      { pos: a.pos.slice(0, 3), t: a.t },
      { pos: b.pos.slice(0, 3), t: b.t },
    ],
    bad: 0,
    poses: [a, b],
  };
}

// -> {st, poses: [A, B] | null, why: 'ok' | 'bad' | 'src' | 'jump' | 'rebase'}
export function twoFollow(st, poses, P = GRAB) {
  const ps = Array.isArray(poses) ? poses : [];
  let why = 'ok';
  const out = [0, 1].map((i) => {
    const p = pickPose(ps[i], st.src[i]);
    if (!p) {
      if (why === 'ok') why = pickPose(ps[i]) ? 'src' : 'bad';
      return null;
    }
    const raw = (Number(p.t) - Number(st.last[i].t)) / 1000;
    const dt = Math.max(Number.isFinite(raw) ? raw : 0, 1 / 90);
    const l = st.last[i].pos;
    if (Math.hypot(p.pos[0] - l[0], p.pos[1] - l[1], p.pos[2] - l[2]) > P.maxSpeed * dt) {
      if (why === 'ok') why = 'jump';
      return null;
    }
    return p;
  });
  if (out[0] && out[1]) {
    return {
      st: {
        src: st.src.slice(),
        last: out.map((p) => ({ pos: p.pos.slice(0, 3), t: p.t })),
        bad: 0,
      },
      poses: out,
      why: 'ok',
    };
  }
  const bad = (Number(st.bad) || 0) + 1;
  if (bad > P.holdFrames) {
    const nb = twoBegin(ps);
    if (nb) return { st: { src: nb.src, last: nb.last, bad: 0 }, poses: nb.poses, why: 'rebase' };
  }
  return {
    st: { src: st.src.slice(), last: st.last.map((x) => ({ pos: x.pos.slice(), t: x.t })), bad },
    poses: null,
    why,
  };
}
