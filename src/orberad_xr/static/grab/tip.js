import { padFor } from '../math/near.js';

export const TIP = { on: 1, reach: 0.12, hyst: 0.025 };

export const surfDist = (tip, c) =>
  Math.max(0, Math.hypot(tip[0] - c.pos[0], tip[1] - c.pos[1], tip[2] - c.pos[2]) - (c.r || 0));

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

const fin3 = (v) => Array.isArray(v) && v.length >= 3 && fin(v[0]) && fin(v[1]) && fin(v[2]);

// Smallest surface distance wins; ties go to the smaller radius, the nearer centre, then kind:id.
function better(a, b) {
  if (!b) return true;
  if (Math.abs(a.d - b.d) >= 1e-6) return a.d < b.d;
  if (a.r !== b.r) return a.r < b.r;
  if (a.cd !== b.cd) return a.cd < b.cd;
  return a.kind + ':' + a.id < b.kind + ':' + b.id;
}

// Tip pick over agent / project candidates with reach and hysteresis.
export function tipPick(tip, cands, prev = null, P = TIP) {
  if (!fin3(tip) || !cands || typeof cands[Symbol.iterator] !== 'function') return null;
  const list = [];
  for (const c of cands) {
    if (!c || typeof c !== 'object') continue;
    if (c.kind !== 'agent' && c.kind !== 'project') continue;
    if (c.id == null) continue;
    if (!fin3(c.pos)) continue;
    const r = fin(c.r) && c.r > 0 ? c.r : 0;
    const raw = Math.hypot(tip[0] - c.pos[0], tip[1] - c.pos[1], tip[2] - c.pos[2]);
    if (!Number.isFinite(raw)) continue;
    const d = Math.max(0, raw - r);
    if (!Number.isFinite(d)) continue;
    // the reach (and its hysteresis) is relative to the drawn radius, TIP.reach is the most
    const reach = padFor(r, P.reach);
    list.push({
      kind: c.kind,
      id: c.id,
      d,
      r,
      cd: raw,
      reach,
      hyst: P.reach > 0 ? (P.hyst * reach) / P.reach : P.hyst,
    });
  }
  let best = null;
  for (const c of list) {
    if (c.d > c.reach) continue;
    if (better(c, best)) best = c;
  }
  let pc = null;
  if (
    prev &&
    typeof prev === 'object' &&
    (prev.kind === 'agent' || prev.kind === 'project') &&
    prev.id != null
  ) {
    pc = list.find((c) => c.kind === prev.kind && c.id === prev.id) || null;
  }
  let pick = best;
  if (pc && pc.d <= pc.reach + pc.hyst) {
    if (!best) pick = pc;
    else if (!(best.d === 0 && pc.d > 0) && !(best.d < pc.d - pc.hyst)) pick = pc;
  }
  return pick ? { kind: pick.kind, id: pick.id, d: pick.d, r: pick.r } : null;
}
