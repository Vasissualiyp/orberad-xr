import * as imm from '../grab/immerse.js';
import { D } from '../kernel/dims.js';
import * as pose from '../math/pose.js';
import { bodyLocal, totalDisp } from './pick.js';
import { hexRgb } from './scene.js';
import * as THREE from '../vendor/three.module.min.js';

function ctrlHand(scn, i) {
  if (!scn.xr) return 'mouse';
  return scn.rayHands[i] || (i === 0 ? 'left' : 'right');
}

export function setRayHand(scn, i, hand) {
  if (i === 0 || i === 1) scn.rayHands[i] = hand || null;
}

export function controllers(scn) {
  if (!scn.xr) return [{ hand: 'mouse', object3d: scn.camera, inputSource: null }];
  return [0, 1].map((i) => {
    const object3d = scn.renderer.xr.getController(i);
    return {
      hand: ctrlHand(scn, i),
      object3d,
      inputSource: (object3d.userData && object3d.userData.inputSource) || null,
    };
  });
}

export const onConnected = (scn, i) => (ev) => {
  const c = scn.renderer.xr.getController(i);
  c.userData = c.userData || {};
  c.userData.inputSource = ev.data || null;
  if (ev.data && (ev.data.handedness === 'left' || ev.data.handedness === 'right'))
    c.userData.hand = ev.data.handedness;
};

function slotLive(scn, i) {
  const c = scn.renderer.xr.getController(i);
  c.updateMatrixWorld(true);
  if (c.visible) {
    const e = c.matrixWorld.elements;
    if (Math.abs(e[12]) + Math.abs(e[13]) + Math.abs(e[14]) > 1e-6) return true;
  }
  return false;
}

export function slots(scn) {
  return scn.xr
    ? [0, 1].map((i) => ({
        i,
        hand: ctrlHand(scn, i),
        live: slotLive(scn, i),
        connected: !!(scn.renderer.xr.getController(i).userData || {}).inputSource,
      }))
    : [];
}

const srgb3 = (scn, h) => new THREE.Vector3(...hexRgb(h)); // shader colours are written as they are (sRGB values, no conversion)

const beamMat = (scn) =>
  new THREE.ShaderMaterial({
    vertexShader: scn.BEAM_VERT,
    fragmentShader: scn.BEAM_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uCol: { value: srgb3(scn, scn.RAY_COL.idle) }, uA: { value: 1.0 } },
  });

const glowMat = (scn, col) =>
  new THREE.ShaderMaterial({
    vertexShader: scn.GLOW_VERT,
    fragmentShader: scn.GLOW_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uCol: { value: srgb3(scn, col) }, uA: { value: 1.0 } },
  });

export function addRays(scn) {
  if (scn.raysList.length) return;
  const n = scn.xr ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const dot = new THREE.Group();
    const dotRing = new THREE.Mesh(
      new THREE.RingGeometry(0.009, 0.0135, 32),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
      }),
    );
    const dotCore = new THREE.Mesh(
      new THREE.CircleGeometry(0.0045, 20),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        depthTest: false,
        side: THREE.DoubleSide,
      }),
    );
    dotRing.renderOrder = 1000;
    dotCore.renderOrder = 1000;
    dot.add(dotRing);
    dot.add(dotCore);
    dot.visible = false;
    scn.rayGroup.add(dot);
    if (scn.xr) {
      const ctrl = scn.renderer.xr.getController(i);
      if (!ctrl.parent) scn.scene.add(ctrl); // children of a target-ray space only draw when it is in the scene
      const beam = new THREE.Mesh(scn.beamGeo, beamMat(scn));
      beam.frustumCulled = false;
      beam.renderOrder = 999;
      beam.raycast = () => {};
      const marker = new THREE.Mesh(
        new THREE.SphereGeometry(0.011, 16, 12),
        glowMat(scn, i === 0 ? '#5ad1ff' : '#ffa45a'),
      );
      marker.frustumCulled = false;
      marker.renderOrder = 999;
      marker.raycast = () => {};
      ctrl.add(beam);
      ctrl.add(marker);
      scn.raysList.push({ hand: ctrlHand(scn, i), index: i, beam, marker, dot, ctrl, live: false });
    } else {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const line = new THREE.Line(
        g,
        new THREE.LineBasicMaterial({ color: '#9ecbff', transparent: true, opacity: 0.7 }),
      );
      line.frustumCulled = false;
      line.visible = false; // the desktop preview's ray starts at the eye: the mouse cursor is its picture
      scn.rayGroup.add(line);
      scn.raysList.push({ hand: 'mouse', index: i, line, dot });
    }
  }
}

export function rays(scn) {
  return scn.raysList;
}

export function setBeamHidden(scn, i, v) {
  if (i === 0 || i === 1) scn.beamHidden[i] = !!v;
}

export function setRayStop(scn, hand, p) {
  if (Array.isArray(p) && p.length >= 3 && p.every(Number.isFinite))
    scn.rayStops.set(hand, p.slice(0, 3));
  else scn.rayStops.delete(hand);
}

const gpPose = (scn, src) => ({
  pos: [scn.gpTmp.x, scn.gpTmp.y, scn.gpTmp.z],
  rot: [scn.gqTmp.x, scn.gqTmp.y, scn.gqTmp.z, scn.gqTmp.w],
  src,
});

export function gripPoses(scn, i, src = null) {
  const out = { grip: null, hand: null, ray: null };
  if (!scn.xr) return out;
  let hs = src;
  try {
    hs = src || (scn.renderer.xr.getController(i).userData || {}).inputSource || null;
  } catch {
    /* no controller */
  }
  try {
    const g = scn.renderer.xr.getControllerGrip(i);
    const frame =
      typeof scn.renderer.xr.getFrame === 'function' ? scn.renderer.xr.getFrame() : null;
    const ref =
      typeof scn.renderer.xr.getReferenceSpace === 'function'
        ? scn.renderer.xr.getReferenceSpace()
        : null;
    if (hs && hs.gripSpace && frame && ref) {
      const p = pose.framePose(
        frame,
        hs.gripSpace,
        ref,
        g.parent ? g.parent.matrixWorld.elements : null,
      );
      if (p) out.grip = { pos: p.pos, rot: p.rot, src: 'grip' };
    } else {
      g.updateMatrixWorld(true);
      const e = g.matrixWorld.elements;
      if (g.visible && Math.abs(e[12]) + Math.abs(e[13]) + Math.abs(e[14]) > 1e-6) {
        g.matrixWorld.decompose(scn.gpTmp, scn.gqTmp, scn.tmpV3);
        out.grip = gpPose(scn, 'grip');
      }
    }
  } catch {
    /* no grip space */
  }
  // never ask three for the hand of a source that has a grip space (a controller that also reports fingers, the headset's):
  // getHand creates three's hand object, and from then on three updates that source as a hand only and never its grip pose again.
  // With an input source, only a pure hand source (no gamepad) is asked.
  if (hs ? pose.pureHand(hs) : !out.grip)
    try {
      const h = scn.renderer.xr.getHand(i);
      const tip = h && h.joints && h.joints['index-finger-tip'];
      if (tip && tip.visible) {
        tip.updateMatrixWorld(true);
        tip.matrixWorld.decompose(scn.gpTmp, scn.gqTmp, scn.tmpV3);
        out.hand = gpPose(scn, 'hand');
      }
    } catch {
      /* no hand tracking */
    }
  if (slotLive(scn, i)) {
    const c = scn.renderer.xr.getController(i);
    c.matrixWorld.decompose(scn.gpTmp, scn.gqTmp, scn.tmpV3);
    out.ray = gpPose(scn, 'ray');
  }
  return out;
}

// target-ray pose; {pos, rot, from}.
export function gripPose(scn, i, src = null) {
  const ps = gripPoses(scn, i, src);
  const p = ps.grip || ps.hand || ps.ray;
  return p ? { pos: p.pos, rot: p.rot, from: p.src } : null;
}

// The legacy grab pose, kept verbatim.
export function gripPoseLegacy(scn, i) {
  if (!scn.xr) return null;
  try {
    const g = scn.renderer.xr.getControllerGrip(i);
    g.updateMatrixWorld(true);
    const e = g.matrixWorld.elements;
    if (g.visible && Math.abs(e[12]) + Math.abs(e[13]) + Math.abs(e[14]) > 1e-6) {
      g.matrixWorld.decompose(scn.gpTmp, scn.gqTmp, scn.tmpV3);
      return {
        pos: [scn.gpTmp.x, scn.gpTmp.y, scn.gpTmp.z],
        rot: [scn.gqTmp.x, scn.gqTmp.y, scn.gqTmp.z, scn.gqTmp.w],
        from: 'grip',
      };
    }
  } catch {
    /* no grip space */
  }
  try {
    const h = scn.renderer.xr.getHand(i);
    const tip = h && h.joints && h.joints['index-finger-tip'];
    if (tip && tip.visible) {
      tip.updateMatrixWorld(true);
      tip.matrixWorld.decompose(scn.gpTmp, scn.gqTmp, scn.tmpV3);
      return {
        pos: [scn.gpTmp.x, scn.gpTmp.y, scn.gpTmp.z],
        rot: [scn.gqTmp.x, scn.gqTmp.y, scn.gqTmp.z, scn.gqTmp.w],
        from: 'hand',
      };
    }
  } catch {
    /* no hand tracking */
  }
  if (!slotLive(scn, i)) return null;
  const c = scn.renderer.xr.getController(i);
  c.matrixWorld.decompose(scn.gpTmp, scn.gqTmp, scn.tmpV3);
  return {
    pos: [scn.gpTmp.x, scn.gpTmp.y, scn.gpTmp.z],
    rot: [scn.gqTmp.x, scn.gqTmp.y, scn.gqTmp.z, scn.gqTmp.w],
    from: 'ray',
  };
}

// What a hand can touch (local space, as drawn: bodies applied, ambient drift ignored): agents, crystals, sphere glass.
export function nearCandidates(scn) {
  const out = [],
    o = [0, 0, 0];
  if (scn.iso && scn.iso.fleet) return out; // a room mode hides the whole fleet: nothing to touch
  for (const it of scn.fleetItems.agents) {
    const B = scn.bodyOf[it.b];
    if (B && B.fade) continue;
    const sc = bodyLocal(scn, it.b, it.layer || 0, it.local, o, it.key || null);
    const a = scn.agentMap.get(it.id);
    const sh = it.key ? totalDisp(scn, it.key, scn.wDisp)[3] : 0;
    out.push({
      kind: 'agent',
      id: it.id,
      pos: o.slice(),
      r: (a ? a.r : D.orbR) * imm.capScale(sc) * (1 - sh),
    });
  }
  for (const it of scn.fleetItems.projects) {
    if (it.fold) continue;
    const B = scn.bodyOf[it.b];
    if (B && B.fade) continue;
    const sc = bodyLocal(scn, it.b, it.layer || 0, it.local, o, it.key || null);
    const sh = it.key ? totalDisp(scn, it.key, scn.wDisp)[3] : 0;
    out.push({
      kind: 'project',
      id: it.id,
      pos: o.slice(),
      r: D.crystalR * 1.4 * imm.capScale(sc) * (1 - sh),
    });
  }
  for (const it of scn.fleetItems.groups) {
    const B = scn.bodyOf[it.b];
    if (!B || B.fade) continue;
    out.push({ kind: 'group', id: it.id, pos: B.b.p.slice(), r: it.r0 * B.s });
  }
  return out;
}

// The pick ray of slot i, in scene space: origin and -Z of the target-ray space (the beam's own axis, so the two always agree).
export function rayOf(scn, i) {
  const c = scn.renderer.xr.getController(i);
  c.updateMatrixWorld(true);
  const o = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld);
  const d = new THREE.Vector3(0, 0, -1).transformDirection(c.matrixWorld);
  return { origin: [o.x, o.y, o.z], dir: [d.x, d.y, d.z] };
}

function placeDot(scn, ray, hp, dist) {
  ray.dot.position.set(hp[0], hp[1], hp[2]);
  ray.dot.lookAt(scn.camPos);
  ray.dot.scale.setScalar(Math.max(0.6, dist * 0.55));
  ray.dot.visible = true;
}

export function updateRays(scn) {
  if (!scn.raysList.length) return;
  scn.camera.getWorldPosition(scn.camPos);
  for (const ray of scn.raysList) {
    const hit = scn.hovered.get(ray.hand);
    const gh = scn.ghosts.get(ray.hand);
    if (scn.xr) {
      ray.hand = ctrlHand(scn, ray.index);
      ray.live = slotLive(scn, ray.index);
      ray.beam.visible = ray.live && !scn.beamHidden[ray.index];
      ray.marker.visible = ray.live;
      if (!ray.live) {
        ray.dot.visible = false;
        continue;
      }
      scn.tmpVec.setFromMatrixPosition(ray.ctrl.matrixWorld);
      let hp = gh
        ? [gh.group.position.x, gh.group.position.y, gh.group.position.z]
        : hit && hit.kind !== 'none' && hit.point && Number.isFinite(hit.dist)
          ? hit.point
          : null;
      const rs = gh ? null : scn.rayStops.get(ray.hand);
      if (
        rs &&
        (!hp ||
          scn.tmpV3.set(rs[0], rs[1], rs[2]).distanceTo(scn.tmpVec) <
            scn.tmpV3.set(hp[0], hp[1], hp[2]).distanceTo(scn.tmpVec))
      )
        hp = rs;
      const len = hp
        ? Math.max(0.05, scn.tmpV3.set(hp[0], hp[1], hp[2]).distanceTo(scn.tmpVec))
        : 3.0;
      const th = 1 + len * 0.35; // a little thicker with distance: the far end stays visible
      ray.beam.scale.set(th, th, len);
      ray.beam.material.uniforms.uCol.value.set(
        ...hexRgb(gh ? scn.RAY_COL.drag : hp ? scn.RAY_COL.over : scn.RAY_COL.idle),
      );
      if (hp) placeDot(scn, ray, hp, len);
      else ray.dot.visible = false;
      continue;
    }
    const hp = gh
      ? [gh.group.position.x, gh.group.position.y, gh.group.position.z]
      : hit && hit.kind !== 'none' && hit.point && Number.isFinite(hit.dist)
        ? hit.point
        : null;
    if (hp) placeDot(scn, ray, hp, scn.tmpV3.set(hp[0], hp[1], hp[2]).distanceTo(scn.camPos));
    else ray.dot.visible = false;
  }
}

export function beamInfo(scn, i) {
  const ray = scn.raysList.find((r) => r.index === i);
  if (!ray || !ray.beam) return null;
  ray.beam.updateMatrixWorld(true);
  const d = new THREE.Vector3(0, 0, -1).transformDirection(ray.beam.matrixWorld);
  const o = new THREE.Vector3().setFromMatrixPosition(ray.beam.matrixWorld);
  return {
    visible: !!(ray.beam.visible && ray.ctrl.visible && ray.ctrl.parent),
    len: ray.beam.scale.z,
    width: 2 * 0.0025 * ray.beam.scale.x,
    parentIsTargetRay: ray.beam.parent === scn.renderer.xr.getController(i),
    depthTest: ray.beam.material.depthTest,
    additive: ray.beam.material.blending === THREE.AdditiveBlending,
    origin: [o.x, o.y, o.z],
    dir: [d.x, d.y, d.z],
    marker: ray.marker.visible,
  };
}

export const onPointerMove = (scn, ev) => {
  const r = scn.canvas.getBoundingClientRect();
  scn.mouse.x = ((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
  scn.mouse.y = -((ev.clientY - r.top) / Math.max(1, r.height)) * 2 + 1;
};
