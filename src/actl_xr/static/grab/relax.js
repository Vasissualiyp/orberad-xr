import { D } from '../kernel/dims.js';
import { yawOf } from '../math/geom.js';

export const RELAX = {
  on: 1,
  strength: 0.5,
  radius: 0.02,
  iters: 40,
  itersBig: 20,
  maxShift: 0.25,
  settleMs: 300,
  settleSteps: 3,
  stepped: 0,
  minMove: 0.002,
};

// rotY(v, a) = [v0 cos a + v2 sin a, v1, -v0 sin a + v2 cos a] (rotY(math/geom.js rotateYVec(v, -a)))
const rotY = (v, a) => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
};

const r4 = (v) => {
  const n = Math.round(Number(v) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export function itemsOf(model, gid) {
  if (!model || typeof model !== 'object') return null;
  const groups = Array.isArray(model.groups) ? model.groups : [];
  const g = groups.find((x) => x && x.id === gid);
  if (!g) return null;
  const centre = Array.isArray(g.place && g.place.pos) ? g.place.pos.slice(0, 3) : [0, 0, 0];
  const yaw = yawOf(g.place && g.place.rot);
  const R = g.r;
  const agents = Array.isArray(model.agents) ? model.agents : [];
  const projects = Array.isArray(model.projects) ? model.projects : [];
  const items = [];
  for (const a of agents) {
    if (!a || a.gid !== gid || a.master) continue;
    const d = sub(a.pos, centre);
    const o = rotY(d, -yaw);
    items.push({ key: 'agent:' + a.id, kind: 'agent', id: a.id, r: a.r, off: o.map(r4) });
  }
  for (const p of projects) {
    if (!p || p.gid !== gid) continue;
    const master = p.master ? agents.find((a) => a && a.master && a.id === p.master) : null;
    const r = master ? master.r * 1.15 : D.crystalR * 1.45;
    const d = sub(p.pos, centre);
    const o = rotY(d, -yaw);
    items.push({ key: 'project:' + p.id, kind: 'project', id: p.id, r, off: o.map(r4) });
  }
  items.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { centre, yaw, R, items };
}

export function relax(items, { pinned = new Set(), R = Infinity, P = RELAX } = {}) {
  if (!P.on) return [];
  const arr = (Array.isArray(items) ? items : [])
    .slice()
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const n = arr.length;
  const p = arr.map((it) => (Array.isArray(it.off) ? it.off.slice(0, 3).map(Number) : [0, 0, 0]));
  const from = p.map((x) => x.slice());
  const pin = arr.map((it) => !!(pinned && typeof pinned.has === 'function' && pinned.has(it.key)));
  const r = arr.map((it) => Number(it.r) || 0);
  const Rf = Number.isFinite(R) ? Number(R) : Infinity;
  const iters =
    n > 80 ? (Number.isFinite(Number(P.itersBig)) ? Number(P.itersBig) : RELAX.itersBig) : P.iters;
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (pin[i] && pin[j]) continue;
        const sep = r[i] + r[j] + P.radius;
        const v = [p[i][0] - p[j][0], p[i][1] - p[j][1], p[i][2] - p[j][2]];
        const d = Math.hypot(v[0], v[1], v[2]);
        if (d >= sep) continue;
        let dir;
        if (d > 1e-6) dir = [v[0] / d, v[1] / d, v[2] / d];
        else {
          const a = 2.4 * (i + 1);
          const q = [Math.cos(a), 0.5 * Math.sin(a), Math.sin(a)];
          const ql = Math.hypot(q[0], q[1], q[2]) || 1;
          dir = [q[0] / ql, q[1] / ql, q[2] / ql];
        }
        const push = (sep - d) * P.strength;
        if (pin[i]) {
          for (let k = 0; k < 3; k++) p[j][k] -= dir[k] * push;
        } else if (pin[j]) {
          for (let k = 0; k < 3; k++) p[i][k] += dir[k] * push;
        } else {
          for (let k = 0; k < 3; k++) {
            p[i][k] += dir[k] * push * 0.5;
            p[j][k] -= dir[k] * push * 0.5;
          }
        }
      }
    }
    if (Rf < Infinity) {
      for (let i = 0; i < n; i++) {
        if (pin[i]) continue;
        const maxLen = Math.max(0, Rf - r[i]);
        const l = Math.hypot(p[i][0], p[i][1], p[i][2]);
        if (l > maxLen && l > 1e-9) {
          const k = maxLen / l;
          p[i][0] *= k;
          p[i][1] *= k;
          p[i][2] *= k;
        }
      }
    }
  }
  for (let i = 0; i < n; i++) {
    if (pin[i]) continue;
    const d = [p[i][0] - from[i][0], p[i][1] - from[i][1], p[i][2] - from[i][2]];
    const l = Math.hypot(d[0], d[1], d[2]);
    if (l > P.maxShift && l > 1e-9) {
      const k = P.maxShift / l;
      p[i] = [from[i][0] + d[0] * k, from[i][1] + d[1] * k, from[i][2] + d[2] * k];
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = [p[i][0] - from[i][0], p[i][1] - from[i][1], p[i][2] - from[i][2]];
    if (Math.hypot(d[0], d[1], d[2]) > P.minMove) {
      out.push({
        key: arr[i].key,
        kind: arr[i].kind,
        id: arr[i].id,
        from: from[i].slice(),
        off: p[i].slice(0, 3),
      });
    }
  }
  return out;
}

export function lerpMoves(moves, k) {
  const kk = Math.max(0, Math.min(1, Number(k) || 0));
  return (Array.isArray(moves) ? moves : []).map((m) => ({
    ...m,
    from: Array.isArray(m.from) ? m.from.slice(0, 3) : m.from,
    off: [0, 1, 2].map((i) => r4(m.from[i] + (m.off[i] - m.from[i]) * kk)),
  }));
}
