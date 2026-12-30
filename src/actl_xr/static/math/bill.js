// the maths of the billboards on an orb's face (the harness glyph, the state badge) and the camera's near plane. Pure (no
// three, no DOM); the shader in scene/shaders.js (BILLBOARD eyeBasis, QUAD_VERT) does the same thing per vertex; tests/js/bill.test.mjs.
//
// The glyph is a quad `oz` orb radii in front of the orb's centre, toward the eye. Drawn in the VIEW plane (camRight / camUp, the old
// way) it tilts against the line of sight by the orb's angle off the view axis: close up and off centre (standing inside a big sphere)
// one half of the quad came nearer the eye and the other half sank behind the orb's surface, so part of the symbol took the orb's
// colour. Drawn facing the EYE (normal = toCam) every point of the quad is `oz` radii along toCam, and a sphere of radius R lies
// entirely at <= R along that axis: oz > 1 is never hidden from that eye, at any distance or angle.

// the camera near plane (m): three r170 hands camera.near to the XR session as depthNear (WebXRManager.updateCamera), so agents a
// few centimetres from the eyes are drawn; with a 24-bit depth buffer and far 100 m the depth step at 5 m is < 0.1 mm.
export const NEAR_M = 0.02;

export const FAR_M = 100;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// the eye-facing basis (the shader's eyeBasis): right = up x toCam, up' = toCam x right; camRight when toCam is along up
export function eyeBasis(toCam, camUp = [0, 1, 0], camRight = [1, 0, 0]) {
  let x = cross(camUp, toCam);
  if (dot(x, x) < 1e-6) x = camRight.slice();
  const r = norm(x);
  return { r, u: cross(toCam, r) };
}

// the world corners of a glyph quad: centre c, eye e, offsets (ox, oy, oz) and size in item units times k (the drawn item scale);
// basis 'eye' (the fix) or 'view' (the old view-plane quad, camRight / camUp given)
export function quadCorners({
  c,
  eye,
  ox = 0,
  oy = 0,
  oz,
  size,
  k = 1,
  basis = 'eye',
  camRight = [1, 0, 0],
  camUp = [0, 1, 0],
}) {
  const toCam = norm(sub(eye, c));
  const B = basis === 'eye' ? eyeBasis(toCam, camUp, camRight) : { r: camRight, u: camUp };
  const s = size * k,
    out = [];
  for (const [px, py] of [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
    [0, 0],
    [-0.5, 0],
    [0.5, 0],
    [0, -0.5],
    [0, 0.5],
  ]) {
    out.push(
      add(add(add(c, mul(toCam, oz * k)), mul(B.r, ox * k + px * s)), mul(B.u, oy * k + py * s)),
    );
  }
  return out;
}

// is the point p hidden from the eye by a sphere (centre c, radius R)? the segment eye -> p meets the sphere before p
export function hiddenBySphere(eye, p, c, R) {
  const d = sub(p, eye),
    L = Math.hypot(d[0], d[1], d[2]);
  if (L < 1e-9) return false;
  const u = mul(d, 1 / L),
    m = sub(eye, c);
  const b = dot(m, u),
    cc = dot(m, m) - R * R;
  const disc = b * b - cc;
  if (disc < 0) return false;
  const t = -b - Math.sqrt(disc);
  return t > 1e-9 && t < L - 1e-9;
}

// the share of the sample points of a glyph quad hidden by its own orb (0 = the whole symbol is visible)
export function hiddenShare(opts) {
  const pts = quadCorners(opts);
  const R = opts.R;
  return pts.filter((p) => hiddenBySphere(opts.eye, p, opts.c, R)).length / pts.length;
}

// a point is clipped by the near plane when it is nearer than NEAR_M along the view direction
export const nearClipped = (eye, fwd, p, near = NEAR_M) => dot(sub(p, eye), norm(fwd)) < near;
