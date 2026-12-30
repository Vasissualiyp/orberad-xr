import {
  capSpots,
  cmpS,
  colourOf,
  crowdScale,
  graphPlaces,
  groupRadius,
  groupSpots,
  isNeeds,
  modelPlace,
  projectRingR,
  spotLayers,
} from './layout.js';
import { SPACE, clampFree, hemiLayout, normSide } from './space.js';
import { localOffset } from '../input/rules.js';
import { D, LAYOUT3D, LIMITS, UNGROUPED } from '../kernel/dims.js';
import {
  TAU,
  clampPanel,
  dist3,
  facing,
  facingQuat,
  finite,
  isObj,
  place,
  r4,
  rotateYVec,
  validPlace,
  yawOf,
  yawQuat,
} from '../math/geom.js';

export function sceneModel(fleet, groupsView, layout, opts = {}) {
  const o = opts || {};
  const colourFn = o.colour;
  const f = fleet || {};
  const gv = groupsView || {};
  const l = layout && typeof layout === 'object' ? layout : {};
  const lGroups = isObj(l.groups) ? l.groups : {};
  const lAgents = isObj(l.agents) ? l.agents : {};
  const lProjects = isObj(l.projects) ? l.projects : {}; // a moved project head {gid, off}

  const cards = Array.isArray(f.cards) ? f.cards : [];
  const hosts = Array.isArray(f.hosts) ? f.hosts : [];
  const hostColours = {};
  for (const h of hosts)
    if (h && h.name != null) hostColours[h.name] = colourOf(h.colour, colourFn);

  let rawGroups = [];
  if (Array.isArray(gv.groups)) rawGroups = gv.groups.slice();
  else if (isObj(gv.groups)) rawGroups = Object.values(gv.groups);
  rawGroups = rawGroups.filter((g) => g && g.id != null && !g.archived && g.id !== UNGROUPED);
  rawGroups.sort((a, b) => {
    const oa = Number.isFinite(Number(a.order)) ? Number(a.order) : 0;
    const ob = Number.isFinite(Number(b.order)) ? Number(b.order) : 0;
    return oa - ob || cmpS(a.name, b.name) || cmpS(a.id, b.id);
  });
  const known = new Set(rawGroups.map((g) => g.id));

  let projItems = [];
  const pv = gv.projects;
  if (Array.isArray(pv)) projItems = pv;
  else if (pv && Array.isArray(pv.items)) projItems = pv.items;
  else if (pv && isObj(pv.items)) projItems = Object.values(pv.items);
  projItems = projItems.filter((p) => p && p.id != null && typeof p.group === 'string');

  // Drawn cards: no dead, no sub-agents; grouped; ranked needs first, then newest state_since.
  const eligible = [];
  for (const c of cards) {
    if (!c || c.state === 'dead' || c.sub) continue;
    const id =
      c.id || String(c.host == null ? '' : c.host) + '/' + String(c.key == null ? '' : c.key);
    if (!id) continue;
    const rawG = c.project_group || UNGROUPED;
    const gid = rawG === UNGROUPED || known.has(rawG) ? rawG : UNGROUPED;
    eligible.push({
      c,
      id,
      gid,
      needs: isNeeds(c.state),
      since: String(c.state_since == null ? '' : c.state_since),
    });
  }
  eligible.sort((a, b) => {
    if (a.needs !== b.needs) return a.needs ? -1 : 1;
    if (a.since !== b.since) return a.since > b.since ? -1 : 1;
    return cmpS(a.id, b.id);
  });
  const totalEligible = eligible.length;
  const taken = eligible.slice(0, LIMITS.agentsDrawn);

  const defs = rawGroups.map((g) => ({
    id: g.id,
    name: g.name || g.id,
    colourRaw: g.colour_hex || g.colour,
  }));
  if (taken.some((a) => a.gid === UNGROUPED)) {
    defs.push({ id: UNGROUPED, name: 'Ungrouped', colourRaw: '#6b7280' });
  }
  const drawnDefs = defs.slice(0, LIMITS.groupsDrawn);
  const overflowGroups = Math.max(0, defs.length - drawnDefs.length);
  const drawnGids = new Set(drawnDefs.map((d) => d.id));
  const drawnAgents = taken.filter((a) => drawnGids.has(a.gid));
  const overflowAgents = totalEligible - drawnAgents.length;
  const countOf = (gid) => drawnAgents.reduce((k, a) => k + (a.gid === gid ? 1 : 0), 0);
  // Home slots in the agent side's hemisphere, ordered like the web graph's circles
  const side = normSide(o.side);
  const eye = [0, SPACE.eye, 0];
  const radii = drawnDefs.map((d) => groupRadius(countOf(d.id), { loose: d.id === UNGROUPED }));
  const gpos = graphPlaces(
    drawnDefs.map((d, i) => ({ id: d.id, n: countOf(d.id) })),
    isObj(o.graph) ? o.graph : {},
  );
  const hemi = hemiLayout(
    drawnDefs.map((d, i) => ({ id: d.id, r: radii[i], gx: gpos[i][0], gy: gpos[i][1] })),
    side,
    { eye },
  );
  const focusGid = o.focusGid == null ? null : o.focusGid;
  const collapsedP = new Set(projItems.filter((p) => p.collapsed).map((p) => p.id));

  const groups = [];
  const projects = [];
  const agentPos = new Map();
  const agentPid = new Map();
  const agentMaster = new Map();
  const agentLayer = new Map();
  const agentOrb = new Map();
  const hidden = new Set();

  for (let gi = 0; gi < drawnDefs.length; gi++) {
    const def = drawnDefs[gi];
    const gid = def.id;
    const lp = lGroups[gid];
    let placeVal;
    if (validPlace(lp)) {
      // a hand-placed sphere keeps its place wherever it is
      placeVal = modelPlace(lp);
      placeVal.pos = clampFree(placeVal.pos, radii[gi] * (placeVal.scale || 1), eye, {
        inside: (placeVal.scale || 1) > 1,
      });
    } else {
      const hp = hemi.get(gid) || [0, D.rowY, -D.rowR];
      placeVal = { pos: hp.slice(), rot: facing(hp, eye), space: 'local-floor' };
    }
    const members = drawnAgents.filter((a) => a.gid === gid);
    const memberMap = new Map(members.map((a) => [a.id, a]));
    const centre = placeVal.pos;
    const yaw = yawOf(placeVal.rot);
    const loose = gid === UNGROUPED;
    const focus = focusGid === gid;
    const r = groupRadius(members.length, { loose, focus });
    const crowd = crowdScale(members.length);
    const gRec = {
      id: gid,
      name: def.name,
      colour: colourOf(def.colourRaw, colourFn),
      place: placeVal,
      r,
      scale: placeVal.scale || 1,
      count: members.length,
      needs: members.filter((a) => a.needs).length,
      more: false,
      loose,
      focus,
      bead: members.length === 0,
    };
    groups.push(gRec);

    // Projects with >= 1 drawn member, then loose agents; a drawn master IS its crystal, a collapsed project folds.
    const gProjects = [];
    for (const p of projItems) {
      if (p.group !== gid) continue;
      const seen = new Set();
      const order = Array.isArray(p.members) ? p.members : [];
      const present = [];
      for (const m of order) {
        if (typeof m === 'string' && memberMap.has(m) && !seen.has(m)) {
          seen.add(m);
          present.push(m);
        }
      }
      if (!present.length) continue;
      const master = typeof p.master === 'string' && present.includes(p.master) ? p.master : null;
      const ordered = master ? [master, ...present.filter((m) => m !== master)] : present;
      gProjects.push({
        id: p.id,
        name: p.name || p.id,
        members: ordered,
        master,
        collapsed: collapsedP.has(p.id),
      });
    }
    gProjects.sort((a, b) => cmpS(a.name, b.name) || cmpS(a.id, b.id));
    const inProject = new Set();
    for (const p of gProjects) for (const m of p.members) inProject.add(m);
    const loosers = members
      .filter((a) => !inProject.has(a.id))
      .sort((a, b) => cmpS(a.c.sid, b.c.sid) || cmpS(a.id, b.id));

    const orb = r4(D.orbR * crowd);
    const layout3d = !!LAYOUT3D.on;
    const projectClear = (master) =>
      master
        ? D.orbR * D.masterScale * D.frameW * Math.max(1, D.frameH) + D.orbR + 0.04
        : D.projectRing;
    const ringCount = (p) => p.members.filter((ref) => !(p.master && ref === p.master)).length;
    const projectRing = (p) => {
      if (p.collapsed) return 0;
      if (!layout3d) return projectRingR(ringCount(p), !!p.master);
      return capSpots(ringCount(p), [0, 0, 0], 0, projectClear(!!p.master), p.id, LAYOUT3D).rho;
    };
    const items = [
      ...gProjects.map((p) => ({ type: 'project', p, ring: projectRing(p) })),
      ...loosers.map((a) => ({ type: 'agent', a })),
    ];
    const spots = groupSpots(
      items.map((it) => (it.type === 'project' ? it.ring + orb : orb)),
      r,
      layout3d ? LAYOUT3D : { ...LAYOUT3D, on: 0 },
    );
    const layers = spotLayers(items.length);
    const right = rotateYVec([1, 0, 0], yaw);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const rot = rotateYVec(spots[i], yaw);
      let itemPos = [r4(centre[0] + rot[0]), r4(centre[1] + rot[1]), r4(centre[2] + rot[2])];
      let headLocal = spots[i];
      const layer = layers[i];
      if (it.type === 'project') {
        // a moved head: its stored offset (same group only) replaces the spot; the master and the ring follow
        const lp = lProjects[it.p.id];
        if (
          isObj(lp) &&
          lp.gid === gid &&
          Array.isArray(lp.off) &&
          lp.off.length === 3 &&
          lp.off.every(finite)
        ) {
          const ro = rotateYVec(lp.off, yaw);
          itemPos = [r4(centre[0] + ro[0]), r4(centre[1] + ro[1]), r4(centre[2] + ro[2])];
          headLocal = lp.off;
        }
      }
      if (it.type === 'project') {
        const p = it.p;
        const folded = p.collapsed ? p.members.filter((ref) => ref !== p.master) : [];
        projects.push({
          id: p.id,
          gid,
          name: p.name,
          pos: itemPos,
          layer,
          members: p.members.slice(),
          master: p.master,
          ring: it.ring,
          collapsed: !!p.collapsed,
          folded: folded.length,
          foldedNeeds: folded.filter((ref) => memberMap.get(ref) && memberMap.get(ref).needs)
            .length,
        });
        // members on a ring in the plane facing the user (the group's local x / y), the master at the crystal's place
        const ringMembers = p.members.filter((ref) => !(p.master && ref === p.master));
        const m = ringMembers.length;
        const cap =
          layout3d && !p.collapsed
            ? capSpots(m, headLocal, r - orb - 0.03, projectClear(!!p.master), p.id, LAYOUT3D)
            : null;
        for (const ref of p.members) {
          let pos;
          if (p.master && ref === p.master) pos = itemPos.slice();
          else if (p.collapsed) {
            hidden.add(ref);
            continue;
          } else if (layout3d) {
            const j = ringMembers.indexOf(ref);
            const rp = rotateYVec(cap.pts[j], yaw);
            pos = [r4(centre[0] + rp[0]), r4(centre[1] + rp[1]), r4(centre[2] + rp[2])];
          } else {
            const j = ringMembers.indexOf(ref);
            const angle = Math.PI / 2 + Math.PI / Math.max(1, m) + (TAU * j) / Math.max(1, m); // two members sit left and right
            const dx = it.ring * Math.cos(angle),
              dy = it.ring * Math.sin(angle);
            pos = [
              r4(itemPos[0] + right[0] * dx),
              r4(itemPos[1] + dy),
              r4(itemPos[2] + right[2] * dx),
            ];
          }
          agentPos.set(ref, pos);
          agentPid.set(ref, p.id);
          agentMaster.set(ref, !!(p.master && ref === p.master));
          agentLayer.set(ref, layer);
        }
      } else {
        const a = it.a;
        agentPos.set(a.id, itemPos);
        agentPid.set(a.id, null);
        agentMaster.set(a.id, false);
        agentLayer.set(a.id, layer);
      }
    }
    for (const a of members) agentOrb.set(a.id, orb);

    // Stored offsets apply only when the agent's current group matches the stored gid.
    for (const a of members) {
      if (hidden.has(a.id)) continue;
      // a master head is its project's place: a stored project offset wins over an older offset of the master
      if (
        agentMaster.get(a.id) &&
        isObj(lProjects[agentPid.get(a.id)]) &&
        lProjects[agentPid.get(a.id)].gid === gid
      )
        continue;
      const lo = lAgents[a.id];
      if (!isObj(lo) || lo.gid !== gid || !Array.isArray(lo.off) || lo.off.length !== 3) continue;
      if (!lo.off.every(finite)) continue;
      const rot = rotateYVec(lo.off, yaw);
      agentPos.set(a.id, [r4(centre[0] + rot[0]), r4(centre[1] + rot[1]), r4(centre[2] + rot[2])]);
    }
  }

  const agents = drawnAgents
    .filter((a) => !hidden.has(a.id))
    .map((a) => {
      const c = a.c;
      const master = !!agentMaster.get(a.id);
      const orb = agentOrb.get(a.id) || D.orbR;
      return {
        id: a.id,
        sid: c.sid || '',
        name: c.name || c.sid || c.key || a.id,
        kind: c.kind || '',
        host: c.host || '',
        hostColour: hostColours[c.host] || '#8b93a3',
        state: c.state || '',
        bucket: c.bucket == null ? null : c.bucket,
        gid: a.gid,
        pid: agentPid.get(a.id) || null,
        master,
        shape: master ? 'octa' : 'orb',
        layer: agentLayer.get(a.id) || 1,
        pos: agentPos.get(a.id) || [0, 0, 0],
        r: master ? r4(Math.max(D.orbR, orb) * D.masterScale) : orb,
        title: c.title || '',
        needs: a.needs,
      };
    });
  agents.sort((a, b) => cmpS(a.id, b.id));

  return {
    groups,
    projects,
    agents,
    overflow: { groups: overflowGroups, agents: overflowAgents },
    side,
  };
}

// 3D: a point within D.projectSnap of a project crystal joins it; inside a group's sphere it lands in that group (the
// most central one when spheres overlap); anywhere else is empty space.
export function dropTarget(p, model, { exclude = null } = {}) {
  if (!Array.isArray(p) || p.length < 3) return { kind: 'empty' };
  if (!model) return { kind: 'empty' };
  const projects = Array.isArray(model.projects) ? model.projects : [];
  let bestP = null,
    bestPd = Infinity;
  for (const pr of projects) {
    if (!pr || !Array.isArray(pr.pos)) continue;
    const d = dist3(p, pr.pos);
    if (d > D.projectSnap) continue;
    if (d < bestPd || (d === bestPd && bestP && cmpS(pr.id, bestP.id) < 0)) {
      bestP = pr;
      bestPd = d;
    }
  }
  if (bestP) return { kind: 'project', pid: bestP.id, gid: bestP.gid };

  const groups = Array.isArray(model.groups) ? model.groups : [];
  let bestG = null,
    bestScore = Infinity;
  for (const g of groups) {
    if (!g || g.id === exclude) continue;
    const centre = g.place && g.place.pos;
    if (!Array.isArray(centre)) continue;
    const gr = (g.r || 0) * (finite(g.scale) ? g.scale : 1);
    const d = dist3(p, centre);
    if (d > gr) continue;
    const score = d / (gr || 1);
    if (score < bestScore) {
      bestScore = score;
      bestG = g;
    }
  }
  if (bestG) return { kind: 'group', gid: bestG.id };
  return { kind: 'empty' };
}

export function dropAction(drag, target, model) {
  if (!drag || !target) return { op: 'none' };
  const from = drag.from || [0, 0, 0];
  const to = drag.to || from;
  if (dist3(from, to) < D.ghostMinMove) return { op: 'none' };
  const groups = model && Array.isArray(model.groups) ? model.groups : [];
  const projects = model && Array.isArray(model.projects) ? model.projects : [];
  const agents = model && Array.isArray(model.agents) ? model.agents : [];
  const groupOf = (gid) => groups.find((g) => g.id === gid) || null;
  const projectOf = (pid) => projects.find((p) => p.id === pid) || null;

  // every offset goes through the inverse of the DRAWN transform (the sphere's scale and turn), not the saved place
  const offsetAction = (ref, gid, at, layer = 1) => {
    const g = groupOf(gid);
    if (!g) return { op: 'none' };
    return { op: 'offset', ref, gid, off: localOffset(at, g, layer) };
  };

  if (drag.kind === 'agent') {
    const id = drag.id;
    const agent = agents.find((a) => a.id === id) || null;
    const ownGid = agent ? agent.gid : null;
    const layer = agent && Number.isFinite(agent.layer) ? agent.layer : 1;
    // a master head IS its project's crystal: dropped in its own group it moves the project (members follow)
    if (
      agent &&
      agent.master &&
      agent.pid &&
      ((target.kind === 'group' && target.gid === ownGid) ||
        (target.kind === 'project' && target.pid === agent.pid))
    ) {
      const g = groupOf(ownGid);
      if (!g) return { op: 'none' };
      return { op: 'project-offset', pid: agent.pid, gid: ownGid, off: localOffset(to, g, layer) };
    }
    if (target.kind === 'project') {
      const proj = projectOf(target.pid);
      if (!proj) return { op: 'none' };
      if ((proj.members || []).includes(id)) return offsetAction(id, proj.gid, to, layer);
      // a join stores the drop spot too (no snap onto the member ring)
      const g = groupOf(proj.gid);
      return {
        op: 'join',
        ids: [id],
        pid: proj.id,
        gid: proj.gid,
        ...(g ? { off: localOffset(to, g, layer) } : {}),
      };
    }
    if (target.kind === 'group') {
      const gid = target.gid;
      if (gid === UNGROUPED && ownGid !== UNGROUPED) return { op: 'none' };
      if (gid !== ownGid) return { op: 'move', ids: [id], gid };
      return offsetAction(id, gid, to, layer);
    }
    if (target.kind === 'empty') return { op: 'newgroup', ids: [id], at: [to[0], to[1], to[2]] };
    return { op: 'none' };
  }
  if (drag.kind === 'project') {
    const proj = projectOf(drag.id);
    if (!proj) return { op: 'none' };
    // a drop on a crystal (its own, usually: the head is carried over it) is a drop in that crystal's group
    const gid =
      target.kind === 'group' ? target.gid : target.kind === 'project' ? target.gid : null;
    if (gid != null) {
      // inside its own group the head stays where it was dropped
      if (gid === proj.gid) {
        const g = groupOf(gid);
        return g
          ? {
              op: 'project-offset',
              pid: proj.id,
              gid,
              off: localOffset(to, g, Number.isFinite(proj.layer) ? proj.layer : 1),
            }
          : { op: 'none' };
      }
      if (gid === UNGROUPED && proj.gid !== UNGROUPED) return { op: 'none' };
      return { op: 'move', ids: (proj.members || []).slice(), gid };
    }
    return { op: 'none' };
  }
  if (drag.kind === 'group') {
    // a sphere lands where it is dropped, anywhere 0.4-8 m from the eye, facing the eye, keeping its pinch-zoom scale
    const g = groupOf(drag.id);
    const sc = g && finite(g.scale) && g.scale !== 1 ? g.scale : null;
    const at = clampFree(to, (g ? g.r : 0.2) * (sc || 1), [0, SPACE.eye, 0], {
      inside: (sc || 1) > 1,
    });
    const yaw = Math.atan2(at[0], -at[2]) * -1;
    const pl = place([at[0], at[1], at[2]], yawQuat(yaw));
    if (sc) pl.scale = sc;
    return { op: 'place-group', gid: drag.id, place: pl };
  }
  if (drag.kind === 'panel') {
    const headRaw = drag.head;
    const head = Array.isArray(headRaw)
      ? headRaw
      : headRaw && Array.isArray(headRaw.pos)
        ? headRaw.pos
        : [0, D.eye, 0];
    const p = clampPanel(to, head);
    return { op: 'place-panel', id: drag.id, place: place(p, facingQuat(p, head)) };
  }
  return { op: 'none' };
}

export function chooseMode(caps, { hello = false, preview = false } = {}) {
  const c = caps || {};
  if (!c.webgl2) return { mode: null, reason: 'WebGL2 unavailable' };
  const h = hello ? 'hello-' : '';
  if (preview || !c.xr) return { mode: h + 'preview', reason: null };
  if (c.ar) return { mode: h + 'ar', reason: null };
  return { mode: h + 'vr', reason: null };
}
