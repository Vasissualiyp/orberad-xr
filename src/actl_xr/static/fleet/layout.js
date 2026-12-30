import { D, LAYOUT3D, LIMITS, hash01 } from '../kernel/dims.js';
import { TAU, cloneSpace, dist3, fibSphere, finite, isObj, r4 } from '../math/geom.js';
import { qrot } from '../math/near.js';

export const cmpS = (a, b) => {
  const x = String(a == null ? '' : a),
    y = String(b == null ? '' : b);
  return x < y ? -1 : x > y ? 1 : 0;
};

// Radius from content: a bead when empty, then a curve with a visible step between 1, 3, 8 and 20 agents (0.2, 0.36, 0.49, 0.68 m).
export function groupRadius(count, { loose = false, focus = false } = {}) {
  const n = Math.max(0, Number(count) || 0);
  const base = n < 1 ? D.beadR : Math.min(D.groupRMax, D.groupR1 + D.groupRk * Math.sqrt(n - 1));
  return r4(base * (loose && n >= 1 ? D.looseScale : 1) * (focus && n >= 1 ? D.focusGrow : 1));
}

// Orbs shrink in a crowded sphere so neighbours stay apart (1 up to D.crowdN agents, then sqrt(crowdN / n), at least crowdMin).
export const crowdScale = (n) =>
  r4(Math.max(D.crowdMin, Math.min(1, Math.sqrt(D.crowdN / Math.max(1, Number(n) || 0)))));

// The spin layer of each of groupSpots' n items: 1 the agents' layer, 2 the inner cloud.
export function spotLayers(n) {
  const out = [];
  if (n <= 0) return out;
  if (n === 1) return [2];
  const inner = n > 12 ? Math.round(n * 0.3) : 0;
  for (let i = 0; i < n; i++) out.push(i < inner ? 2 : 1);
  return out;
}

// The ring radius of a project with m ring members around its crystal: members ~0.13 m apart, clear of the crystal (a master's frame is
// D.frameW master radii wide) by an orb and a gap.
export const projectRingR = (m, master = false) => {
  const clear = master
    ? D.orbR * D.masterScale * D.frameW * Math.max(1, D.frameH) + D.orbR + 0.04
    : D.projectRing;
  return r4(Math.max(clear, (Math.max(1, m) * 0.13) / (2 * Math.PI)));
};

// m project ring members on a spherical cap around the project head (group-local before yaw)
export function capSpots(m, head, rinMax, clearR, pid, P = LAYOUT3D) {
  const n = Math.max(0, Math.floor(Number(m) || 0));
  const H =
    Array.isArray(head) && head.length >= 3 && head.slice(0, 3).every(finite)
      ? head.slice(0, 3)
      : [0, 0, 0];
  const cap = finite(Number(P.capDeg))
    ? (Math.max(0, Math.min(180, Number(P.capDeg))) * Math.PI) / 180
    : Math.PI;
  const oneMinusCos = 1 - Math.cos(cap);
  const gap = finite(Number(P.gap)) ? Number(P.gap) : 0;
  const spread = finite(Number(P.spread)) ? Number(P.spread) : 1;
  const clear = finite(Number(clearR)) ? Number(clearR) : 0;
  const arc = gap * Math.sqrt(n / Math.max(1e-9, TAU * oneMinusCos));
  const rho = r4(Math.max(0, spread * Math.max(clear, arc)));
  if (!n) return { rho, pts: [] };
  const hlen = Math.hypot(H[0], H[1], H[2]);
  const nh = hlen < 1e-3 ? [0, 0, 1] : [H[0] / hlen, H[1] / hlen, H[2] / hlen];
  const cr = [nh[2], 0, -nh[0]];
  const cl = Math.hypot(cr[0], cr[1], cr[2]);
  const e1 = cl < 1e-6 ? [1, 0, 0] : [cr[0] / cl, cr[1] / cl, cr[2] / cl];
  const e2 = [
    nh[1] * e1[2] - nh[2] * e1[1],
    nh[2] * e1[0] - nh[0] * e1[2],
    nh[0] * e1[1] - nh[1] * e1[0],
  ];
  const phi0 = TAU * hash01(pid);
  const rmax = finite(Number(rinMax)) ? Number(rinMax) : Infinity;
  const pts = [];
  for (let j = 0; j < n; j++) {
    const zj = 1 - (oneMinusCos * (j + 0.5)) / n;
    const rj = Math.sqrt(Math.max(0, 1 - zj * zj));
    const phij = phi0 + j * 2.399963229728653;
    const cj = Math.cos(phij),
      sj = Math.sin(phij);
    const dx = (rj * cj * e1[0] + rj * sj * e2[0] + zj * nh[0]) * rho;
    const dy = (rj * cj * e1[1] + rj * sj * e2[1] + zj * nh[1]) * rho;
    const dz = (rj * cj * e1[2] + rj * sj * e2[2] + zj * nh[2]) * rho;
    let px = H[0] + dx,
      py = H[1] + dy,
      pz = H[2] + dz;
    const plen = Math.hypot(px, py, pz);
    if (plen > rmax && plen > 1e-12) {
      const k = rmax / plen;
      px *= k;
      py *= k;
      pz *= k;
    }
    pts.push([r4(px), r4(py), r4(pz)]);
  }
  return { rho, pts };
}

// Where the items of a group sit inside its sphere of radius r (local offsets, before the group's yaw; local +z faces the user): one
// item at the centre; up to six on a ring facing the user (none hides another); more as a cloud on one or two shells (30 % inside)
// squashed in depth (z * D.depthSquash) so fewer orbs line up behind each other. `sizes` are the items' own radii (an orb, or a
// project's ring + orb), so every item stays inside the shell; neighbours stay >= 0.1 m apart up to 150 agents.
export function groupSpots(sizes, r, P = LAYOUT3D) {
  const list = Array.isArray(sizes) ? sizes : [];
  const n = list.length;
  if (!n) return [];
  if (n === 1) return [[0, 0, 0]];
  const big = Math.max(...list.map((x) => Number(x) || 0));
  const rin = Math.max(0.06, r - big - 0.03);
  const out = [];
  if (n <= 6) {
    const R = rin * (n === 2 ? 0.62 : 0.78);
    if (P.on) {
      const rz = Math.max(0, Math.min(1, finite(Number(P.ringZ)) ? Number(P.ringZ) : 0));
      const c = Math.sqrt(Math.max(0, 1 - rz * rz));
      for (let i = 0; i < n; i++) {
        const a = Math.PI / 2 + (TAU * i) / n + (n === 2 ? Math.PI / 2 : 0);
        out.push([r4(R * c * Math.cos(a)), r4(R * c * Math.sin(a)), r4((i % 2 ? -1 : 1) * rz * R)]);
      }
      return out;
    }
    for (let i = 0; i < n; i++) {
      const a = Math.PI / 2 + (TAU * i) / n + (n === 2 ? Math.PI / 2 : 0);
      out.push([r4(R * Math.cos(a)), r4(R * Math.sin(a)), r4((i % 2 ? -1 : 1) * 0.04 * R)]);
    }
    return out;
  }
  const shells =
    n <= 12
      ? [{ k: n, R: rin * 0.85 }]
      : [
          { k: Math.round(n * 0.3), R: rin * 0.45 },
          { k: n - Math.round(n * 0.3), R: rin },
        ];
  for (const sh of shells)
    for (const d of fibSphere(sh.k))
      out.push([r4(d[0] * sh.R), r4(d[1] * sh.R), r4(d[2] * sh.R * D.depthSquash)]);
  return out;
}

export function colourOf(value, fn) {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(value)) return value;
  if (typeof fn === 'function') {
    try {
      const c = fn(value);
      if (typeof c === 'string' && c) return c;
    } catch {
      /* fall through */
    }
  }
  return '#8b93a3';
}

export function modelPlace(p) {
  return {
    pos: p.pos.map(r4),
    rot: (Array.isArray(p.rot) ? p.rot : [0, 0, 0, 1]).map(r4),
    space: cloneSpace(p.space === undefined ? 'local-floor' : p.space),
    ...(finite(p.scale) ? { scale: clampScale(p.scale) } : {}),
  };
}

// A group's pinch-zoom scale, part of its saved place.
export const clampScale = (s) =>
  r4(Math.max(D.scaleMin, Math.min(D.scaleMax, finite(Number(s)) ? Number(s) : 1)));

// The web graph's circle centres: stored ones, the rest like the web graph places new circles (golden spiral, in order):
// them in order on a golden-angle spiral around the stored ones' centroid (its overlap pass does not change the order we use).
export function graphPlaces(groups, stored) {
  const st = isObj(stored) ? stored : {};
  const has = (g) => isObj(st[g.id]) && finite(st[g.id].x) && finite(st[g.id].y);
  const fixed = groups.filter(has).map((g) => st[g.id]);
  const cx = fixed.length ? fixed.reduce((a, c) => a + c.x, 0) / fixed.length : 0,
    cy = fixed.length ? fixed.reduce((a, c) => a + c.y, 0) / fixed.length : 0;
  const step =
    1.1 *
    (2 * (groups.reduce((a, g) => a + 56 + 14 * Math.sqrt(g.n || 0), 0) / (groups.length || 1)) +
      32);
  let k = 0;
  return groups.map((g) => {
    if (has(g)) return [st[g.id].x, st[g.id].y];
    const a = k * 2.399963229728653,
      d = step * Math.sqrt(k + 0.5) * 0.8;
    k++;
    return [cx + d * Math.cos(a), cy + d * Math.sin(a)];
  });
}

export const isNeeds = (state) => state === 'needs_permission' || state === 'waiting_input';

// Names that show: needs-you first, the focused group's (its nearest 40 to `head` when it is crowded), hovered ones.
export function labelSet(model, { focusGid = null, hoverIds = [], head = null } = {}) {
  const out = [];
  const seen = new Set();
  const add = (id) => {
    if (typeof id !== 'string' || !id || seen.has(id)) return;
    seen.add(id);
    out.push(id);
  };
  const agents = model && Array.isArray(model.agents) ? model.agents : [];
  const known = new Set(agents.map((a) => a.id));
  for (const a of agents) if (a.needs) add(a.id);
  if (focusGid != null) {
    let mine = agents.filter((a) => a.gid === focusGid);
    if (mine.length > 40 && Array.isArray(head))
      mine = mine
        .slice()
        .sort((a, b) => dist3(a.pos, head) - dist3(b.pos, head) || cmpS(a.id, b.id))
        .slice(0, 40);
    for (const a of mine) add(a.id);
  }
  let hovers = [];
  if (typeof hoverIds === 'string') hovers = [hoverIds];
  else if (hoverIds && typeof hoverIds[Symbol.iterator] === 'function') hovers = [...hoverIds];
  for (const id of hovers) if (known.has(id)) add(id);
  return out.slice(0, LIMITS.labels);
}

// drops are judged against the spheres where they are DRAWN (their physics bodies: a thrown, carried, pulled or scaled
// sphere is not at its saved home), so an agent let go inside the sphere it is seen in is never "outside every group" (which started
// the new-group flow). `drawn`: gid -> {pos, s}. Projects move with their group. Pure.
export function drawnModel(model, drawn) {
  if (!model || !drawn) return model;
  const get = (gid) => (drawn instanceof Map ? drawn.get(gid) : drawn[gid]) || null;
  const delta = {};
  const groups = (Array.isArray(model.groups) ? model.groups : []).map((g) => {
    const b = g && get(g.id);
    if (!b || !Array.isArray(b.pos) || !g.place || !Array.isArray(g.place.pos)) return g;
    delta[g.id] = [0, 1, 2].map((i) => b.pos[i] - g.place.pos[i]);
    // q (the three layer quaternions of the sphere's turn) rides along: offsets are judged through the drawn transform
    // br (the breathing of layers 1 and 2) rides along too
    return {
      ...g,
      place: { ...g.place, pos: b.pos.slice(0, 3) },
      scale: finite(b.s) && b.s > 0 ? b.s : g.scale,
      ...(Array.isArray(b.q) && b.q.length === 3
        ? { q: b.q.map((x) => (Array.isArray(x) ? x.slice(0, 4) : null)) }
        : {}),
      ...(Array.isArray(b.br) && b.br.length === 3 && b.br.every(finite)
        ? { br: b.br.slice(0, 3) }
        : {}),
    };
  });
  const byId = new Map(groups.map((g) => [g.id, g]));
  const homeOf = new Map(
    (Array.isArray(model.groups) ? model.groups : []).map((g) => [
      g.id,
      g && g.place && g.place.pos,
    ]),
  );
  const projects = (Array.isArray(model.projects) ? model.projects : []).map((p) => {
    const d = p && delta[p.gid];
    if (!d || !Array.isArray(p.pos)) return p;
    // a crystal is drawn at centre + R(q[layer]) * (home position - group home) * scale, like every body-bound item
    const g = byId.get(p.gid),
      home = homeOf.get(p.gid),
      s = g && finite(g.scale) && g.scale > 0 ? g.scale : 1;
    const layer = Number.isFinite(p.layer) ? p.layer : 1;
    const q = g && Array.isArray(g.q) ? g.q[layer] : null;
    const br =
      g && Array.isArray(g.br) && g.br.length === 3 && g.br.every(finite)
        ? Number(g.br[layer]) || 0
        : 0;
    if (
      g &&
      Array.isArray(home) &&
      (s !== 1 || br !== 0 || (Array.isArray(q) && q.length === 4 && q.every(finite)))
    ) {
      let rel = [p.pos[0] - home[0], p.pos[1] - home[1], p.pos[2] - home[2]];
      if (Array.isArray(q) && q.length === 4 && q.every(finite)) rel = qrot(q, rel);
      const k = s * (1 + br);
      return { ...p, pos: [0, 1, 2].map((i) => g.place.pos[i] + rel[i] * k) };
    }
    return { ...p, pos: [0, 1, 2].map((i) => p.pos[i] + d[i]) };
  });
  return { ...model, groups, projects };
}
