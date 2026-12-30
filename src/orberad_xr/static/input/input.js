// The pure input state machine (hover, select, grip drags, push to talk): no DOM, clock, network or random.
import * as xrgrab from '../grab/grab.js';
import { pushPull, remoteDragPos, stickPanel, triggerRule } from './rules.js';
import { D } from '../kernel/dims.js';
import { scaleAbout } from '../math/geom.js';

const cloneHit = (h) => (h && typeof h === 'object' ? { ...h } : h);

const cloneObj = (o) => {
  const out = {};
  for (const k of Object.keys(o || {})) out[k] = o[k];
  return out;
};

const cloneDrag = (d) => {
  if (!d) return d;
  const out = { ...d };
  if (Array.isArray(d.from)) out.from = d.from.slice();
  if (Array.isArray(d.to)) out.to = d.to.slice();
  if (Array.isArray(d.off)) out.off = d.off.slice();
  if (Array.isArray(d.dir0)) out.dir0 = d.dir0.slice();
  if (d.ray) out.ray = { origin: d.ray.origin.slice(), dir: d.ray.dir.slice() };
  if (d.grab)
    out.grab = {
      ...d.grab,
      local: d.grab.local.slice(),
      last: { ...d.grab.last },
      objPos: d.grab.objPos.slice(),
    };
  if (d.head && typeof d.head === 'object')
    out.head = Array.isArray(d.head) ? d.head.slice() : { ...d.head };
  return out;
};

function attachSel(s, gid) {
  Object.defineProperty(s, 'selectedGid', {
    value: gid === undefined ? null : gid,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  return s;
}

function cloneState(st) {
  const drag = {};
  for (const k of Object.keys(st.drag || {})) drag[k] = cloneDrag(st.drag[k]);
  const hover = {};
  for (const k of Object.keys(st.hover || {})) hover[k] = cloneHit(st.hover[k]);
  return attachSel(
    {
      ...st,
      hover,
      drag,
      ptt: st.ptt ? { ...st.ptt } : null,
      pressAt: cloneObj(st.pressAt),
      ...(st.pose ? { pose: { ...st.pose } } : {}),
      ...(st.trig
        ? { trig: Object.fromEntries(Object.entries(st.trig).map(([k, v]) => [k, { ...v }])) }
        : {}),
    },
    st.selectedGid === undefined ? null : st.selectedGid,
  );
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// dir0: the ray's direction when the offset was taken
function ghostPos(ray, dist, off, dir0 = null) {
  if (!ray || !Array.isArray(ray.origin) || !Array.isArray(ray.dir)) return null;
  return remoteDragPos(ray, dist, off, dir0);
}

// the pose a rigid drag followed, so the wiring can trace the grab point (the grip), not the object's centre
const poseOf = (p) =>
  p && Array.isArray(p.pos)
    ? { pos: p.pos.slice(), rot: Array.isArray(p.rot) ? p.rot.slice() : null }
    : null;

const rayOf = (r) =>
  r && Array.isArray(r.origin) && Array.isArray(r.dir)
    ? { origin: r.origin.slice(), dir: r.dir.slice() }
    : null;

// Which key a controller slot answers to: its handedness when that is left/right and not taken, else by slot, else 'c<i>'.
export function handKeys(handedness) {
  const list = Array.isArray(handedness) ? handedness : [];
  const out = [];
  for (let i = 0; i < Math.max(2, list.length); i++) {
    const h = list[i] === 'left' || list[i] === 'right' ? list[i] : null;
    let k = h || (i === 0 ? 'left' : i === 1 ? 'right' : 'c' + i);
    if (out.includes(k)) k = 'c' + i;
    out.push(k);
  }
  return out;
}

function buttonIds(hit) {
  if (!hit) return { panel: null, button: null };
  const p = hit.panel;
  const panelId = p && typeof p === 'object' ? (p.id != null ? p.id : p.agent) : p;
  if (panelId != null || hit.button != null) {
    return {
      panel: panelId != null ? panelId : hit.id,
      button: hit.button != null ? hit.button : hit.id,
    };
  }
  if (typeof hit.id === 'string' && hit.id.includes(':')) {
    const i = hit.id.indexOf(':');
    return { panel: hit.id.slice(0, i), button: hit.id.slice(i + 1) };
  }
  return { panel: hit.id, button: hit.id };
}

const panelAgent = (hit) => {
  if (!hit) return null;
  if (typeof hit.agent === 'string' && hit.agent) return hit.agent;
  if (typeof hit.ref === 'string' && hit.ref) return hit.ref;
  if (hit.panel && typeof hit.panel === 'object') {
    if (typeof hit.panel.agent === 'string' && hit.panel.agent) return hit.panel.agent;
  }
  return null;
};

// `at`: the hit under the trigger when it went DOWN (the release's hover may have slipped off a small orb onto its sphere)
function doSelect(s, hand, fx, at = null) {
  const hit = at || s.hover[hand] || { kind: 'none' };
  if (hit.kind === 'agent') {
    s.focusChat = hit.id;
    fx.push({ fx: 'open-chat', ref: hit.id });
  } else if (hit.kind === 'button') {
    const ids = buttonIds(hit);
    const agent = panelAgent(hit);
    if (agent) s.focusChat = agent;
    fx.push({ fx: 'press', panel: ids.panel, button: ids.button });
  } else if (hit.kind === 'group') {
    if (s.selectedGid === hit.id) {
      s.selectedGid = null;
      fx.push({ fx: 'select-group', gid: null });
    } else {
      s.selectedGid = hit.id;
      fx.push({ fx: 'select-group', gid: hit.id });
    }
  } else if (hit.kind === 'project') {
    // a crystal (or its count badge) folds / unfolds the project's members
    const id = String(hit.id || '');
    fx.push({ fx: 'fold', pid: id.startsWith('fold:') ? id.slice(5) : id });
  } else if (hit.kind === 'none') {
    s.selectedGid = null;
    fx.push({ fx: 'select-group', gid: null });
  }
}

// Start a grab on what the hand's ray hits (an agent, project, group, or a panel by its header); true when one started.
// `ray0`: the ray when `at` was hit (its direction is the frame the offset is kept in, )
function startDrag(s, hand, ctx, fx, at = null, by = 'trigger', ray0 = null, pose0 = null) {
  if (s.ro || s.drag[hand]) return false;
  const hit = at || s.hover[hand];
  if (!hit) return false;
  let kind = null,
    id = null;
  if (hit.kind === 'agent' || hit.kind === 'project' || hit.kind === 'group') {
    kind = hit.kind;
    id = hit.id;
  } else if (hit.kind === 'button') {
    const ids = buttonIds(hit);
    if (ids.button === 'header') {
      kind = 'panel';
      id = ids.panel;
    }
  } else if (hit.kind === 'panel' && hit.grab) {
    kind = 'panel';
    id = hit.id;
  }
  if (!kind) return false;
  // (input/rules.js triggerRule): the trigger NEVER starts a move of an agent, whatever hit reached here
  if (by === 'trigger' && kind === 'agent') return false;
  for (const other of Object.keys(s.drag)) {
    if (other === hand) continue;
    const d = s.drag[other];
    if (d && d.kind === kind && d.id === id) return false;
  }
  const head =
    ctx && ctx.head ? (Array.isArray(ctx.head) ? ctx.head.slice() : { ...ctx.head }) : null;
  const point = Array.isArray(hit.point) ? hit.point.slice() : [0, 0, 0];
  const drag = {
    kind,
    id,
    by, // by: 'trigger' (a ray drag: never a throw or a flick, ) or 'grip'
    dist: Number.isFinite(hit.dist) ? hit.dist : 1,
    from: point,
    head,
    to: point.slice(),
  };
  // the grabbed thing keeps its offset from the spot the ray hit, so a platter does not jump its centre onto the ray
  if (Array.isArray(hit.center) && hit.center.length === 3) {
    drag.off = [hit.center[0] - point[0], hit.center[1] - point[1], hit.center[2] - point[2]].map(
      (v) => Math.round(v * 1e4) / 1e4,
    );
    drag.to = hit.center.slice();
    drag.from = hit.center.slice();
    const r0 = rayOf(ray0) || rayOf(s.ray && s.ray[hand]);
    if (r0) drag.dir0 = r0.dir;
  }
  // a sphere in the user space is carried rigidly: its centre keeps its place in the controller's frame (grab/grab.js), nothing
  // moves at the press; every hover carries the controller's pose
  if (hit.near && kind === 'group' && Array.isArray(hit.center) && !(ctx && ctx.legacyGrab)) {
    // legacyGrab = the older ghostPos path
    const pose = pose0 || (s.pose && s.pose[hand]) || null;
    const grab = pose ? xrgrab.grabBegin(pose, hit.center) : null;
    if (grab) {
      drag.grab = grab;
      drag.rigid = true;
    }
  }
  s.drag[hand] = drag;
  fx.push({ fx: 'drag-start', hand, kind, id });
  return true;
}

function endDrag(s, hand, fx) {
  const drag = s.drag[hand];
  if (drag) {
    fx.push({ fx: 'drop', hand, drag: cloneDrag(drag) });
    delete s.drag[hand];
  }
}

export function initial(ro = false) {
  return attachSel({
    ro: !!ro,
    hover: {},
    drag: {},
    ray: {},
    ptt: null,
    focusChat: null,
    pressAt: {},
  });
}

export function step(st, ev, ctx) {
  const s = cloneState(st);
  const fx = [];
  if (!ev || !ev.t) return { st: s, fx };
  const hand = ev.hand;
  const now = Number.isFinite(Number(ev.now)) ? Number(ev.now) : 0;

  if (ev.t === 'hover') {
    s.hover[hand] = cloneHit(ev.hit);
    if (rayOf(ev.ray)) s.ray = { ...(s.ray || {}), [hand]: rayOf(ev.ray) };
    if (ev.pose) s.pose = { ...(s.pose || {}), [hand]: ev.pose };
    const drag = s.drag[hand];
    if (drag && drag.grab) {
      // the rigid carry follows the pose; a frame without a valid pose holds the object where it is
      const r = ev.pose ? xrgrab.grabFollow(drag.grab, ev.pose) : null;
      if (r && Array.isArray(r.pos) && r.pos.every(Number.isFinite)) {
        drag.grab = r.st;
        drag.to = r.pos.slice();
        fx.push({ fx: 'ghost', hand, pos: r.pos.slice(), pose: poseOf(ev.pose) });
      }
      if (ev.ray) drag.ray = { origin: ev.ray.origin.slice(), dir: ev.ray.dir.slice() };
    } else if (drag) {
      const dist = Number.isFinite(drag.dist) ? drag.dist : 1;
      if (ev.ray) drag.ray = { origin: ev.ray.origin.slice(), dir: ev.ray.dir.slice() };
      const pos = ghostPos(ev.ray || drag.ray, dist, drag.off, drag.dir0);
      if (pos) {
        drag.to = pos;
        fx.push({ fx: 'ghost', hand, pos: pos.slice() });
      }
    }
    const tr = s.trig && s.trig[hand];
    if (tr && tr.spin) {
      // turning a sphere by its glass: the controller follows the ray; a turn of more than 2 degrees is not a select
      if (ev.ray && tr.dir0) {
        const d = ev.ray.dir,
          c = tr.dir0[0] * d[0] + tr.dir0[1] * d[1] + tr.dir0[2] * d[2];
        if (c < Math.cos((2 * Math.PI) / 180)) tr.moved = true;
      } else if (ev.ray) tr.dir0 = ev.ray.dir.slice();
      // Ray mode: a trigger held still on the glass for holdMs grabs the sphere by the ray, as before the turn existed
      if (ctx && ctx.holdDrag && !tr.moved && !drag && now - tr.t >= D.holdMs) {
        fx.push({ fx: 'spin-end', hand, gid: tr.spin });
        tr.spin = null;
        // from what was under the trigger at the press, never the hover now (an agent by then)
        if (startDrag(s, hand, ctx, fx, tr.hit0, 'trigger', tr.ray0, ev.pose || tr.pose0))
          tr.drag = true;
        return { st: s, fx };
      }
      fx.push({ fx: 'spin', hand, gid: tr.spin });
      return { st: s, fx };
    }
    if (tr && tr.scroll) return { st: s, fx };
    if (tr && tr.grab && !tr.drag && !drag) {
      if (ev.ray && tr.dir0) {
        const d = ev.ray.dir,
          c = tr.dir0[0] * d[0] + tr.dir0[1] * d[1] + tr.dir0[2] * d[2];
        if (c < Math.cos((2 * Math.PI) / 180)) tr.moved = true;
      } else if (ev.ray) tr.dir0 = ev.ray.dir.slice();
      // the drag starts from the spot the grab began on (the hover may already have followed the ray elsewhere)
      if (
        (tr.moved || now - tr.t >= D.holdMs) &&
        startDrag(s, hand, ctx, fx, tr.hit0, 'trigger', tr.ray0, ev.pose || tr.pose0)
      ) {
        // the carry is taken at the pose NOW: the sphere has not moved since the press
        tr.drag = true;
        // the grab keeps the spot of the trigger-down, rigidly on the ray since then: no jump relative to the controller
        const dg = s.drag[hand];
        if (dg.grab) {
          // a rigid carry: the first position is the sphere's own (the hover's pose may already have moved on)
          const r = ev.pose ? xrgrab.grabFollow(dg.grab, ev.pose) : null;
          if (r && r.pos.every(Number.isFinite)) {
            dg.grab = r.st;
            dg.to = r.pos.slice();
            fx.push({ fx: 'ghost', hand, pos: r.pos.slice(), pose: poseOf(ev.pose) });
          }
          if (ev.ray) dg.ray = { origin: ev.ray.origin.slice(), dir: ev.ray.dir.slice() };
        } else if (ev.ray) {
          dg.ray = { origin: ev.ray.origin.slice(), dir: ev.ray.dir.slice() };
          const pos = ghostPos(ev.ray, dg.dist, dg.off, dg.dir0);
          if (pos) {
            dg.to = pos;
            fx.push({ fx: 'ghost', hand, pos: pos.slice() });
          }
        }
      }
      return { st: s, fx };
    }
    // everything is decided from what was under the trigger when it went DOWN (hit0), never from the hover now
    // (a trigger pull jerks the controller: the ray slips off a 5 cm orb onto its sphere). The trigger NEVER moves an agent:
    // a press on an agent is its click, however long it is held. Held past holdMs on a panel's header (or a grabbable panel): the
    // panel drag. A crystal is always a click.
    const k0 = tr && tr.hit0 && tr.hit0.kind;
    if (
      tr &&
      !tr.drag &&
      !drag &&
      k0 &&
      k0 !== 'project' &&
      k0 !== 'group' &&
      k0 !== 'agent' &&
      now - tr.t >= D.holdMs &&
      startDrag(s, hand, ctx, fx, tr.hit0, 'trigger', tr.ray0, tr.pose0)
    ) {
      tr.drag = true;
      const dg = s.drag[hand];
      if (ev.ray) {
        dg.ray = { origin: ev.ray.origin.slice(), dir: ev.ray.dir.slice() };
        const pos = ghostPos(ev.ray, dg.dist, dg.off, dg.dir0);
        if (pos) {
          dg.to = pos;
          fx.push({ fx: 'ghost', hand, pos: pos.slice() });
        }
      }
    }
    return { st: s, fx };
  }

  if (ev.t === 'select') {
    doSelect(s, hand, fx);
    return { st: s, fx };
  }

  if (ev.t === 'squeezestart') {
    startDrag(s, hand, ctx, fx, null, 'grip');
    return { st: s, fx };
  }

  // Trigger: a short press is a select (on release); held 350 ms on something grabbable it becomes the same remote grab as the grip.
  if (ev.t === 'tdown') {
    // the trigger pressed while the grip holds a panel: the stick scales it instead of moving it
    if (s.drag[hand]) {
      s.drag[hand].trig = true;
      return { st: s, fx };
    }
    if (!s.trig) s.trig = {};
    let hit = s.hover[hand];
    // the ray on an agent outside the hand's grab padding is its sphere for the grip, but the trigger's press on it is
    // still that agent's click (it never moves an agent)
    if (hit && hit.agent && (hit.kind === 'group' || hit.kind === 'none'))
      hit = { kind: 'agent', id: hit.agent, point: hit.point, dist: hit.dist };
    // the same for a project head the ray is on outside the hand's padding: the trigger folds it / drags it by the ray
    else if (hit && hit.project && (hit.kind === 'group' || hit.kind === 'none'))
      hit = {
        kind: 'project',
        id: hit.project,
        point: hit.point,
        dist: hit.dist,
        ...(Array.isArray(hit.pcenter) ? { center: hit.pcenter } : {}),
      };
    const tr = {
      t: now,
      drag: false,
      hit0: cloneHit(hit) || { kind: 'none' },
      ray0: rayOf(s.ray && s.ray[hand]),
      pose0: (s.pose && s.pose[hand]) || null,
    };
    // ONE rule table (input/rules.js triggerRule) says what the press does; an agent has no hold at all
    const aim =
      ctx && ctx.aim
        ? ctx.aim
        : ctx && ctx.holdDrag
          ? 'ray'
          : ctx && ctx.triggerDrag
            ? 'gravity'
            : 'ray';
    const rule = triggerRule({ aim, kind: hit ? hit.kind : 'none', near: !!(hit && hit.near) });
    // Gravity / Alyx, and a sphere in the user space in every mode (hit.near): the trigger on a sphere is the
    // PRECISE ray drag: it grabs by the ray as soon as the ray turns 2 degrees or the trigger is held holdMs; a click without moving
    // still selects the group
    if (
      hit &&
      (hit.kind === 'group' || hit.kind === 'project') &&
      !s.ro &&
      (rule.hold === 'carry' || rule.hold === 'ray-drag' || rule.hold === 'project-drag')
    ) {
      tr.grab = hit.id;
      tr.hit0 = cloneHit(hit);
      tr.dir0 = null;
    } else if (hit && hit.kind === 'group' && !s.ro && rule.hold === 'spin') {
      tr.spin = hit.id;
      fx.push({ fx: 'spin-start', hand, gid: hit.id });
    } else if (hit && hit.kind === 'panel' && hit.area === 'body') {
      tr.scroll = hit.panel != null ? hit.panel : hit.id;
      fx.push({ fx: 'scroll-grab', hand, panel: tr.scroll });
    }
    s.trig[hand] = tr;
    return { st: s, fx };
  }
  if (ev.t === 'tup') {
    const tr = s.trig && s.trig[hand];
    if (!tr) {
      if (s.drag[hand]) s.drag[hand].trig = false;
      return { st: s, fx };
    }
    delete s.trig[hand];
    if (tr.spin) {
      fx.push({ fx: 'spin-end', hand, gid: tr.spin });
      if (!tr.moved) doSelect(s, hand, fx, tr.hit0);
      return { st: s, fx };
    }
    if (tr.scroll != null) {
      fx.push({ fx: 'scroll-release', hand, panel: tr.scroll });
      return { st: s, fx };
    }
    if (!tr.drag && tr.hit0 && tr.hit0.kind === 'agent') {
      // a quick press is the click; after a long hold, the click only if the ray is still on that agent (else quietly nothing)
      const h = s.hover[hand];
      if (now - tr.t < D.holdMs || (h && (h.kind === 'agent' ? h.id : h.agent) === tr.hit0.id))
        doSelect(s, hand, fx, tr.hit0);
      return { st: s, fx };
    }
    if (tr.drag) endDrag(s, hand, fx);
    else doSelect(s, hand, fx, tr.hit0);
    return { st: s, fx };
  }

  if (ev.t === 'stick') {
    const y = Number(ev.y) || 0;
    const dt = Number.isFinite(Number(ev.dt)) ? Number(ev.dt) : 0;
    const drag = s.drag[hand];
    if (drag) {
      if (drag.kind === 'panel') {
        // grip only = nearer / farther along the ray, no scaling; grip + trigger = scale about the grab point, the
        // distance stays (the centre's offset from the grab point scales with it, so the grabbed spot stays under the ray)
        const s0 = Number.isFinite(drag.scale) ? drag.scale : 1;
        const r = stickPanel({ dist: drag.dist, scale: s0 }, { y, dt, trig: !!drag.trig });
        drag.dist = r.dist;
        if (r.scale !== s0) {
          drag.scale = r.scale;
          if (Array.isArray(drag.off)) drag.off = scaleAbout(drag.off, r.scale / s0);
          fx.push({ fx: 'panel-scale', hand, id: drag.id, scale: drag.scale });
        }
      } else if (drag.grab) {
        // the stick on a rigid carry moves the object along the controller's forward axis (forward = farther)
        drag.grab = xrgrab.grabPush(drag.grab, -y * D.stickSpeed * dt);
        const cur = s.pose && s.pose[hand];
        const r = cur ? xrgrab.grabFollow(drag.grab, cur) : null;
        if (r && r.pos.every(Number.isFinite)) {
          drag.grab = r.st;
          drag.to = r.pos.slice();
          fx.push({ fx: 'ghost', hand, pos: r.pos.slice(), pose: poseOf(cur) });
        }
        return { st: s, fx };
      } else drag.dist = pushPull(drag.dist, y, dt);
      if (drag.ray) {
        const pos = ghostPos(drag.ray, drag.dist, drag.off, drag.dir0);
        if (pos) {
          drag.to = pos;
          if (drag.kind === 'panel') fx.push({ fx: 'ghost', hand, pos: pos.slice() });
        }
      }
      return { st: s, fx };
    }
    // the stick on a chat drives its kinetic scroll (input/scroll.js): every event carries the deflection, the panel eases toward it
    const hit = s.hover[hand];
    if (hit && (hit.kind === 'panel' || hit.kind === 'button') && y !== 0) {
      const panel = hit.panel != null ? hit.panel : hit.id;
      fx.push({ fx: 'scroll-stick', hand, panel, y });
    }
    return { st: s, fx };
  }

  if (ev.t === 'squeezeend') {
    endDrag(s, hand, fx);
    return { st: s, fx };
  }

  if (ev.t === 'cancel') {
    const tr = s.trig && s.trig[hand];
    if (tr && tr.spin) fx.push({ fx: 'spin-end', hand, gid: tr.spin });
    if (tr && tr.scroll != null) fx.push({ fx: 'scroll-release', hand, panel: tr.scroll });
    if (s.trig) delete s.trig[hand];
    if (s.drag[hand]) {
      delete s.drag[hand];
      fx.push({ fx: 'drag-cancel', hand });
    }
    if (s.ptt && s.ptt.hand === hand) {
      s.ptt = null;
      fx.push({ fx: 'ptt-cancel' });
    }
    return { st: s, fx };
  }

  if (ev.t === 'ptt') {
    if (ev.down) {
      if (s.ptt) return { st: s, fx };
      const hit = s.hover[hand];
      let target = null;
      const ag =
        hit && (hit.kind === 'agent' ? hit.id : (hit.kind === 'group' && hit.agent) || null); // the ray's agent
      if (ag) {
        target = ag;
        s.focusChat = target;
        fx.push({ fx: 'open-chat', ref: target });
      } else if (s.focusChat) {
        target = s.focusChat;
      }
      if (!target)
        return { st: s, fx: [...fx, { fx: 'toast', text: 'Point at an agent to talk' }] };
      s.ptt = { hand, target };
      fx.push({ fx: 'ptt-start', target });
      return { st: s, fx };
    }
    if (s.ptt && s.ptt.hand === hand) {
      const target = s.ptt.target;
      s.ptt = null;
      fx.push({ fx: 'ptt-stop', target });
    }
    return { st: s, fx };
  }

  if (ev.t === 'recenter') {
    fx.push({ fx: 'recenter' });
    return { st: s, fx };
  }

  return { st: s, fx };
}

// the chat's record button is push to talk ON the button: it records only while the trigger that went down on it is
// held. A small explicit state machine (pure; tests/js/input.test.mjs) replaces the toggle that every press AND every release
// called: a lost edge (a failed or prompted start, the 120 s cap, a selectend that never came) inverted its phase, so a press stopped
// and a release started. idle -> recording on 'down' over the button; recording -> stopping on 'up' (wherever the beam is), on 'lost'
// (the controller or hand is gone) or 'end' (the session ends); stopping -> idle on 'done' (the draft insert or nothing heard);
// 'error' (a failed start) -> idle. Everything else (repaints, hover changes, extra selects, a second hand) changes nothing.
export function micCreate() {
  return { state: 'idle', hand: null, ref: null };
}

export function micStep(st, ev) {
  const s = st && st.state ? { ...st } : micCreate();
  const fx = [];
  const e = ev || {};
  if (e.t === 'down') {
    if (s.state === 'idle' && e.ref) {
      s.state = 'recording';
      s.hand = e.hand || null;
      s.ref = e.ref;
      fx.push({ fx: 'start', ref: e.ref });
    }
  } else if (e.t === 'up' || e.t === 'lost') {
    if (s.state === 'recording' && (e.hand == null || e.hand === s.hand)) {
      s.state = 'stopping';
      fx.push({ fx: 'stop', ref: s.ref });
    }
  } else if (e.t === 'end') {
    if (s.state === 'recording') {
      s.state = 'stopping';
      fx.push({ fx: 'stop', ref: s.ref });
    }
  } else if (e.t === 'done') {
    if (s.state === 'stopping') {
      s.state = 'idle';
      s.hand = null;
      s.ref = null;
    }
  } else if (e.t === 'error') {
    if (s.state !== 'idle') {
      s.state = 'idle';
      s.hand = null;
      s.ref = null;
    }
  }
  return { st: s, fx };
}

// for the tests: the click / hold boundary now (tunable, )
export const D_HOLD = () => D.holdMs;
