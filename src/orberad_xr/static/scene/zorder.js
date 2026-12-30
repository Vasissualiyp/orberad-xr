// draw order of the translucent fleet layers against everything else. Pure helpers (no three.js), used by the scene's frame.
// three.js sorts transparent objects by renderOrder FIRST and by distance only inside one renderOrder, and the group glass (shells,
// aura, glyphs, labels) writes no depth, so with the old orders (shell 2) every panel and room overlay drawn after it painted
// over a sphere that was nearer to the eye. The fleet glass now sits after every depth-WRITING thing (panels, solid kind objects:
// those hide a sphere behind them by the depth test and a sphere in front blends over them), and the depth-NON-writing overlays
// (room markers, kind overlays) are put before or after the glass by a ray test per overlay: before when a sphere is in front.
export const FLEET = { shell: 30, thread: 31, aura: 31, glyph: 32, label: 33 };

export const NEAR_SHIFT = 40; // an overlay nearer than the glass: drawn after it (original order + 40, still ordered among themselves)

export const OVERLAY_MIN = 5.5; // overlays below this (sky, floor, boundary, motes, orbs, panels) are never touched

export const OVERLAY_MAX = 29; // at/above FLEET.shell the object is fleet or an always-on-top item (beams 999)

export const TOP_SHIFT = 100; // depthTest-off items (hit highlights, cones) must stay over the glass too

// 'near' = classified by the ray test, 'top' = fixed above the glass, null = leave alone
export function classify(m) {
  if (!m || !m.transparent) return null;
  const o = m.renderOrder;
  if (!(o >= OVERLAY_MIN && o <= OVERLAY_MAX)) return null;
  if (m.depthTest === false) return 'top';
  if (m.depthWrite) return null; // writers are occluded and occlude by depth, order 5-6 is already right
  return 'near';
}

// First hit distance of the ray eye -> p (p itself at distance |p-eye|) with the sphere (c, r), or Infinity.
export function sphereHit(eye, dir, c, r) {
  const ox = eye[0] - c[0],
    oy = eye[1] - c[1],
    oz = eye[2] - c[2];
  const b = ox * dir[0] + oy * dir[1] + oz * dir[2];
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc);
  const t0 = -b - s,
    t1 = -b + s;
  if (t1 < 0) return Infinity;
  return t0 >= 0 ? t0 : 0;
}

// Is some shell between the eye and p (its front surface nearer than p)? Then p belongs under the glass.
export function glassInFront(eye, p, shells) {
  const dx = p[0] - eye[0],
    dy = p[1] - eye[1],
    dz = p[2] - eye[2];
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-6) return false;
  const dir = [dx / d, dy / d, dz / d];
  for (const s of shells) {
    const t = sphereHit(eye, dir, s.c, s.r);
    if (t < d - 1e-4) return true;
  }
  return false;
}

// The renderOrder an overlay of class `cls` and original order `o0` gets this frame.
export function orderFor(cls, o0, inFront) {
  if (cls === 'top') return o0 + TOP_SHIFT;
  return inFront ? o0 : o0 + NEAR_SHIFT;
}
