import { D } from '../kernel/dims.js';
import * as xrcont from '../math/cont.js';
import { rowOf, syncBodies } from './bodies.js';
import { applyFlags, isCarried } from './hover.js';
import { labelCap, setLabelState } from './labels.js';
import * as look from './look.js';
import { bodyLocal, toLocalRow } from './pick.js';
import { IDLE_SLOT, MAX, MAXG, MAXL, MAXP, arr, hexRgb } from './scene.js';

const setM = (scn, mesh, i, pos, sx, sy = sx, sz = sx) => {
  scn.dummy.position.set(pos[0], pos[1], pos[2]);
  scn.dummy.quaternion.identity();
  scn.dummy.scale.set(sx, sy, sz);
  scn.dummy.updateMatrix();
  mesh.setMatrixAt(i, scn.dummy.matrix);
};

const flag = (scn, ...attrs) => {
  for (const a of attrs) a.needsUpdate = true;
};

const initials = (scn, name) => {
  const w = String(name || '?')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)).toUpperCase();
};

export function update(scn, model, opts = {}) {
  scn.lastModel = model;
  scn.lastOpts = opts;
  const firstUpdate = scn.updateCount === 0;
  // the continuity glide's previous drawn positions (with their current disp), taken before the rebuild
  const prev = new Map();
  if (!firstUpdate && !scn.reducedMotion) {
    const pout = [0, 0, 0];
    for (const it of scn.fleetItems.agents) {
      const key = 'agent:' + it.id;
      bodyLocal(scn, it.b, it.layer || 0, it.local, pout, null); // the REST position (no disp): the glide carries the change of rest, the old glide and the external part stay
      prev.set(key, {
        b: it.b,
        layer: it.layer || 0,
        drawn: pout.slice(),
        local: it.local.slice(),
      });
    }
    for (const it of scn.fleetItems.projects) {
      if (it.fold) continue;
      const key = 'project:' + it.id;
      bodyLocal(scn, it.b, it.layer || 0, it.local, pout, null); // the REST position (no disp): the glide carries the change of rest, the old glide and the external part stay
      prev.set(key, {
        b: it.b,
        layer: it.layer || 0,
        drawn: pout.slice(),
        local: it.local.slice(),
      });
    }
  }
  scn.updateCount++;
  if (Array.isArray(opts.selectedIds)) scn.selectedIds = new Set(opts.selectedIds);
  const groups = Array.isArray(model.groups) ? model.groups : [];
  const projects = Array.isArray(model.projects) ? model.projects : [];
  const agents = Array.isArray(model.agents) ? model.agents : [];
  const pulled = opts.pulled instanceof Map ? opts.pulled : new Map();
  syncBodies(scn, groups, agents, pulled);
  scn.groupMap = new Map();
  scn.projectMap = new Map();
  scn.agentMap = new Map();
  scn.fleetItems.agents = [];
  scn.fleetItems.projects = [];
  scn.fleetItems.groups = [];
  // displacement slots (agents 0..399, plain crystals 400+, a master project = its master's agent slot)
  const agentSlots = new Map();
  {
    let ai0 = 0,
      mi0 = 0,
      oi0 = 0;
    for (const a of agents) {
      if (ai0 >= MAX) break;
      const octa = a.shape === 'octa';
      const k = octa ? mi0++ : oi0++;
      if (octa && k >= MAXP) continue;
      agentSlots.set(a.id, ai0);
      ai0++;
    }
  }
  const newSlotOfKey = new Map(),
    newKeyOfSlot = new Map();
  for (const [id, slot] of agentSlots) {
    const key = 'agent:' + id;
    newSlotOfKey.set(key, slot);
    newKeyOfSlot.set(slot, key);
  }
  const desired = new Map();
  const big = new Set(groups.filter((g) => (Number(g.count) || 0) > 60).map((g) => g.id)); // level of detail

  // group shells
  let gi = 0;
  for (const g of groups) {
    if (gi >= MAXG) break;
    const p = arr(g.place && g.place.pos),
      r = Number(g.r) || 0.4,
      ph = look.phaseOf('g:' + g.id);
    setM(scn, scn.shells, gi, p, r);
    scn.shellA.aColor.setXYZ(gi, ...hexRgb(g.colour));
    const sel = g.focus || opts.selectedGid === g.id ? 1 : 0;
    scn.shellA.aMood.setXYZW(gi, (Number(g.needs) || 0) > 0 ? 1 : 0, 0, sel, g.loose ? 1 : 0);
    scn.shellA.aPh.setX(gi, ph);
    scn.shellA.aBody.setXY(gi, gi, 0);
    scn.groupMap.set(g.id, {
      id: g.id,
      name: g.name,
      colour: g.colour,
      r,
      place: g.place,
      needs: Number(g.needs) || 0,
      idx: gi,
      ph,
      hover: -1,
      lockZ: -1,
      sel,
      pos: p,
      bead: !!g.bead,
    });
    scn.fleetItems.groups.push({
      id: g.id,
      local: p,
      gph: ph,
      pos: [0, 0, 0],
      r0: r,
      r,
      b: gi,
      layer: 0,
    });
    // the sign below the sphere, a red needs-you count on top, and the faint symbol it becomes when crowded out
    // top; an empty group (a bead) shows its name only when hovered or near (setLabelState / the frame loop)
    desired.set('g:' + g.id, {
      text: g.name || g.id,
      colour: '#e9ecf3',
      px: 50,
      cap: g.bead ? 0.04 : 0.052,
      plate: true,
      pip: g.colour,
      pos: [p[0], p[1] - r - 0.06, p[2]],
      gph: ph,
      body: [gi, 0],
      bead: g.bead ? g.id : null,
    });
    if ((Number(g.needs) || 0) > 0)
      desired.set('c:' + g.id, {
        text: `! ${g.needs}`,
        colour: '#ffffff',
        px: 44,
        cap: 0.05,
        plate: true,
        pip: null,
        bg: '#c2313f',
        pos: [p[0], p[1] + r + 0.05, p[2]],
        gph: ph,
        body: [gi, 0],
      });
    // the faint symbol a crowded-out group becomes: initials in a thin ring, ~3.5 cm, 25 % alpha
    desired.set('f:' + g.id, {
      text: initials(scn, g.name || g.id),
      colour: '#cfd8ea',
      px: 40,
      cap: (0.035 / 1.8) * 1.0,
      ring: true,
      alpha: 0.28,
      pos: p,
      gph: ph,
      body: [gi, 0],
      symbol: true,
    });
    gi++;
  }
  scn.shells.count = gi;
  flag(
    scn,
    scn.shells.instanceMatrix,
    scn.shellA.aColor,
    scn.shellA.aMood,
    scn.shellA.aPh,
    scn.shellA.aBody,
  );

  // project crystals and their threads; a project whose master is drawn is the master's octahedron instead
  let pi = 0,
    ti = 0;
  const agentById = new Map(agents.map((a) => [a.id, a]));
  const bodyOfAgent = (a) => {
    const pr = rowOf(scn, 'agent', a.id);
    if (pr >= 0) return [pr, 0];
    const g = scn.groupMap.get(a.gid);
    return [g ? g.idx : 0, a.layer || 1];
  };
  for (const p of projects) {
    const pos = arr(p.pos),
      grp = scn.groupMap.get(p.gid),
      gph = grp ? grp.ph : 0,
      col = hexRgb(grp ? grp.colour : '#7c9cff');
    const master = p.master && agentById.has(p.master) ? agentById.get(p.master) : null;
    const pb = master ? bodyOfAgent(master) : [grp ? grp.idx : 0, p.layer || 1];
    const masterSlot = master
      ? agentSlots.has(master.id)
        ? agentSlots.get(master.id)
        : IDLE_SLOT
      : null;
    let idx = -1,
      pSlot = master ? masterSlot : IDLE_SLOT;
    if (!master && pi < MAXP) {
      const carried = isCarried(scn, 'project', p.id);
      const slot = 400 + pi;
      setM(
        scn,
        scn.crystals,
        pi,
        pos,
        carried ? 0 : D.crystalR,
        carried ? 0 : D.crystalR * 1.45,
        carried ? 0 : D.crystalR,
      ); // hidden while carried
      scn.crystalA.aColor.setXYZ(pi, ...col);
      scn.crystalA.aInfo.setXYZW(pi, 0, look.phaseOf(p.id), gph, 0);
      scn.crystalA.aBody.setXY(pi, pb[0], pb[1]);
      scn.crystalA.aSlot.setX(pi, slot);
      idx = pi++;
      pSlot = slot;
      newSlotOfKey.set('project:' + p.id, slot);
      newKeyOfSlot.set(slot, 'project:' + p.id);
      scn.fleetItems.projects.push({
        id: p.id,
        key: 'project:' + p.id,
        local: pos,
        gph,
        pos: [0, 0, 0],
        r0: D.crystalR * 1.4,
        r: D.crystalR * 1.4,
        b: pb[0],
        layer: pb[1],
        cap: true,
      });
      // a plain crystal gets a name label (a master's name is already in italics on the master's label)
      desired.set('n:' + p.id, {
        text: p.name || p.id,
        colour: '#e9ecf3',
        px: 36,
        cap: 0.034,
        plate: true,
        pip: grp ? grp.colour : null,
        pos,
        yoff: D.crystalR * 1.45 + 0.05,
        gph,
        project: p.id,
        body: pb,
      });
    } else if (master) {
      newSlotOfKey.set('project:' + p.id, masterSlot);
    }
    scn.projectMap.set(p.id, {
      id: p.id,
      gid: p.gid,
      pos,
      members: p.members || [],
      master: master ? p.master : null,
      idx,
      hover: -1,
      slot: pSlot,
    });
    for (const ref of p.members || []) {
      if (ref === p.master || ti >= scn.MAXT) continue;
      const a = agentById.get(ref);
      if (!a) continue;
      const ab = bodyOfAgent(a);
      const aSlot = agentSlots.has(a.id) ? agentSlots.get(a.id) : IDLE_SLOT;
      for (const [k, q, alphaV, bb, sl] of [
        [0, pos, 0.85, pb, pSlot],
        [1, arr(a.pos), 0.3, ab, aSlot],
      ]) {
        const v = ti * 2 + k;
        scn.tPos[v * 3] = q[0];
        scn.tPos[v * 3 + 1] = q[1];
        scn.tPos[v * 3 + 2] = q[2];
        scn.tPh[v] = gph;
        scn.tCol[v * 4] = col[0];
        scn.tCol[v * 4 + 1] = col[1];
        scn.tCol[v * 4 + 2] = col[2];
        scn.tCol[v * 4 + 3] = alphaV;
        scn.tBody[v * 2] = bb[0];
        scn.tBody[v * 2 + 1] = bb[1];
        scn.tSlot[v] = sl;
      }
      ti++;
    }
    // a folded project's count badge (red when one needs you), also the fold switch
    if (p.collapsed && p.folded > 0) {
      const top = master ? (Number(master.r) || D.orbR) * 1.4 : D.crystalR * 1.6;
      desired.set('p:' + p.id, {
        text: '+' + p.folded,
        colour: '#ffffff',
        px: 40,
        cap: 0.04,
        plate: true,
        pip: null,
        bg: p.foldedNeeds ? '#c2313f' : '#3a4357',
        pos: [pos[0] + 0.06, pos[1] + top + 0.03, pos[2]],
        gph,
        body: pb,
      });
    }
    if (p.members && p.members.length > 1)
      scn.fleetItems.projects.push({
        id: 'fold:' + p.id,
        key: null,
        local: [
          pos[0] + 0.06,
          pos[1] + (master ? (Number(master.r) || D.orbR) * 1.4 : D.crystalR * 1.6) + 0.03,
          pos[2],
        ],
        gph,
        pos: [0, 0, 0],
        r0: 0.03,
        r: 0.03,
        b: pb[0],
        layer: pb[1],
        fold: true,
      });
  }
  scn.crystals.count = pi;
  flag(
    scn,
    scn.crystals.instanceMatrix,
    scn.crystalA.aColor,
    scn.crystalA.aInfo,
    scn.crystalA.aBody,
    scn.crystalA.aSlot,
  );
  scn.lineGeo.setDrawRange(0, ti * 2);
  flag(
    scn,
    scn.lineGeo.attributes.position,
    scn.lineGeo.attributes.aPh,
    scn.lineGeo.attributes.aCol,
    scn.lineGeo.attributes.aBody,
    scn.lineGeo.attributes.aSlot,
  );

  // agents: orb (or a master's octahedron) + aura + harness glyph (+ state badge)
  let ai = 0,
    gl = 0,
    oi = 0,
    mi = 0;
  for (const a of agents) {
    if (ai >= MAX) break;
    const pos = arr(a.pos),
      r = Number(a.r) || D.orbR;
    let aura = look.auraOf(a.state, { reduced: scn.reducedMotion });
    // a crowded sphere animates only what matters: working and needs-you auras
    if (
      big.has(a.gid) &&
      aura.motion !== 'orbit' &&
      aura.motion !== 'ripple' &&
      aura.motion !== 'none'
    )
      aura = { ...aura, motion: 'still', motionId: look.MOTION_IDS.still };
    const grp = scn.groupMap.get(a.gid),
      gph = grp ? grp.ph : 0,
      ph = look.phaseOf(a.id);
    const ab = bodyOfAgent(a);
    const host = hexRgb(a.hostColour);
    const octa = a.shape === 'octa';
    const carried = isCarried(scn, 'agent', a.id); // the original is hidden while its ghost is carried
    const m = octa ? scn.octas : scn.orbs,
      A = octa ? scn.octaA : scn.orbA,
      k = octa ? mi++ : oi++;
    if (octa && k >= MAXP) continue;
    const slot = agentSlots.has(a.id) ? agentSlots.get(a.id) : IDLE_SLOT;
    setM(scn, m, k, pos, carried ? 0 : octa ? r * 1.15 : r);
    A.aColor.setXYZ(k, ...host);
    A.aInfo.setXYZW(k, aura.id, ph, gph, 0);
    A.aBody.setXY(k, ab[0], ab[1]);
    A.aSlot.setX(k, slot);
    setM(scn, scn.auras, ai, pos, carried ? 0 : 1);
    const ext = aura.motion === 'ripple' ? 3.3 : 2.1; // the quad's half size in orb radii (the ripple reaches 3 radii)
    scn.auraA.aInfo.setXYZW(ai, aura.id, ph, gph, 0);
    scn.auraA.aOff.setXYZ(ai, 0, 0, 0);
    scn.auraA.aSize.setX(ai, carried ? 0 : 2 * ext * r);
    scn.auraA.aExtra.setXYZW(ai, aura.motionId, ext, aura.motion === 'ripple' ? 1.25 : 1, 0);
    scn.auraA.aTone.setXYZ(ai, ...hexRgb(aura.tone));
    scn.auraA.aBody.setXY(ai, ab[0], ab[1]);
    scn.auraA.aSlot.setX(ai, slot);
    const glyphIdx = [];
    const putGlyph = (cell, ox, oy, oz, size, tone) => {
      if (gl >= 2 * MAX) return;
      setM(scn, scn.glyphs, gl, pos, carried ? 0 : 1);
      scn.glyphA.aInfo.setXYZW(gl, aura.id, ph, gph, 0);
      scn.glyphA.aOff.setXYZ(gl, ox, oy, oz);
      scn.glyphA.aSize.setX(gl, carried ? 0 : size);
      scn.glyphA.aExtra.setXYZW(gl, ...look.cellRect(cell));
      scn.glyphA.aTone.setXYZ(gl, ...tone);
      scn.glyphA.aBody.setXY(gl, ab[0], ab[1]);
      scn.glyphA.aSlot.setX(gl, slot);
      glyphIdx.push(gl);
      gl++;
    };
    // the harness symbol on the orb's face (towards the viewer), in the host colour lifted towards white for contrast
    putGlyph(
      look.harnessCell(a.kind),
      0,
      0,
      r * (octa ? 1.2 : 1.02),
      r * (octa ? 1.1 : 1.3),
      host.map((v) => v * 0.7 + 0.3),
    );
    if (aura.badge) {
      const bigB = aura.motion === 'ripple';
      putGlyph(
        look.glyphCell(aura.badge),
        r * 0.85,
        r * 0.9,
        r * 1.1,
        r * (bigB ? 1.35 : 0.85),
        [1, 1, 1],
      );
    }
    scn.agentMap.set(a.id, {
      id: a.id,
      kind: a.kind,
      hostColour: a.hostColour,
      state: a.state,
      pos,
      r,
      title: a.title,
      name: a.name,
      sid: a.sid,
      gid: a.gid,
      needs: a.needs,
      idx: ai,
      mi: k,
      octa,
      glyphIdx,
      ph,
      gph,
      flags: -1,
      body: ab,
      slot,
    });
    scn.fleetItems.agents.push({
      id: a.id,
      key: 'agent:' + a.id,
      local: pos,
      gph,
      ph,
      pos: [0, 0, 0],
      r0: Math.max(D.orbHit, r * 1.2),
      r: Math.max(D.orbHit, r * 1.2),
      b: ab[0],
      layer: ab[1],
      cap: true,
    });
    // every drawn agent's name is in the atlas; setLabelState decides which show; a master's carries its project in italics
    const proj = octa ? projects.find((pr) => pr.master === a.id) : null;
    if (!carried)
      desired.set('a:' + a.id, {
        text: a.name || a.sid || a.id,
        sub: proj ? proj.name : null,
        colour: '#e9ecf3',
        px: 36,
        cap: 0.034,
        plate: true,
        pip: a.hostColour,
        pos,
        yoff: r + 0.05,
        gph,
        agent: a.id,
        body: ab,
      });
    ai++;
  }
  scn.orbs.count = oi;
  scn.octas.count = mi;
  scn.auras.count = ai;
  scn.glyphs.count = gl;
  flag(
    scn,
    scn.orbs.instanceMatrix,
    scn.orbA.aColor,
    scn.orbA.aInfo,
    scn.orbA.aBody,
    scn.orbA.aSlot,
    scn.octas.instanceMatrix,
    scn.octaA.aColor,
    scn.octaA.aInfo,
    scn.octaA.aBody,
    scn.octaA.aSlot,
    scn.auras.instanceMatrix,
    scn.auraA.aInfo,
    scn.auraA.aOff,
    scn.auraA.aSize,
    scn.auraA.aExtra,
    scn.auraA.aTone,
    scn.auraA.aBody,
    scn.auraA.aSlot,
    scn.glyphs.instanceMatrix,
    scn.glyphA.aInfo,
    scn.glyphA.aOff,
    scn.glyphA.aSize,
    scn.glyphA.aExtra,
    scn.glyphA.aTone,
    scn.glyphA.aBody,
    scn.glyphA.aSlot,
  );

  // labels: atlas entries (repainted only when a text changes) and one instance each
  for (const id of Array.from(scn.atlasIds))
    if (!desired.has(id)) {
      scn.atlas.remove(id);
      scn.atlasIds.delete(id);
    }
  for (const [id, e] of desired) {
    scn.atlas.set(id, e.text, {
      colour: e.colour,
      px: e.px,
      plate: e.plate,
      pip: e.pip,
      bg: e.bg,
      sub: e.sub || null,
      alpha: e.alpha == null ? 1 : e.alpha,
      ring: !!e.ring,
    });
    scn.atlasIds.add(id);
  }
  scn.atlas.flush();
  scn.labelSlots.clear();
  let li = 0;
  // a world label is never smaller than 1.0 degree of em height from where the head is at layout time
  scn.world.updateMatrixWorld();
  scn.camera.updateMatrixWorld();
  scn.camera.getWorldPosition(scn.labelHead);
  scn.world.worldToLocal(scn.labelHead);
  for (const [id, e] of desired) {
    if (li >= MAXL) break;
    const rect = scn.atlas.rectOf(id);
    if (!rect) continue;
    const k = labelCap(scn, e.cap, e.pos, scn.labelHead) / e.px;
    setM(scn, scn.labels, li, e.pos, 1);
    scn.labelA.aOff.setXYZ(li, rect.w * k, rect.h * k, e.yoff || 0);
    scn.labelA.aExtra.setXYZW(
      li,
      rect.x / scn.atlasSize,
      1 - (rect.y + rect.h) / scn.atlasSize,
      rect.w / scn.atlasSize,
      rect.h / scn.atlasSize,
    );
    scn.labelA.aInfo.setXYZW(
      li,
      0,
      e.agent || e.bead || e.project ? 0 : 1,
      e.gph || 0,
      e.symbol ? 1 : 0,
    );
    scn.labelA.aBody.setXY(li, e.body ? e.body[0] : 0, e.body ? e.body[1] : 0);
    const lslot = e.agent
      ? scn.agentMap.get(e.agent)
        ? scn.agentMap.get(e.agent).slot
        : IDLE_SLOT
      : e.project
        ? scn.projectMap.get(e.project)
          ? scn.projectMap.get(e.project).slot
          : IDLE_SLOT
        : IDLE_SLOT;
    scn.labelA.aSlot.setX(li, lslot);
    scn.labelSlots.set(id, {
      idx: li,
      agent: e.agent || null,
      bead: e.bead || null,
      project: e.project || null,
    });
    li++;
  }
  scn.labels.count = li;
  flag(
    scn,
    scn.labels.instanceMatrix,
    scn.labelA.aOff,
    scn.labelA.aExtra,
    scn.labelA.aInfo,
    scn.labelA.aBody,
    scn.labelA.aSlot,
  );
  // rebuild the displacement slot maps, then seed the continuity glide from the old drawn positions
  scn.keyOfSlot = newKeyOfSlot;
  scn.slotOfKey = newSlotOfKey;
  scn.dispDirty = true;
  if (prev.size && !scn.reducedMotion && !firstUpdate) {
    const next = new Map();
    const nout = [0, 0, 0];
    for (const it of scn.fleetItems.agents) {
      const key = 'agent:' + it.id;
      bodyLocal(scn, it.b, it.layer || 0, it.local, nout, null);
      next.set(key, {
        b: it.b,
        layer: it.layer || 0,
        drawn: nout.slice(),
        local: it.local.slice(),
      });
    }
    for (const it of scn.fleetItems.projects) {
      if (it.fold) continue;
      const key = 'project:' + it.id;
      bodyLocal(scn, it.b, it.layer || 0, it.local, nout, null);
      next.set(key, {
        b: it.b,
        layer: it.layer || 0,
        drawn: nout.slice(),
        local: it.local.slice(),
      });
    }
    const snapSet = new Set(opts.snapIds || []);
    const seeds = xrcont.seedsFrom(prev, next, (b, l, p) => toLocalRow(scn, b, l, p), snapSet);
    for (const s of seeds) {
      if (scn.carriedSet && scn.carriedSet.has(s.key)) continue;
      xrcont.seed(scn.cont, s.key, s.delta);
    }
  }
  applyFlags(scn);
  const labelIds = Array.isArray(opts.labels)
    ? opts.labels
    : opts.labels && typeof opts.labels[Symbol.iterator] === 'function'
      ? [...opts.labels]
      : [];
  const hoverIds = Array.isArray(opts.hoverIds)
    ? opts.hoverIds
    : opts.hoverIds && typeof opts.hoverIds[Symbol.iterator] === 'function'
      ? [...opts.hoverIds]
      : [];
  const projectIds = Array.isArray(opts.projects)
    ? opts.projects
    : opts.projects && typeof opts.projects[Symbol.iterator] === 'function'
      ? [...opts.projects]
      : [];
  scn.beadNear.clear();
  setLabelState(scn, { labels: labelIds, hoverIds, projects: projectIds });
}
