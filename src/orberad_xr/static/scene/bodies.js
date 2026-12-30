import * as phys from '../fleet/phys.js';
import { wsScale } from '../fleet/space.js';
import * as imm from '../grab/immerse.js';
import * as spin from '../grab/spin.js';
import { D } from '../kernel/dims.js';
import { bodyRow } from './backdrop.js';
import * as look from './look.js';
import { AMB, MAXB, MAXG, PULLED0, ambientRates, arr, breathOf, breathStep } from './scene.js';

export function syncBodies(scn, groups, agents, pulled) {
  const want = new Map();
  groups.forEach((g, i) => {
    if (i < MAXG)
      want.set('g:' + g.id, {
        row: i,
        kind: 'group',
        id: g.id,
        home: arr(g.place && g.place.pos),
        r: Number(g.r) || 0.2,
        scale: Number(g.scale) || 1,
        snap: !!g.snap,
      });
  });
  let k = PULLED0;
  for (const a of agents) {
    if (!pulled.has(a.id) || k >= MAXB) continue;
    want.set('a:' + a.id, {
      row: k++,
      kind: 'agent',
      id: a.id,
      home: arr(a.pos),
      r: Number(a.r) || D.orbR,
      scale: 1,
    });
  }
  for (const [key, e] of scn.bodyByKey)
    if (!want.has(key)) {
      scn.bodyByKey.delete(key);
      if (scn.bodyOf[e.row] === e) scn.bodyOf[e.row] = null;
    }
  for (let i = 0; i < MAXB; i++)
    if (scn.bodyOf[i] && !want.has(scn.bodyOf[i].key)) scn.bodyOf[i] = null;
  for (const [key, w] of want) {
    let e = scn.bodyByKey.get(key);
    if (!e) {
      e = {
        key,
        kind: w.kind,
        id: w.id,
        row: w.row,
        home: w.home.slice(),
        s: w.scale,
        sT: w.scale,
        exact: false,
        fade: 0,
        spin: w.kind === 'group' ? spin.create() : null,
        trail: w.kind === 'group' ? spin.trailCreate() : null,
        b: phys.body(key, w.home, { r: w.r }),
        r: w.r,
        held: false,
        ambW: 0,
        phi: 0,
        br: [0, 0, 0],
      };
      scn.bodyByKey.set(key, e);
    } else if (e.home[0] !== w.home[0] || e.home[1] !== w.home[1] || e.home[2] !== w.home[2]) {
      // a moved home: a drop lands there at once (like the graph's ghosts), a re-layout drifts there
      if (w.snap) {
        e.b.p[0] = w.home[0];
        e.b.p[1] = w.home[1];
        e.b.p[2] = w.home[2];
      }
      e.home = w.home.slice();
      e.homeMoved = true;
    }
    e.row = w.row;
    e.r = w.r;
    const pl = pulled.get(w.id);
    // a free (thrown, let go) body keeps flying with no spring until its own saved place comes back
    const plKey = pl && Array.isArray(pl.pos) ? pl.pos.join(',') : '';
    if (e.b.free && (e.homeMoved || plKey !== (e.plKey || '') || !!pl !== !!e.pulled)) {
      e.b.free = false;
      e.b.settled = false;
    }
    e.homeMoved = false;
    e.plKey = plKey;
    if (e.b.free) {
      e.b.layer = pl ? 1 : 0;
    } else if (pl && Array.isArray(pl.pos)) {
      phys.setTarget(e.b, pl.pos, phys.PHYS.pulled);
      e.b.layer = 1;
      e.sT =
        w.kind === 'group' && Number(pl.scale) > 0
          ? Number(pl.scale)
          : wsScale(w.kind, w.r, !!pl.open); // a pulled group keeps a two-hand scale
      e.exact = false;
    } else {
      phys.setTarget(e.b, e.home, phys.PHYS.home);
      e.b.layer = 0;
      if (!e.pinch) {
        e.sT = w.scale;
        e.exact = e.s === w.scale || e.exact;
      }
    }
    e.pulled = !!pl;
    scn.bodyOf[e.row] = e;
  }
  scn.physList = [...scn.bodyByKey.values()].map((e) => e.b);
  scn.bodiesDirty = true;
}

export const rowOf = (scn, kind, id) => {
  const e = scn.bodyByKey.get((kind === 'agent' ? 'a:' : 'g:') + id);
  return e ? e.row : -1;
};

export function stepBodies(scn, dt) {
  let moved = phys.step(dt, scn.physList) || scn.bodiesDirty;
  const capK = imm.capK();
  if (scn.BU.uCapK.value !== capK) {
    scn.BU.uCapK.value = capK;
    moved = true;
  } // the Tuning slider sphere.agentMaxM
  const bk = AMB.on ? AMB.bobK : 0;
  if (scn.BOB_U.uBobK.value !== bk) {
    scn.BOB_U.uBobK.value = bk;
    scn.bobK = bk;
    moved = true;
  } else scn.bobK = bk;
  // the head in local space, for the inside test of every sphere (no ambient turn around a user standing in it)
  scn.camera.getWorldPosition(scn.ambHeadV);
  scn.world.worldToLocal(scn.ambHeadV);
  const headL = [scn.ambHeadV.x, scn.ambHeadV.y, scn.ambHeadV.z];
  for (const e of scn.bodyByKey.values()) {
    e.b.r = e.r * e.s;
    if (e.s !== e.sT) {
      e.s = e.exact || e.pinch ? e.sT : e.s + (e.sT - e.s) * (1 - Math.exp(-8 * dt));
      if (Math.abs(e.s - e.sT) < 1e-4) e.s = e.sT;
      moved = true;
    }
    // differential rotation weight and breathing of the group's layers
    if (e.kind === 'group') {
      const held = e.b.held || e.pinch || scn.ambHold.has(e.id);
      // no autonomous turn: the amplitude is kicked only by what the user does to this sphere (a turn: the angular
      // speed of the frame's user dq; a carry from outside: speed / radius (a carry with the head inside is the swim / walk: the user
      // moves, not the sphere; a pinch / zoom / the immersion ease scales, it does not turn); an agent dragged in it: AMB.dragW) and decays over AMB.decayS to exactly 0
      const R = Math.max(1e-3, e.r * e.s);
      const inside = Math.hypot(headL[0] - e.b.p[0], headL[1] - e.b.p[1], headL[2] - e.b.p[2]) < R;
      let uw = e.kickQ ? spin.dqSpeed(e.kickQ, dt) : 0;
      if (e.b.held && !e.pinch && e.lastP && dt > 0 && !inside)
        uw = Math.max(
          uw,
          Math.hypot(e.b.p[0] - e.lastP[0], e.b.p[1] - e.lastP[1], e.b.p[2] - e.lastP[2]) / dt / R,
        );
      if (scn.ambHold.has(e.id)) uw = Math.max(uw, Number(AMB.dragW) || 0);
      e.kickQ = null;
      e.lastP = e.b.p.slice();
      e.ambA = spin.ambKick(spin.ambDecay(e.ambA || 0, dt), uw);
      e.inside = inside;
      e.ambW = !AMB.on || scn.reducedSpin ? 0 : spin.ambFollow(e.ambW || 0, e.ambA, dt, held);
      e.phi = breathStep(e.phi || 0, dt, e.ambW);
      const ph = look.phaseOf('g:' + e.id);
      const br1 = breathOf(e.phi + Math.PI * 2 * ph, 1, e.ambW);
      const br2 = breathOf(e.phi + Math.PI * 2 * ph, 2, e.ambW);
      if (!e.br) e.br = [0, 0, 0];
      if (e.br[1] !== br1 || e.br[2] !== br2) {
        e.br[1] = br1;
        e.br[2] = br2;
        moved = true;
      }
    }
    if (e.spin && (!e.spin.sleep || e.spinIn || e.ambW > 0)) {
      const inp = { ...(e.spinIn || {}), reduced: scn.reducedSpin };
      if (e.ambW > 0) {
        const ph = look.phaseOf('g:' + e.id);
        const axis = spin.rotate(e.spin.q[0], [0, 1, 0]);
        inp.ambient = { ...ambientRates(ph, e.ambW), axis };
      }
      spin.step(e.spin, dt, inp);
      e.spinIn = null;
      moved = true;
    }
    if (
      e.trail &&
      spin.trailStep(e.trail, e.b.p, dt, { radius: e.r * e.s, reduced: scn.reducedSpin })
    )
      moved = true;
    if (e.b.free && e.b.settled && !e.reported) {
      e.reported = true;
      scn.settledQ.push({ kind: e.kind, id: e.id, pos: e.b.p.slice(), pulled: !!e.pulled });
    }
    if (!e.b.free) e.reported = false;
  }
  if (!moved) return false;
  for (let i = 0; i < MAXB; i++) {
    const e = scn.bodyOf[i];
    if (!e) continue;
    e.cur = e.b.p;
    const q = e.spin ? e.spin.q : null;
    bodyRow(
      scn,
      i,
      e.b.p,
      e.s,
      e.home,
      e.fade,
      q ? q[0] : scn.QI,
      q ? q[1] : scn.QI,
      q ? q[2] : scn.QI,
      e.trail ? e.trail.o : null,
      e.br || null,
    );
  }
  scn.bodyTex.needsUpdate = true;
  scn.bodiesDirty = false;
  return true;
}
