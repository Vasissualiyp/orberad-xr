import { LABEL } from '../fleet/labels.js';
import * as imm from '../grab/immerse.js';
import { bound } from '../kernel/bound.js';
import { NEAR_M } from '../math/bill.js';
import * as xrcont from '../math/cont.js';
import { bodyRow, buildGlyphAtlas, quad, setBackground } from './backdrop.js';
import { HL } from './hl.js';
import { onConnected, onPointerMove } from './rays.js';
import { AMB, BW, DISPN, MAX, MAXB, MAXG, MAXL, MAXP, MOTES } from './scene.js';
import {
  AURA_FRAG,
  CRYSTAL_FRAG,
  CRYSTAL_VERT,
  FLOOR_FRAG,
  FOOT_FRAG,
  GLYPH_FRAG,
  LABEL_FRAG,
  LABEL_VERT,
  LINE_FRAG,
  LINE_VERT,
  MOTE_FRAG,
  MOTE_VERT,
  ORB_FRAG,
  ORB_VERT,
  QUAD_VERT,
  SHELL_FRAG,
  SHELL_VERT,
  SKY_FRAG,
  SKY_VERT,
  instAttr,
} from './shaders.js';
import * as zo from './zorder.js';
import { createLabelAtlas } from '../ui/atlas.js';
import * as THREE from '../vendor/three.module.min.js';

export function buildScene(scn) {
  scn.renderer = new THREE.WebGLRenderer({ canvas: scn.canvas, antialias: true, alpha: true });
  scn.renderer.xr.enabled = !!scn.xr;
  scn.maxAniso = Math.max(
    1,
    (scn.renderer.capabilities &&
      scn.renderer.capabilities.getMaxAnisotropy &&
      scn.renderer.capabilities.getMaxAnisotropy()) ||
      1,
  );
  if (!scn.xr) scn.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
  scn.cw = scn.canvas.clientWidth || globalThis.innerWidth || 800;
  scn.ch = scn.canvas.clientHeight || globalThis.innerHeight || 600;
  scn.renderer.setSize(scn.cw, scn.ch, false);
  scn.scene = new THREE.Scene();
  scn.camera = new THREE.PerspectiveCamera(70, scn.cw / Math.max(1, scn.ch), NEAR_M, 100); // three passes near to the session (depthNear)
  scn.camera.position.set(0, 1.6, 0);
  scn.camera.rotation.order = 'YXZ';
  scn.world = new THREE.Group();
  scn.scene.add(scn.world);
  scn.dyn = new THREE.Group();
  scn.world.add(scn.dyn);
  scn.floorOffset = 0;
  scn.homeYaw = 0;
  scn.reducedMotion = false;
  scn.lite = false;
  scn.bgMode = 'void';
  scn.U = { uTime: { value: 0 } }; // one time for every fleet shader (frozen with reduced motion)
  scn.AURA_U = { uAuraT: { value: 0 }, uStill: { value: 0 } };
  scn.HAZE_U = { uHaze: { value: 1 } };
  scn.GLASS_U = { uGlass: { value: 0 } }; // 0 in VR, the glass strength over passthrough
  scn.BOB_U = { uBobK: { value: AMB.on ? AMB.bobK : 0 } };
  scn.HL_U = {
    uHl: { value: new THREE.Vector3(HL.bright, HL.inner, HL.innerTint) },
    uHlOn: { value: HL.on ? 1 : 0 },
  };
  // comfort vignette (camera-attached ring, hidden by default)
  scn.vignetteMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
  });
  scn.vignette = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.6, 48), scn.vignetteMat);
  scn.vignette.position.z = -0.2;
  scn.vignette.renderOrder = 999;
  scn.vignette.visible = false;
  scn.vignette.frustumCulled = false;
  scn.vignette.raycast = () => {};
  scn.camera.add(scn.vignette);
  scn.scene.add(scn.camera);
  // -- background (VR void: sky dome, floor rings, dust motes; AR passthrough: nothing opaque) --------------------------------
  scn.bark = new THREE.Group();
  scn.world.add(scn.bark);
  scn.sky = new THREE.Mesh(
    new THREE.SphereGeometry(30, 32, 16),
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  scn.sky.renderOrder = -100;
  scn.sky.frustumCulled = false;
  scn.sky.raycast = () => {};
  scn.bark.add(scn.sky);
  scn.floorGeo = new THREE.CircleGeometry(7, 96);
  scn.floorGeo.rotateX(-Math.PI / 2);
  scn.floor = new THREE.Mesh(
    scn.floorGeo,
    new THREE.ShaderMaterial({
      vertexShader:
        'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: FLOOR_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  scn.floor.renderOrder = -50;
  scn.floor.raycast = () => {};
  scn.bark.add(scn.floor);
  scn.moteGeo = new THREE.BufferGeometry();
  {
    let seed = 1234567;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const pos = new Float32Array(MOTES * 3),
      ph = new Float32Array(MOTES);
    for (let i = 0; i < MOTES; i++) {
      const a = rnd() * Math.PI * 2,
        r = 0.6 + Math.sqrt(rnd()) * 3.6;
      pos[i * 3] = Math.sin(a) * r;
      pos[i * 3 + 1] = 0.15 + rnd() * 3.1;
      pos[i * 3 + 2] = -Math.cos(a) * r;
      ph[i] = rnd();
    }
    scn.moteGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scn.moteGeo.setAttribute('aPh', new THREE.BufferAttribute(ph, 1));
  }
  scn.MOTE_U = { uPx: { value: 9 } };
  scn.motes = new THREE.Points(
    scn.moteGeo,
    new THREE.ShaderMaterial({
      vertexShader: MOTE_VERT,
      fragmentShader: MOTE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { ...scn.U, ...scn.MOTE_U },
    }),
  );
  scn.motes.frustumCulled = false;
  scn.motes.renderOrder = 5;
  scn.motes.raycast = () => {};
  scn.bark.add(scn.motes);
  scn.glassStrength = 0.7;
  // a soft glowing ring on the floor under the user (void mode only) so the standing spot reads in the empty room
  scn.footGeo = new THREE.CircleGeometry(0.6, 48);
  scn.footGeo.rotateX(-Math.PI / 2);
  scn.footRing = new THREE.Mesh(
    scn.footGeo,
    new THREE.ShaderMaterial({
      vertexShader:
        'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: FOOT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  scn.footRing.visible = false;
  scn.footRing.raycast = () => {};
  scn.scene.add(scn.footRing);
  setBackground(scn, 'void');
  // -- bodies: the body texture every fleet shader reads
  scn.QI = [0, 0, 0, 1];
  scn.Z3 = [0, 0, 0];
  scn.bodyData = new Float32Array(BW * MAXB * 4);
  scn.bodyTex = new THREE.DataTexture(scn.bodyData, BW, MAXB, THREE.RGBAFormat, THREE.FloatType);
  scn.bodyTex.minFilter = THREE.NearestFilter;
  scn.bodyTex.magFilter = THREE.NearestFilter;
  scn.bodyTex.generateMipmaps = false;
  scn.dispData = new Float32Array(DISPN * 4);
  scn.dispTex = new THREE.DataTexture(scn.dispData, 1, DISPN, THREE.RGBAFormat, THREE.FloatType);
  scn.dispTex.minFilter = THREE.NearestFilter;
  scn.dispTex.magFilter = THREE.NearestFilter;
  scn.dispTex.generateMipmaps = false;
  scn.dispTex.needsUpdate = true;
  for (let i = 0; i < MAXB; i++)
    bodyRow(scn, i, scn.Z3, 1, scn.Z3, 0, scn.QI, scn.QI, scn.QI, null, null);
  scn.bodyTex.needsUpdate = true;
  scn.BU = {
    uBodies: { value: scn.bodyTex },
    uCapK: { value: imm.capK() },
    uDisp: { value: scn.dispTex },
  };
  scn.LOD_U = { uLod: { value: 4.5 } };
  // premultiplied "over": out = src.rgb + dst * (1 - src.a), for colour and alpha alike (the compositor reads our alpha)
  scn.PM = {
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    premultipliedAlpha: true,
  };
  // -- fleet meshes -----------------------------------------------------------------------------------------------------------
  scn.orbGeo = new THREE.SphereGeometry(1, 24, 16);
  scn.orbA = {
    aColor: instAttr(scn.orbGeo, 'aColor', 3, MAX),
    aInfo: instAttr(scn.orbGeo, 'aInfo', 4, MAX),
    aBody: instAttr(scn.orbGeo, 'aBody', 2, MAX),
    aSlot: instAttr(scn.orbGeo, 'aSlot', 1, MAX),
  };
  scn.orbMat = new THREE.ShaderMaterial({
    vertexShader: ORB_VERT,
    fragmentShader: ORB_FRAG,
    transparent: true,
    uniforms: { ...scn.U, ...scn.BU, ...scn.GLASS_U, ...scn.BOB_U },
    ...scn.PM,
  });
  scn.orbs = new THREE.InstancedMesh(scn.orbGeo, scn.orbMat, MAX);
  // a project's master IS its crystal: the same orb shading on an octahedron, one instance per master
  scn.octaGeo = new THREE.OctahedronGeometry(1, 0);
  scn.octaGeo.scale(1, 1.3, 1);
  scn.octaA = {
    aColor: instAttr(scn.octaGeo, 'aColor', 3, MAXP),
    aInfo: instAttr(scn.octaGeo, 'aInfo', 4, MAXP),
    aBody: instAttr(scn.octaGeo, 'aBody', 2, MAXP),
    aSlot: instAttr(scn.octaGeo, 'aSlot', 1, MAXP),
  };
  scn.octas = new THREE.InstancedMesh(
    scn.octaGeo,
    new THREE.ShaderMaterial({
      vertexShader: ORB_VERT,
      fragmentShader: ORB_FRAG,
      transparent: true,
      uniforms: { ...scn.U, ...scn.BU, ...scn.GLASS_U, ...scn.BOB_U },
      ...scn.PM,
    }),
    MAXP,
  );
  scn.glyphGeo = quad(scn);
  scn.glyphA = {
    aInfo: instAttr(scn.glyphGeo, 'aInfo', 4, 2 * MAX),
    aOff: instAttr(scn.glyphGeo, 'aOff', 3, 2 * MAX),
    aSize: instAttr(scn.glyphGeo, 'aSize', 1, 2 * MAX),
    aExtra: instAttr(scn.glyphGeo, 'aExtra', 4, 2 * MAX),
    aTone: instAttr(scn.glyphGeo, 'aTone', 3, 2 * MAX),
    aBody: instAttr(scn.glyphGeo, 'aBody', 2, 2 * MAX),
    aSlot: instAttr(scn.glyphGeo, 'aSlot', 1, 2 * MAX),
  };
  scn.glyphTex = buildGlyphAtlas(scn);
  scn.glyphs = new THREE.InstancedMesh(
    scn.glyphGeo,
    new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: GLYPH_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        ...scn.U,
        ...scn.BU,
        ...scn.BOB_U,
        ...scn.LOD_U,
        uAtlas: { value: scn.glyphTex },
      },
      ...scn.PM,
    }),
    2 * MAX,
  );
  scn.auraGeo = quad(scn);
  scn.auraA = {
    aInfo: instAttr(scn.auraGeo, 'aInfo', 4, MAX),
    aOff: instAttr(scn.auraGeo, 'aOff', 3, MAX),
    aSize: instAttr(scn.auraGeo, 'aSize', 1, MAX),
    aExtra: instAttr(scn.auraGeo, 'aExtra', 4, MAX),
    aTone: instAttr(scn.auraGeo, 'aTone', 3, MAX),
    aBody: instAttr(scn.auraGeo, 'aBody', 2, MAX),
    aSlot: instAttr(scn.auraGeo, 'aSlot', 1, MAX),
  };
  scn.auras = new THREE.InstancedMesh(
    scn.auraGeo,
    new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: AURA_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: { ...scn.U, ...scn.AURA_U, ...scn.BU, ...scn.BOB_U, ...scn.GLASS_U, ...scn.LOD_U },
      ...scn.PM,
    }),
    MAX,
  );
  scn.shellGeo = new THREE.SphereGeometry(1, 32, 24);
  scn.shellA = {
    aColor: instAttr(scn.shellGeo, 'aColor', 3, MAXG),
    aMood: instAttr(scn.shellGeo, 'aMood', 4, MAXG),
    aPh: instAttr(scn.shellGeo, 'aPh', 1, MAXG),
    aBody: instAttr(scn.shellGeo, 'aBody', 2, MAXG),
  };
  scn.shells = new THREE.InstancedMesh(
    scn.shellGeo,
    new THREE.ShaderMaterial({
      vertexShader: SHELL_VERT,
      fragmentShader: SHELL_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { ...scn.U, ...scn.HAZE_U, ...scn.BU, ...scn.GLASS_U, ...scn.HL_U },
      ...scn.PM,
    }),
    MAXG,
  );
  scn.crystalGeo = new THREE.OctahedronGeometry(1, 0);
  {
    const n = scn.crystalGeo.attributes.position.count,
      b = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) b[i * 3 + (i % 3)] = 1;
    scn.crystalGeo.setAttribute('aBary', new THREE.BufferAttribute(b, 3));
  }
  scn.crystalA = {
    aColor: instAttr(scn.crystalGeo, 'aColor', 3, MAXP),
    aInfo: instAttr(scn.crystalGeo, 'aInfo', 4, MAXP),
    aBody: instAttr(scn.crystalGeo, 'aBody', 2, MAXP),
    aSlot: instAttr(scn.crystalGeo, 'aSlot', 1, MAXP),
  };
  scn.crystals = new THREE.InstancedMesh(
    scn.crystalGeo,
    new THREE.ShaderMaterial({
      vertexShader: CRYSTAL_VERT,
      fragmentShader: CRYSTAL_FRAG,
      transparent: true,
      side: THREE.DoubleSide,
      uniforms: { ...scn.U, ...scn.BU },
      ...scn.PM,
    }),
    MAXP,
  );
  scn.lineGeo = new THREE.BufferGeometry();
  scn.threads = new THREE.LineSegments(
    scn.lineGeo,
    new THREE.ShaderMaterial({
      vertexShader: LINE_VERT,
      fragmentShader: LINE_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: { ...scn.U, ...scn.BU, ...scn.GLASS_U },
      ...scn.PM,
    }),
  );
  scn.labelGeo = quad(scn);
  scn.labelA = {
    aInfo: instAttr(scn.labelGeo, 'aInfo', 4, MAXL),
    aOff: instAttr(scn.labelGeo, 'aOff', 3, MAXL),
    aExtra: instAttr(scn.labelGeo, 'aExtra', 4, MAXL),
    aBody: instAttr(scn.labelGeo, 'aBody', 2, MAXL),
    aSlot: instAttr(scn.labelGeo, 'aSlot', 1, MAXL),
  };
  scn.atlasSize = 2048;
  scn.atlas = createLabelAtlas({ THREE, size: scn.atlasSize });
  scn.atlas.texture.colorSpace = THREE.NoColorSpace; // sampled by a shader that writes display values as they are
  scn.atlas.setAniso(scn.maxAniso);
  scn.LBL_FAR = {
    value: new THREE.Vector4(LABEL.nearM, LABEL.farM, LABEL.farSize, LABEL.farAlpha),
  };
  scn.labels = new THREE.InstancedMesh(
    scn.labelGeo,
    new THREE.ShaderMaterial({
      vertexShader: LABEL_VERT,
      fragmentShader: LABEL_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        ...scn.U,
        ...scn.BU,
        uAtlas: { value: scn.atlas.texture },
        uSs: { value: 4 },
        uLblFar: scn.LBL_FAR,
      },
      ...scn.PM,
    }),
    MAXL,
  );
  // the hemisphere's boundary: a very faint great circle and floor line, so the user sees where windows may go
  scn.ringGeo = new THREE.BufferGeometry();
  scn.ringGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2 * 3 * 110), 3));
  scn.ringGeo.setDrawRange(0, 0);
  scn.boundary = new THREE.LineSegments(
    scn.ringGeo,
    new THREE.LineBasicMaterial({
      color: '#9bbcff',
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    }),
  );
  scn.boundary.frustumCulled = false;
  scn.boundary.raycast = () => {};
  scn.boundary.renderOrder = -10;
  scn.world.add(scn.boundary);
  scn.fleetMeshes = [
    scn.shells,
    scn.orbs,
    scn.octas,
    scn.crystals,
    scn.threads,
    scn.auras,
    scn.glyphs,
    scn.labels,
  ];
  scn.orbs.renderOrder = 1;
  scn.octas.renderOrder = 1;
  scn.crystals.renderOrder = 1;
  scn.shells.renderOrder = zo.FLEET.shell;
  scn.threads.renderOrder = zo.FLEET.thread;
  scn.auras.renderOrder = zo.FLEET.aura;
  scn.glyphs.renderOrder = zo.FLEET.glyph;
  scn.labels.renderOrder = zo.FLEET.label;
  for (const m of scn.fleetMeshes) {
    m.frustumCulled = false;
    m.raycast = () => {};
    if (m.isInstancedMesh) {
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    scn.dyn.add(m);
  }
  scn.dummy = new THREE.Object3D();
  // -- state ------------------------------------------------------------------------------------------------------
  scn.lastModel = null;
  scn.lastOpts = {};
  scn.groupMap = new Map();
  scn.projectMap = new Map();
  scn.agentMap = new Map();
  scn.panels = new Map();
  scn.hovered = new Map();
  scn.hoverKeys = new Map();
  scn.ghosts = new Map();
  scn.raysList = [];
  scn.rayGroup = new THREE.Group();
  scn.scene.add(scn.rayGroup);
  scn.mouse = new THREE.Vector2(0, 0);
  scn.loopCb = null;
  scn.frameTimes = [];
  scn.lastFrameT = 0;
  // -- controllers + rays ----------------------------------------------------------------------------------------
  // Slots 0/1 are three's controller objects (target-ray spaces: tracked-pointer controllers AND hands, pinch = select). Nothing waits
  // for a 'connected' event: a slot is drawn as soon as it has a pose (visible, or a non-identity matrix), whoever reported it.
  scn.rayHands = [null, null];
  scn.connHandlers = [];
  if (scn.xr) {
    for (let i = 0; i < 2; i++) {
      const c = scn.renderer.xr.getController(i);
      const fn = onConnected(scn, i);
      c.addEventListener('connected', fn);
      const dfn = () => {
        c.userData = c.userData || {};
        c.userData.inputSource = null;
      };
      c.addEventListener('disconnected', dfn);
      scn.connHandlers.push(() => {
        c.removeEventListener('connected', fn);
        c.removeEventListener('disconnected', dfn);
      });
    }
  }
  // The beam: a child of the controller's TARGET-RAY space (renderer.xr.getController(i); the grip space is a different
  // pose), pointing down its -Z, 5 mm wide at the hand, additive and drawn over everything (depthTest off) so nothing hides it, fading
  // toward its end; its length is the distance to the hit or 3 m. A glowing sphere marks the hand it comes from.
  scn.RAY_COL = { idle: '#5aa9ff', over: '#ffffff', drag: '#ffb020' };
  scn.BEAM_VERT =
    'varying float vT; void main() { vT = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  // vT is 0 at the hand and 1 at the far end (the cylinder's top): bright at the hand, fading toward the end
  scn.BEAM_FRAG =
    'uniform vec3 uCol; uniform float uA; varying float vT; void main() { float k = 1.0 - vT; float a = uA * mix(0.22, 1.0, k * k); gl_FragColor = vec4(uCol, a); }';
  scn.GLOW_FRAG =
    'uniform vec3 uCol; uniform float uA; varying vec3 vN; varying vec3 vV; void main() { float f = abs(dot(normalize(vN), normalize(vV))); float a = uA * (0.25 + 0.75 * f * f); gl_FragColor = vec4(uCol, a); }';
  scn.GLOW_VERT =
    'varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }';
  scn.beamGeo = new THREE.CylinderGeometry(0.0016, 0.0025, 1, 10, 1, true); // top radius (far end) 1.6 mm, bottom (hand) 2.5 mm
  scn.beamGeo.rotateX(-Math.PI / 2);
  scn.beamGeo.translate(0, 0, -0.5); // from the origin down -Z, length 1 (scaled by .z)
  // the near-grab ray rule: while a hand touches something, its beam hides so the two modes never fight
  scn.beamHidden = [false, false];
  // a layer's own ray stop per hand (e.g. the nearest surface of the layer's own objects);
  // the beam ends there unless the scene's own hover (a panel, a chat, a sphere) is nearer
  scn.rayStops = new Map();
  // The hand's grab pose (scene space): grip space, else a tracked hand's index tip, else the target ray.
  // every source separately (gripPoses, {pos, rot, src}) so a frame without the chosen source is a hold, not a fallback.
  // with an input source the grip pose comes straight from the XRFrame (pose.framePose), because three's
  // controllerGrip stops updating for any source carrying `.hand`; the hand joints exist only for a pure hand source.
  scn.gpTmp = new THREE.Vector3();
  scn.gqTmp = new THREE.Quaternion();
  scn.rayTmp = new THREE.Raycaster();
  scn.tmpVec = new THREE.Vector3();
  scn.tmpVec2 = new THREE.Vector3();
  scn.tmpQ = new THREE.Quaternion();
  scn.tmpV3 = new THREE.Vector3();
  scn.camPos = new THREE.Vector3();
  if (!scn.xr) scn.canvas.addEventListener('pointermove', bound(scn, onPointerMove));
  // -- hover and selection: per-instance flags (no meshes made), ghosts --------------------------------------------------
  // The fleet's hover / select states are bits in the instances' aInfo.w (orbs, glyphs, auras) / aMood (shells) / aInfo.w (crystals):
  // a hover change rewrites a few floats, never geometry.
  scn.selectedIds = new Set();
  // `locks`: what a hand holds or touches glows like a hover and wears the ring
  scn.locks = new Map(); // hand -> {kind, id}
  // where a world ray meets a panel's plane, in the panel's logical units {x, y} (not clamped to the panel; a slider keeps following the ray)
  scn.ppInv = new THREE.Matrix4();
  scn.ppO = new THREE.Vector3();
  scn.ppD = new THREE.Vector3();
  scn.panelHover = new Map(); // hand -> panel id its ray lights a button on
  scn.panelPointed = new Map(); // hand -> panel id its ray is on (button or background)
  // the objects carried in a hand are hidden at their own place while the ghost (drawn as the object) moves.
  scn.carriedSet = new Set();
  // -- the force vector of a held group: one arrow per hand slot, built once (shaft + head, unit length along +Y),
  // placed, scaled and coloured each frame; a cleared arrow fades out over 200 ms. No allocation per frame.
  scn.ARROW_COL = { nudge: 0xf4f6fb, pull: 0xffb020, home: 0xff5a52 };
  scn.arrowGeo = {
    shaft: new THREE.CylinderGeometry(0.006, 0.006, 1, 8, 1, true).translate(0, 0.5, 0),
    head: new THREE.ConeGeometry(0.022, 1, 12).translate(0, 0.5, 0),
  };
  scn.arrows = [0, 1].map(() => {
    const mat = new THREE.MeshBasicMaterial({
      color: scn.ARROW_COL.nudge,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(scn.arrowGeo.shaft, mat),
      head = new THREE.Mesh(scn.arrowGeo.head, mat);
    shaft.raycast = () => {};
    head.raycast = () => {};
    g.add(shaft);
    g.add(head);
    g.visible = false;
    g.renderOrder = 7;
    shaft.renderOrder = 7;
    head.renderOrder = 7;
    scn.world.add(g);
    return { g, mat, shaft, head, on: false, offAt: 0, kind: null, last: null };
  });
  scn.arrowUp = new THREE.Vector3(0, 1, 0);
  scn.arrowDir = new THREE.Vector3();
  // ---- the wrist Exit pill: 6 cm above the left target-ray pose, facing the head; no left pose -> the lower left of the
  // view at 0.9 m. It is a normal panel for the picker (ray press) and the controller (ctl/) also presses it when the other hand's pose touches it.
  scn.wrist = null;
  scn.wristTmp = new THREE.Vector3();
  scn.wristFwd = new THREE.Vector3();
  scn.wristUp = new THREE.Vector3(0, 1, 0);
  scn.wristHand = 'left'; // the stored hand; an untracked hand waits (the view spot), never the other hand
  scn.wristSlot = undefined; // undefined until set (hand match); 0 | 1 | null from bind.wristSlot
  scn.wristPose = { pos: null, at: 0, was: false }; // the last wrist pose (hold through dropouts)
  scn.wristMode = 'view';
  // -- pick -------------------------------------------------------------------------------------------------------
  // Panels by raycast (their buttons by uv); the fleet by ray-sphere tests on the positions the shaders draw (model + drift + bob):
  // agents first, so a group's shell never blocks the orbs inside it (look.pickFleet), then crystals, then shells. Nearest wins
  // between a panel and the fleet.
  scn.pv = new THREE.Vector3();
  scn.pd = new THREE.Vector3();
  scn.fleetItems = { agents: [], projects: [], groups: [] };
  // per-item model-local displacement (continuity + external spring / fold), read by the shaders from uDisp
  scn.dispExt = new Map();
  scn.cont = xrcont.create();
  scn.keyOfSlot = new Map();
  scn.slotOfKey = new Map();
  scn.dispLive = new Set();
  scn.dispDirty = true;
  scn.bobK = AMB.on ? AMB.bobK : 0;
  scn.currentLevels = new Map();
  scn.wDisp = [0, 0, 0, 0];
  scn.blDisp = [0, 0, 0, 0];
}
