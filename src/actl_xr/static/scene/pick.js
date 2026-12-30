import * as imm from '../grab/immerse.js';
import * as spin from '../grab/spin.js';
import { D } from '../kernel/dims.js';
import * as xrcont from '../math/cont.js';
import * as target from '../math/target.js';
import * as look from './look.js';
import { arr, r4 } from './scene.js';

export function contVecOf(scn, key) {
  if (!xrcont || typeof xrcont.get !== 'function') return null;
  const e = xrcont.get(scn.cont, key);
  if (!e) return null;
  return Array.isArray(e) ? e : e.d || null;
}

export function totalDisp(scn, key, out = [0, 0, 0, 0]) {
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  const e = scn.dispExt.get(key);
  if (e) {
    out[0] += e[0] || 0;
    out[1] += e[1] || 0;
    out[2] += e[2] || 0;
    out[3] += e[3] || 0;
  }
  const c = contVecOf(scn, key);
  if (c) {
    out[0] += c[0] || 0;
    out[1] += c[1] || 0;
    out[2] += c[2] || 0;
  }
  return out;
}

export function writeDisp(scn) {
  const vals = new Map();
  const keys = new Set(scn.slotOfKey.keys());
  for (const k of scn.dispExt.keys()) keys.add(k);
  if (scn.cont && scn.cont.m && scn.cont.m instanceof Map)
    for (const k of scn.cont.m.keys()) keys.add(k);
  for (const k of keys) {
    const slot = scn.slotOfKey.get(k);
    if (slot == null) continue;
    const ext = scn.dispExt.get(k),
      c = contVecOf(scn, k);
    if (!ext && !c) continue;
    let v = vals.get(slot);
    if (!v) {
      v = [0, 0, 0, 0];
      vals.set(slot, v);
    }
    if (ext) {
      v[0] += ext[0] || 0;
      v[1] += ext[1] || 0;
      v[2] += ext[2] || 0;
      v[3] += ext[3] || 0;
    }
    if (c) {
      v[0] += c[0] || 0;
      v[1] += c[1] || 0;
      v[2] += c[2] || 0;
    }
  }
  let changed = false;
  const put = (slot, v) => {
    const o = slot * 4;
    for (let j = 0; j < 4; j++) {
      const raw = v ? v[j] : 0;
      const nv = Number.isFinite(raw) ? raw : 0;
      if (scn.dispData[o + j] !== nv) {
        scn.dispData[o + j] = nv;
        changed = true;
      }
    }
  };
  for (const slot of vals.keys()) put(slot, vals.get(slot));
  for (const slot of scn.dispLive) if (!vals.has(slot)) put(slot, null);
  scn.dispLive = new Set(vals.keys());
  if (changed) {
    scn.dispTex.needsUpdate = true;
    scn.dispDirty = false;
  }
}

export function bodyLocal(scn, b, layer, local, out, key = null) {
  const B = scn.bodyOf[b];
  if (!B) {
    out[0] = local[0];
    out[1] = local[1];
    out[2] = local[2];
    return 1;
  }
  const l = layer === 1 || layer === 2 ? layer : 0;
  const br = B.br ? Number(B.br[l]) || 0 : 0;
  const sc = B.s * (1 + br);
  let lx = local[0],
    ly = local[1],
    lz = local[2];
  if (key != null) {
    totalDisp(scn, key, scn.blDisp);
    lx += scn.blDisp[0];
    ly += scn.blDisp[1];
    lz += scn.blDisp[2];
  }
  scn.bv[0] = lx - B.home[0];
  scn.bv[1] = ly - B.home[1];
  scn.bv[2] = lz - B.home[2];
  spin.rotate(B.spin ? B.spin.q[l] || scn.QI : scn.QI, scn.bv, scn.bq);
  const c = B.b.p,
    g = B.trail && l ? B.trail.o[l] : scn.Z3;
  out[0] = c[0] + g[0] + scn.bq[0] * sc;
  out[1] = c[1] + g[1] + scn.bq[1] * sc;
  out[2] = c[2] + g[2] + scn.bq[2] * sc;
  return sc;
}

function inverseBody(scn, B, layer, p, out) {
  if (!B) {
    out[0] = p[0];
    out[1] = p[1];
    out[2] = p[2];
    return out;
  }
  const l = layer === 1 || layer === 2 ? layer : 0;
  const br = B.br ? Number(B.br[l]) || 0 : 0;
  const sc = B.s * (1 + br) || 1;
  const q = B.spin ? B.spin.q[l] || scn.QI : scn.QI;
  const c = B.b.p,
    g = B.trail && l ? B.trail.o[l] : scn.Z3;
  const v = [p[0] - c[0] - g[0], p[1] - c[1] - g[1], p[2] - c[2] - g[2]];
  const qi = [-q[0], -q[1], -q[2], q[3]];
  const r = spin.rotate(qi, v, [0, 0, 0]);
  out[0] = B.home[0] + r[0] / sc;
  out[1] = B.home[1] + r[1] / sc;
  out[2] = B.home[2] + r[2] / sc;
  return out;
}

export function toLocalRow(scn, b, layer, p) {
  return inverseBody(scn, scn.bodyOf[b], layer, p, [0, 0, 0]);
}

export function toItemLocal(scn, gid, layer, p) {
  const B = scn.bodyByKey.get('g:' + gid);
  return inverseBody(scn, B, layer, p, [0, 0, 0]);
}

const agentItem = (scn, id) => {
  if (scn.itemIdxOf !== scn.fleetItems.agents || scn.itemIdxN !== scn.fleetItems.agents.length) {
    scn.itemIdx = new Map();
    scn.itemIdxOf = scn.fleetItems.agents;
    scn.itemIdxN = scn.fleetItems.agents.length;
    for (const x of scn.fleetItems.agents) if (!scn.itemIdx.has(x.id)) scn.itemIdx.set(x.id, x);
  }
  return scn.itemIdx.get(id) || null;
};

export function itemLocal(scn, kind, id) {
  let it = null,
    gid = null;
  if (kind === 'agent') {
    it = agentItem(scn, id);
    if (!it) return null;
    const a = scn.agentMap.get(id);
    gid = a ? a.gid : null;
  } else if (kind === 'project') {
    const pm = scn.projectMap.get(id);
    if (!pm) return null;
    gid = pm.gid;
    if (pm.master) it = agentItem(scn, pm.master);
    else it = scn.fleetItems.projects.find((x) => !x.fold && x.id === id);
    if (!it) return null;
  } else return null;
  const layer = it.layer || 0;
  const key = it.key || null;
  const out = [0, 0, 0];
  const sc = bodyLocal(scn, it.b, layer, it.local, out, key);
  const sh = key ? totalDisp(scn, key, scn.wDisp)[3] : 0;
  const B = scn.bodyOf[it.b];
  const br = B && B.br ? Number(B.br[layer === 1 || layer === 2 ? layer : 0]) || 0 : 0;
  const eff = B ? B.s * (1 + br) : 1;
  const drawnR = it.r0 * (it.cap ? imm.capScale(sc) : sc) * (1 - sh);
  const rLocal = Math.abs(eff) > 1e-9 ? drawnR / eff : it.r0;
  return { gid, b: it.b, layer, pos: it.local.slice(), r: rLocal, drawn: out.slice() };
}

export function worldOf(scn, item, local, gph, ph, out) {
  const key = item.key || null;
  const s = bodyLocal(scn, item.b, item.layer || 0, local, out, key);
  scn.pv.set(out[0], out[1], out[2]);
  scn.world.localToWorld(scn.pv);
  const dr = look.drift(gph, scn.U.uTime.value, false);
  const bob =
    ph == null
      ? 0
      : look.bob(ph, scn.U.uTime.value, false) * (1 + (imm.capScale(s) - 1) * scn.bobK);
  out[0] = scn.pv.x + dr[0];
  out[1] = scn.pv.y + dr[1] + bob;
  out[2] = scn.pv.z + dr[2];
  const sh = key ? totalDisp(scn, key, scn.wDisp)[3] : 0;
  item.r = item.r0 * (item.cap ? imm.capScale(s) : s) * (1 - sh); // an item's own size stops at the cap
  const B = scn.bodyOf[item.b];
  item.skip = !!(B && B.fade) || !!item.far;
  return out;
}

// The one hit under a ray (room tools, kind layers, the menu check): pickAll's two candidates in target.rayOrder's
// order, the same rule as the headset's own ray (the nearer hit wins, a sphere the ray starts in is no hit)
export function pick(scn, origin, dir) {
  const all = pickAll(scn, origin, dir);
  const hit = target.rayOrder(all);
  if (hit) {
    const out = { ...hit };
    delete out.inside;
    return out;
  }
  return { kind: 'none', id: null, point: [0, 0, 0], dist: Infinity };
}

// both candidates without choosing between them (pick() and the wiring apply target.rayOrder).
export function pickAll(scn, origin, dir) {
  const o = arr(origin),
    d = arr(dir);
  scn.scene.updateMatrixWorld(true);
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  scn.pv.set(o[0], o[1], o[2]);
  scn.pd.set(d[0] / len, d[1] / len, d[2] / len);
  scn.rayTmp.ray.origin.copy(scn.pv);
  scn.rayTmp.ray.direction.copy(scn.pd);
  scn.rayTmp.near = 0.01;
  scn.rayTmp.far = 8;
  const objs = [];
  for (const p of scn.panels.values())
    if (p.mesh.parent && p.mesh.visible !== false) objs.push(p.mesh);
  let panel = null;
  for (const h of scn.rayTmp.intersectObjects(objs, false)) {
    const ud = h.object.userData || {};
    if (!ud.panel || !(h.distance <= 8)) continue;
    const p = ud.panel,
      uv = h.uv;
    const point = [r4(h.point.x), r4(h.point.y), r4(h.point.z)];
    const dist = r4(h.distance);
    if (uv) {
      const btn = p.hitButton(uv.x * p.W, (1 - uv.y) * p.H, { hand: 'ray' }); // aiming tolerance (1 cm in, 1.2 cm stay)
      if (btn) {
        panel = { kind: 'button', id: btn, panel: p.id, button: btn, point, dist };
        break;
      }
    }
    panel = {
      kind: 'panel',
      id: p.id,
      point,
      dist,
      area: uv && typeof p.areaAt === 'function' ? p.areaAt((1 - uv.y) * p.H) : null,
    };
    break;
  }
  for (const a of scn.fleetItems.agents) worldOf(scn, a, a.local, a.gph, a.ph, a.pos);
  for (const p of scn.fleetItems.projects) worldOf(scn, p, p.local, p.gph, null, p.pos);
  const symbols = [];
  for (const g of scn.fleetItems.groups) {
    worldOf(scn, g, g.local, g.gph, null, g.pos);
    const B = scn.bodyOf[g.b];
    if (B && B.fade) symbols.push(g);
  }
  if (scn.iso && scn.iso.fleet) return { panel, fleet: null }; // hidden = not targetable
  const f = look.pickFleet(
    o,
    [d[0] / len, d[1] / len, d[2] / len],
    { ...scn.fleetItems, symbols },
    { minHit: D.orbHit },
  );
  const fleet = f ? { kind: f.kind, id: f.id, point: f.point.map(r4), dist: r4(f.t) } : null;
  // the ray starts inside that sphere: its hit is the far glass where the ray leaves it (target.rayOrder: not "in front")
  if (fleet && fleet.kind === 'group') {
    const g = scn.fleetItems.groups.find((x) => x.id === fleet.id);
    if (
      g &&
      Array.isArray(g.pos) &&
      Math.hypot(o[0] - g.pos[0], o[1] - g.pos[1], o[2] - g.pos[2]) < g.r
    )
      fleet.inside = true;
  }
  return { panel, fleet };
}
