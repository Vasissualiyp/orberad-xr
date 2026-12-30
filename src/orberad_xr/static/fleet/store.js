import * as core from './view.js';
import { D } from '../kernel/dims.js';

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

const cardKey = (c) =>
  c && c.id != null ? String(c.id) : String((c && c.host) || '') + '/' + String((c && c.key) || '');

function normProjects(p) {
  if (Array.isArray(p)) return { items: p.slice() };
  if (isObj(p)) {
    return {
      ...p,
      items: Array.isArray(p.items)
        ? p.items.slice()
        : isObj(p.items)
          ? Object.values(p.items)
          : [],
    };
  }
  return { items: [] };
}

// the rows core sends alone when only they changed, matched by `key`
function mergeRows(rows, changed, key) {
  const fresh = new Map(changed.map((x) => [x[key], x]));
  return rows.map((x) => (fresh.has(x[key]) ? { ...x, ...fresh.get(x[key]) } : x));
}

export function createStore() {
  return { cards: new Map(), hosts: [], groups: [], projects: { items: [] }, rev: null };
}

export function loadFleet(st, fleet) {
  const f = core.fleet(fleet) || {};
  st.cards = new Map();
  for (const c of Array.isArray(f.cards) ? f.cards : []) {
    if (c) st.cards.set(cardKey(c), c);
  }
  st.hosts = Array.isArray(f.hosts) ? f.hosts.slice() : [];
  if (f.groups !== undefined) st.groups = Array.isArray(f.groups) ? f.groups.slice() : [];
  if (f.projects !== undefined) st.projects = normProjects(f.projects);
  if (f.rev !== undefined) st.rev = f.rev;
  if (f.layout !== undefined) st.layout = f.layout; // the web graph's circle places
  return st;
}

export function applyEvent(st, frame) {
  const d = core.delta(frame);
  if (!d || typeof d !== 'object') return st;
  for (const c of Array.isArray(d.upsert) ? d.upsert : []) {
    if (c) st.cards.set(cardKey(c), c);
  }
  for (const id of Array.isArray(d.remove) ? d.remove : []) {
    const k = typeof id === 'string' ? id : cardKey(id);
    st.cards.delete(k);
  }
  if (d.groups !== undefined) st.groups = Array.isArray(d.groups) ? d.groups.slice() : [];
  if (d.hosts !== undefined) st.hosts = Array.isArray(d.hosts) ? d.hosts.slice() : [];
  if (d.groups_changed) st.groups = mergeRows(st.groups, d.groups_changed, 'id');
  if (d.hosts_changed) st.hosts = mergeRows(st.hosts, d.hosts_changed, 'name');
  if (d.layout !== undefined) st.layout = d.layout;
  if (d.projects !== undefined) st.projects = normProjects(d.projects);
  if (d.rev != null) st.rev = d.rev;
  return st;
}

export function setGroups(st, view) {
  const v = core.groups(view) || {};
  st.groups = Array.isArray(v.groups) ? v.groups.slice() : [];
  st.projects = normProjects(v.projects);
  return st;
}

export function fleetOf(st) {
  return { cards: [...st.cards.values()], hosts: st.hosts };
}

export function groupsOf(st) {
  return { groups: st.groups, projects: st.projects };
}

// The graph's stored circle centres {gid: {x, y, r}} (from the fleet payload's `layout`).
export function graphOf(st) {
  const g = st && isObj(st.layout) && isObj(st.layout.groups) ? st.layout.groups : {};
  const out = {};
  for (const [id, v] of Object.entries(g))
    if (isObj(v) && Number.isFinite(v.x) && Number.isFinite(v.y))
      out[id] = { x: v.x, y: v.y, r: Number.isFinite(v.r) ? v.r : null };
  return out;
}

// a group's saved immersive sizes ride along when its place is rewritten, between the group place and the pulled one
const imOf = (p) => (isObj(p) && isObj(p.immerse) ? p.immerse : null);

export function layoutOp(layout, op) {
  if (!isObj(layout) || !isObj(op))
    return op && op.op === 'panel-move' ? null : layout ? clone(layout) : null;
  const opName = op.op;

  if (
    opName === 'panel-move' ||
    opName === 'panel-close' ||
    opName === 'panel-agent' ||
    opName === 'panel-size'
  ) {
    const panels = Array.isArray(layout.panels) ? layout.panels : [];
    if (!panels.some((p) => p && p.id === op.id)) return null;
    const out = clone(layout);
    if (!Array.isArray(out.panels)) out.panels = clone(panels);
    const i = out.panels.findIndex((p) => p && p.id === op.id);
    if (i < 0) return null;
    if (opName === 'panel-move') {
      out.panels[i].place = clone(op.place);
    } else if (opName === 'panel-size') {
      const sz = Array.isArray(op.size) ? op.size.map(Number) : [];
      if (sz.length !== 2 || !sz.every((v) => Number.isFinite(v) && v >= 0.2 && v <= 3))
        return null;
      out.panels[i].size = sz.map((v) => Math.round(v * 1e4) / 1e4);
    } else if (opName === 'panel-close') {
      out.panels.splice(i, 1);
    } else {
      out.panels[i].agent = op.agent;
    }
    return out;
  }

  const out = clone(layout);
  if (opName === 'place-group') {
    if (!isObj(out.groups)) out.groups = {};
    const prevIm = imOf(out.groups[op.gid]) || imOf(isObj(out.pulled) ? out.pulled[op.gid] : null); // a leaving pulled sphere keeps them
    out.groups[op.gid] = clone(op.place);
    if (prevIm && !out.groups[op.gid].immerse) out.groups[op.gid].immerse = prevIm; // a landing keeps the saved sizes
    return out;
  }
  if (opName === 'offset') {
    if (!isObj(out.agents)) out.agents = {};
    out.agents[op.ref] = {
      gid: op.gid,
      off: Array.isArray(op.off) ? op.off.slice() : clone(op.off),
    };
    return out;
  }
  if (opName === 'forget-offset') {
    if (isObj(out.agents)) delete out.agents[op.ref];
    return out;
  }
  // a project head's place inside its group; its ring members that have their own offset move by the same delta
  if (opName === 'project-offset') {
    if (!isObj(out.projects)) out.projects = {};
    out.projects[op.pid] = {
      gid: op.gid,
      off: Array.isArray(op.off) ? op.off.slice() : clone(op.off),
    };
    const delta = Array.isArray(op.delta) ? op.delta : [];
    if (isObj(out.agents) && Array.isArray(op.members)) {
      for (const ref of op.members) {
        const a = out.agents[ref];
        if (!a || a.gid !== op.gid || !Array.isArray(a.off)) continue;
        a.off = a.off.map((v, k) => {
          const x = Number(v) + Number(delta[k] || 0);
          const c = Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0));
          return Math.round(c * 1e4) / 1e4;
        });
      }
    }
    return out;
  }
  if (opName === 'forget-project-offset') {
    if (isObj(out.projects)) delete out.projects[op.pid];
    return out;
  }
  // a pulled object: its rest place in the workspace, a place with `pulled: true`; unpull sends it home
  if (opName === 'pull') {
    if (!isObj(out.pulled)) out.pulled = {};
    const prevIm = imOf(out.pulled[op.ref]) || imOf(isObj(out.groups) ? out.groups[op.ref] : null);
    out.pulled[op.ref] = { ...clone(op.place), pulled: true };
    if (prevIm && !out.pulled[op.ref].immerse) out.pulled[op.ref].immerse = prevIm;
    return out;
  }
  if (opName === 'unpull') {
    if (isObj(out.pulled)) delete out.pulled[op.ref];
    return out;
  }
  if (opName === 'panel-add') {
    if (!Array.isArray(out.panels)) out.panels = [];
    out.panels.push(clone(op.panel));
    return out;
  }
  if (opName === 'home') {
    out.home = { ...(isObj(out.home) ? out.home : {}), yaw: op.yaw };
    return out;
  }
  if (opName === 'background') {
    out.background = op.value;
    return out;
  }
  return null;
}

export function replay(serverLayout, ops) {
  let cur = clone(serverLayout);
  for (const op of Array.isArray(ops) ? ops : []) {
    const next = layoutOp(cur, op);
    if (next !== null) cur = next;
  }
  return cur;
}

export function savePayload(layout) {
  const l = layout || {};
  return {
    expect_rev: l.rev,
    home: clone(l.home ?? { yaw: 0 }),
    background: l.background ?? 'auto',
    groups: clone(l.groups ?? {}),
    agents: clone(l.agents ?? {}),
    panels: clone(l.panels ?? []),
    ...(isObj(l.pulled) ? { pulled: clone(l.pulled) } : {}),
    ...(isObj(l.projects) ? { projects: clone(l.projects) } : {}),
  };
}

export function newPanelId(rand) {
  const fn = typeof rand === 'function' ? rand : () => 0.5;
  let v = Math.floor(Number(fn()) * 0x1000000);
  if (!Number.isFinite(v)) v = 0;
  v = Math.min(0xffffff, Math.max(0, v));
  return 'q-' + v.toString(16).padStart(6, '0');
}

export function addChatPanel(layout, ref, place, rand) {
  const panels = Array.isArray(layout && layout.panels) ? layout.panels : [];
  const existing = panels.find(
    (p) => p && p.agent === ref && (p.type == null || p.type === 'chat'),
  );
  if (existing) return { layout, id: existing.id };
  const out = clone(layout || {});
  let list = Array.isArray(out.panels) ? out.panels : [];
  while (list.length >= 6) list.shift();
  const id = newPanelId(rand);
  list.push({
    id,
    type: 'chat',
    agent: ref,
    place: clone(place),
    size: [D.panelW, D.panelH],
  });
  out.panels = list;
  return { layout: out, id };
}
