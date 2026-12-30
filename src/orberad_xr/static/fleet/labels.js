import { labelSet } from './layout.js';
import { LIMITS } from '../kernel/dims.js';

// (critical mass): a group with >= critN agents shows names only for its nearK agents nearest the head (a shown name stays
// until it is hyst (20 %) farther than the K-th), plus the always-kept ones (hovered, selected, needing you); fadeMs the show / hide fade;
// every agent / project name also shrinks to farSize and fades to farAlpha between nearM and farM from the eye (the scene's LABEL_VERT).
export const LABEL = {
  needsInside: 0,
  projects: 1,
  maxProjects: 32,
  critN: 6,
  nearK: 4,
  insideMax: 150,
  hyst: 0.2,
  fadeMs: 150,
  nearM: 1,
  farM: 5,
  farSize: 0.6,
  farAlpha: 0.4,
};

const listOf = (v) => (v && typeof v[Symbol.iterator] === 'function' ? [...v] : []);

const stripFold = (id) => (typeof id === 'string' && id.startsWith('fold:') ? id.slice(5) : id);

// clean hover hits (null entries skipped, 'fold:' prefix stripped) into [{kind, id}].
function cleanHovers(hovers) {
  const out = [];
  for (const h of listOf(hovers)) {
    if (!h || typeof h !== 'object') continue;
    const id = stripFold(h.id);
    if (typeof id !== 'string' || !id) continue;
    out.push({ kind: h.kind, id });
  }
  return out;
}

// today's collectHoverIds (agent -> id, group -> its agents) plus project -> its members.
export function hoverAgentIds(model, hovers) {
  const out = [];
  const seen = new Set();
  const add = (id) => {
    if (typeof id !== 'string' || !id || seen.has(id)) return;
    seen.add(id);
    out.push(id);
  };
  const agents = model && Array.isArray(model.agents) ? model.agents : [];
  const projects = model && Array.isArray(model.projects) ? model.projects : [];
  for (const h of cleanHovers(hovers)) {
    if (h.kind === 'agent') add(h.id);
    else if (h.kind === 'group') {
      for (const a of agents) if (a && a.gid === h.id) add(a.id);
    } else if (h.kind === 'project') {
      const p = projects.find((x) => x && x.id === h.id);
      if (p && Array.isArray(p.members)) for (const m of p.members) add(m);
    }
  }
  return out;
}

// the labels to show: {agents, projects}. Not immersed = today's labelSet + project names; immersed = hovers only.
export function labelPlan(
  model,
  { immersedGid = null, focusGid = null, hovers = [], head = null } = {},
  P = LABEL,
) {
  const m = model && typeof model === 'object' ? model : {};
  const agents = Array.isArray(m.agents) ? m.agents : [];
  const projects = Array.isArray(m.projects) ? m.projects : [];
  const hs = cleanHovers(hovers);
  const capP = Number.isFinite(P.maxProjects) ? Math.max(0, P.maxProjects) : 32;
  const projectsOn = !!P.projects;
  const projOut = [];
  const seenP = new Set();
  const addP = (id) => {
    if (!projectsOn || projOut.length >= capP || seenP.has(id)) return;
    const p = projects.find((x) => x && x.id === id);
    if (!p || p.master) return;
    seenP.add(id);
    projOut.push(id);
  };

  if (immersedGid != null) {
    const known = new Set(agents.map((a) => a && a.id).filter(Boolean));
    const out = [];
    const seen = new Set();
    // inside an expanded sphere every agent of it shows its name (in model order), then hovered ones of other groups.
    const cap = Math.max(Number(LIMITS.labels) || 0, Number(P.insideMax) || 150);
    const add = (id) => {
      if (!known.has(id) || seen.has(id) || out.length >= cap) return;
      seen.add(id);
      out.push(id);
    };
    for (const a of agents) if (a && a.gid === immersedGid) add(a.id);
    for (const h of hs) {
      if (h.kind === 'agent') add(h.id);
      else if (h.kind === 'project') {
        const p = projects.find((x) => x && x.id === h.id);
        if (p && Array.isArray(p.members)) for (const mref of p.members) add(mref);
      }
    }
    if (P.needsInside) {
      for (const a of agents) {
        if (a && a.gid === immersedGid && a.needs) add(a.id);
      }
    }
    for (const h of hs) if (h.kind === 'project') addP(h.id);
    return { agents: out, projects: projOut };
  }

  const hoverIds = hoverAgentIds(m, hovers);
  const outAgents = typeof labelSet === 'function' ? labelSet(m, { focusGid, hoverIds, head }) : [];
  if (focusGid != null) {
    for (const p of projects) if (p && p.gid === focusGid) addP(p.id);
  }
  for (const h of hs)
    if (h.kind === 'group') for (const p of projects) if (p && p.gid === h.id) addP(p.id);
  for (const h of hs) if (h.kind === 'project') addP(h.id);
  return { agents: outAgents, projects: projOut };
}

// thin a crowded group's names. `ids`: the names the plan would show; `agents`: [{id, gid, needs}] of the model; `posOf(id)`:
// the drawn position (local m) or null; `head`: the head (local m); `keep`: ids always shown (hover, selected, needs); `prev`: the crowd
// picks of the last call (hysteresis). Returns {ids, picks}: ids in the plan's order, picks the new per-group choice (Set).
const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function crowdLabels(
  {
    ids = [],
    agents = [],
    posOf = () => null,
    head = null,
    keep = [],
    prev = null,
    insideGid = null,
  } = {},
  P = LABEL,
) {
  const list = listOf(ids);
  const picks = new Set();
  const critN = Math.max(1, Math.round(Number(P.critN) || 10)),
    K = Math.max(0, Math.round(Number(P.nearK) || 0));
  if (!Array.isArray(head) || head.length < 3) return { ids: list, picks };
  const keepS = new Set(listOf(keep)),
    prevS = prev instanceof Set ? prev : new Set(listOf(prev));
  const byGroup = new Map();
  for (const a of Array.isArray(agents) ? agents : []) {
    if (!a || typeof a.id !== 'string') continue;
    if (!byGroup.has(a.gid)) byGroup.set(a.gid, []);
    byGroup.get(a.gid).push(a);
  }
  const gidOf = new Map();
  for (const [g, arr] of byGroup) for (const a of arr) gidOf.set(a.id, g);
  const allowed = new Map(); // gid -> Set of ids that may show (crowded groups only)
  for (const [g, arr] of byGroup) {
    if (arr.length < critN) continue;
    if (insideGid != null && g === insideGid) continue; // the group the head is inside is never thinned
    const ranked = [];
    for (const a of arr) {
      const p = posOf(a.id);
      if (Array.isArray(p) && p.length >= 3) ranked.push({ id: a.id, d: d3(p, head) });
    }
    ranked.sort((x, y) => x.d - y.d || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const chosen = new Set();
    if (K > 0 && ranked.length) {
      const dK = ranked[Math.min(K, ranked.length) - 1].d;
      const lim = dK * (1 + Math.max(0, Number(P.hyst) || 0)) + 1e-9;
      for (const r of ranked)
        if (chosen.size < K && prevS.has(r.id) && r.d <= lim) chosen.add(r.id); // the shown ones stay (nearest first)
      for (const r of ranked) {
        if (chosen.size >= K) break;
        chosen.add(r.id);
      }
    }
    for (const id of chosen) picks.add(id);
    allowed.set(g, chosen);
  }
  const out = list.filter((id) => {
    const g = gidOf.get(id);
    if (!allowed.has(g) || keepS.has(id)) return true;
    return allowed.get(g).has(id);
  });
  return { ids: out, picks };
}

// the label opacity / size factor at distance d (1 near, farAlpha / farSize at farM and beyond)
export function farFactor(d, P = LABEL) {
  const n = Number(P.nearM) || 1,
    f = Math.max(n + 1e-3, Number(P.farM) || 5);
  const t = Math.max(0, Math.min(1, ((Number(d) || 0) - n) / (f - n)));
  return { size: 1 + (P.farSize - 1) * t, alpha: 1 + (P.farAlpha - 1) * t };
}
