// Poses read straight from the XRFrame's matrices (the real grip pose, whatever three.js does
// with hands). Pure, no three.js, node-tested.
const fin = (v) => typeof v === 'number' && Number.isFinite(v);

function isMat(m) {
  if (!m || typeof m.length !== 'number' || m.length < 16) return false;
  for (let i = 0; i < 16; i++) if (!fin(m[i])) return false;
  return true;
}

// rotation of the upper-left 3x3 as a unit quaternion; columns normalised so any scale is ignored
function rotOf(m) {
  const col = (o) => {
    const v = [m[o], m[o + 1], m[o + 2]];
    const l = Math.hypot(v[0], v[1], v[2]);
    return Number.isFinite(l) && l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : null;
  };
  const a = col(0),
    b = col(4),
    c = col(8);
  if (!a || !b || !c) return null;
  const r00 = a[0],
    r10 = a[1],
    r20 = a[2];
  const r01 = b[0],
    r11 = b[1],
    r21 = b[2];
  const r02 = c[0],
    r12 = c[1],
    r22 = c[2];
  const tr = r00 + r11 + r22;
  let x, y, z, w;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = 0.25 * s;
    x = (r21 - r12) / s;
    y = (r02 - r20) / s;
    z = (r10 - r01) / s;
  } else if (r00 > r11 && r00 > r22) {
    const s = Math.sqrt(1 + r00 - r11 - r22) * 2;
    w = (r21 - r12) / s;
    x = 0.25 * s;
    y = (r01 + r10) / s;
    z = (r02 + r20) / s;
  } else if (r11 > r22) {
    const s = Math.sqrt(1 + r11 - r00 - r22) * 2;
    w = (r02 - r20) / s;
    x = (r01 + r10) / s;
    y = 0.25 * s;
    z = (r12 + r21) / s;
  } else {
    const s = Math.sqrt(1 + r22 - r00 - r11) * 2;
    w = (r10 - r01) / s;
    x = (r02 + r20) / s;
    y = (r12 + r21) / s;
    z = 0.25 * s;
  }
  const l = Math.hypot(x, y, z, w);
  if (!Number.isFinite(l) || l <= 1e-12) return null;
  return [x / l, y / l, z / l, w / l];
}

function mulQ(a, b) {
  const [ax, ay, az, aw] = a,
    [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

function rotQ(q, v) {
  const [x, y, z, w] = q,
    [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy),
    ty = 2 * (z * vx - x * vz),
    tz = 2 * (x * vy - y * vx);
  return [
    vx + w * tx + y * tz - z * ty,
    vy + w * ty + z * tx - x * tz,
    vz + w * tz + x * ty - y * tx,
  ];
}

// m: a column-major 4x4 (16 numbers) of the pose in the reference space; parent: the grip object's parent matrixWorld (16) | null
// -> {pos: [3], rot: [4]} (world), or null for non-finite input. rot from the rotation part (normalised; scale ignored)
export function poseFromMatrix(m, parent = null) {
  if (!isMat(m)) return null;
  let pos = [m[12], m[13], m[14]];
  let rot = rotOf(m);
  if (!rot) return null;
  if (parent != null) {
    if (!isMat(parent)) return null;
    const prot = rotOf(parent);
    if (!prot) return null;
    const ppos = [parent[12], parent[13], parent[14]];
    const rp = rotQ(prot, pos);
    pos = [rp[0] + ppos[0], rp[1] + ppos[1], rp[2] + ppos[2]];
    rot = mulQ(prot, rot);
  }
  return { pos, rot };
}

// frame: an XRFrame-like {getPose(space, ref)}; -> {pos, rot} | null (getPose throws or returns null -> null)
export function framePose(frame, space, refSpace, parent = null) {
  if (!frame || typeof frame.getPose !== 'function') return null;
  let pose;
  try {
    pose = frame.getPose(space, refSpace);
  } catch {
    return null;
  }
  if (!pose || !pose.transform) return null;
  return poseFromMatrix(pose.transform.matrix, parent);
}

export const pureHand = (src) =>
  !!(src && src.hand) &&
  !(src.gamepad && Array.isArray(src.gamepad.buttons) && src.gamepad.buttons.length >= 2);
