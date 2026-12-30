import { qinv, qrot } from '../math/near.js';

export const SPRING = {
  on: 1,
  reach: 0.06,
  push: 3,
  hz: 1.6,
  zeta: 0.3,
  settleZeta: 1.0,
  wake: 0.15,
  maxU: 0.8,
  maxN: 120,
  maxH: 1 / 120,
  maxSteps: 6,
};

const QI = [0, 0, 0, 1];

const r4 = (v) => {
  const n = Math.round(Number(v) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

const len = (v) => Math.hypot(v[0], v[1], v[2]);

// The spring field state (per-key u and v in model-local units).
export function create() {
  return { m: new Map() };
}

// Inverse of the drawn body transform pos + q[layer] * (local - home) * s * (1 + br[layer]).
export function toModelLocal(p, body, layer = 0) {
  if (!Array.isArray(p) || p.length < 3) return [0, 0, 0];
  if (!body || typeof body !== 'object') return [r4(p[0]), r4(p[1]), r4(p[2])];
  const pos = Array.isArray(body.pos) ? body.pos : [0, 0, 0];
  const home = Array.isArray(body.home) ? body.home : [0, 0, 0];
  const s = Number.isFinite(body.s) && body.s !== 0 ? body.s : 1;
  const br = Array.isArray(body.br) ? body.br : [0, 0, 0];
  const b = Number.isFinite(br[layer]) ? br[layer] : 0;
  const qs = Array.isArray(body.q) ? body.q : [];
  const q = Array.isArray(qs[layer]) && qs[layer].length === 4 ? qs[layer] : QI;
  const rel = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]];
  const v = qrot(qinv(q), rel);
  const k = 1 / (s * (1 + b));
  return [r4(home[0] + v[0] * k), r4(home[1] + v[1] * k), r4(home[2] + v[2] * k)];
}

// One frame of the spring field. drag != null: damped oscillators (zeta) around rest pushed by the ghost's
// drawn body and wake; drag == null: settle (settleZeta, settleW), entries under (|u| < 1e-4 && |v| < 1e-3) dropped.
export function step(st, { items, drag = null, dt, settleW = 0 } = {}, P = SPRING) {
  if (!st || !(st.m instanceof Map)) st = create();
  const list = Array.isArray(items) ? items : [];
  if (!P || !P.on) {
    st.m.clear();
    return { disp: new Map(), awake: false };
  }
  const present = new Set();
  for (const it of list) if (it && it.key != null) present.add(it.key);
  for (const key of [...st.m.keys()]) if (!present.has(key)) st.m.delete(key);

  const dtime = Math.max(0, Math.min(0.05, Number.isFinite(dt) ? dt : 0));
  let dragCaps = null;

  if (drag) {
    const rD = Math.max(0, Number(drag.r) || 0);
    const at = drag.at && typeof drag.at === 'object' ? drag.at : {};
    const vd = drag.v && typeof drag.v === 'object' ? drag.v : {};
    const reachL = Number.isFinite(drag.reachL) ? drag.reachL : P.reach;
    const omega = 2 * Math.PI * P.hz;
    const k = omega * omega;
    const c = 2 * P.zeta * omega;
    const steps =
      dtime > 0 ? Math.max(1, Math.min(P.maxSteps, Math.ceil(dtime / P.maxH - 1e-9))) : 0;
    const h = steps ? dtime / steps : 0;
    const caps = new Map();
    list.forEach((it, index) => {
      if (!it || it.key == null) return;
      const layer = Number.isFinite(it.layer) ? it.layer : 0;
      const li = layer === 2 ? 2 : 1;
      const y = Array.isArray(at[li]) ? at[li] : Array.isArray(at[1]) ? at[1] : null;
      if (!y) return;
      const dv = Array.isArray(vd[li]) ? vd[li] : Array.isArray(vd[1]) ? vd[1] : [0, 0, 0];
      const x = Array.isArray(it.pos) ? it.pos : [0, 0, 0];
      const r = Math.max(0, Number(it.r) || 0);
      const reach = r + rD + reachL;
      let e = st.m.get(it.key);
      if (!e) e = { u: [0, 0, 0], v: [0, 0, 0] };
      const u = e.u,
        v = e.v;
      const maxU = P.maxU * (r + rD);
      if (!it.follow) caps.set(it.key, maxU);
      const force = (ux, uy, uz, vx, vy, vz, out) => {
        out[0] = -k * ux - c * vx;
        out[1] = -k * uy - c * vy;
        out[2] = -k * uz - c * vz;
        const dx = x[0] + ux - y[0],
          dy = x[1] + uy - y[1],
          dz = x[2] + uz - y[2];
        const dist = Math.hypot(dx, dy, dz);
        if (dist < reach) {
          let nx, ny, nz;
          if (dist > 1e-6) {
            nx = dx / dist;
            ny = dy / dist;
            nz = dz / dist;
          } else {
            const a = 2.4 * (index + 1);
            const q = [Math.cos(a), 0.5 * Math.sin(a), Math.sin(a)];
            const ql = Math.hypot(q[0], q[1], q[2]) || 1;
            nx = q[0] / ql;
            ny = q[1] / ql;
            nz = q[2] / ql;
          }
          const pen = reach - dist;
          const pushF = P.push * k * pen;
          out[0] += pushF * nx;
          out[1] += pushF * ny;
          out[2] += pushF * nz;
          const wakeF = P.wake * k * (pen / Math.max(reach, 1e-9));
          out[0] += wakeF * dv[0];
          out[1] += wakeF * dv[1];
          out[2] += wakeF * dv[2];
        }
      };
      const f1 = [0, 0, 0],
        f2 = [0, 0, 0];
      for (let s = 0; s < steps; s++) {
        force(u[0], u[1], u[2], v[0], v[1], v[2], f1);
        const vh0 = v[0] + 0.5 * h * f1[0],
          vh1 = v[1] + 0.5 * h * f1[1],
          vh2 = v[2] + 0.5 * h * f1[2];
        let nu0 = u[0] + h * vh0,
          nu1 = u[1] + h * vh1,
          nu2 = u[2] + h * vh2;
        const nul = Math.hypot(nu0, nu1, nu2);
        if (nul > maxU && nul > 1e-12) {
          const sc = maxU / nul;
          nu0 *= sc;
          nu1 *= sc;
          nu2 *= sc;
        }
        force(nu0, nu1, nu2, vh0, vh1, vh2, f2);
        u[0] = nu0;
        u[1] = nu1;
        u[2] = nu2;
        v[0] = vh0 + 0.5 * h * f2[0];
        v[1] = vh1 + 0.5 * h * f2[1];
        v[2] = vh2 + 0.5 * h * f2[2];
      }
      if (len(u) > 1e-9 || len(v) > 1e-9) st.m.set(it.key, e);
      else st.m.delete(it.key);
    });
    dragCaps = caps;
  } else {
    const omega = Number(settleW) > 0 ? Number(settleW) : 0;
    if (!(omega > 0)) {
      st.m.clear();
    } else if (dtime > 0) {
      const zeta = Number.isFinite(P.settleZeta) ? P.settleZeta : 1;
      const k = omega * omega;
      const c = 2 * zeta * omega;
      const steps = Math.max(1, Math.min(P.maxSteps, Math.ceil(dtime / P.maxH - 1e-9)));
      const h = dtime / steps;
      for (const [key, e] of [...st.m]) {
        const u = e.u,
          v = e.v;
        for (let s = 0; s < steps; s++) {
          const fx = -k * u[0] - c * v[0];
          const fy = -k * u[1] - c * v[1];
          const fz = -k * u[2] - c * v[2];
          v[0] += fx * h;
          v[1] += fy * h;
          v[2] += fz * h;
          u[0] += v[0] * h;
          u[1] += v[1] * h;
          u[2] += v[2] * h;
        }
        if (len(u) < 1e-4 && len(v) < 1e-3) st.m.delete(key);
      }
    }
  }

  const raw = new Map();
  for (const it of list) {
    if (!it || it.key == null) continue;
    const e = st.m.get(it.key);
    raw.set(it.key, e ? e.u.slice() : [0, 0, 0]);
  }
  for (const it of list) {
    if (!it || it.key == null || !it.follow) continue;
    const head = st.m.get(it.follow);
    if (!head) continue;
    const cur = raw.get(it.key) || [0, 0, 0];
    raw.set(it.key, [cur[0] + head.u[0], cur[1] + head.u[1], cur[2] + head.u[2]]);
  }
  const disp = new Map();
  for (const it of list) {
    if (!it || it.key == null) continue;
    const u = raw.get(it.key) || [0, 0, 0];
    let out = [r4(u[0]), r4(u[1]), r4(u[2])];
    const cap = dragCaps && dragCaps.get(it.key);
    if (cap != null && len(out) > cap)
      out = [
        Math.trunc(u[0] * 1e4) / 1e4,
        Math.trunc(u[1] * 1e4) / 1e4,
        Math.trunc(u[2] * 1e4) / 1e4,
      ];
    disp.set(it.key, out);
  }
  return { disp, awake: st.m.size > 0 };
}
