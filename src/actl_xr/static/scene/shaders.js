import * as look from './look.js';
import * as THREE from '../vendor/three.module.min.js';

// ---- shaders (colours are display-space sRGB values written as they are: no colour-space conversion in these materials) -----------
const BILLBOARD = `
vec3 camRight() { return vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); }
vec3 camUp() { return vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); }
// a quad that faces the eye itself (normal = toCam), not the view plane. A view-plane quad tilts against the line of sight
// by the item's angle off the view axis, so at close range and off centre (inside a big sphere) half of a glyph sat 2 % in front of the
// orb's centre plane and the other half sank into the orb (the orb's colour showed through the symbol). Facing the eye, a quad at
// d > R in front of a sphere of radius R is never behind it from that eye (math/bill.js mirrors the maths, tests/js/bill.test.mjs).
void eyeBasis(vec3 toCam, out vec3 r, out vec3 u) {
  vec3 up = camUp();
  vec3 x = cross(up, toCam);
  if (dot(x, x) < 1e-6) x = camRight();
  r = normalize(x);
  u = cross(toCam, r);
}
`;

// The body texture: per body, texels centre+scale, home+faded, three layer rotations, the trail offsets
// of layers 1 and 2 (the insides lag a moved glass); p' = c + lag(layer) + q(p - home) s.
const BODY_GLSL = `
uniform highp sampler2D uBodies;
uniform highp sampler2D uDisp;
vec4 xrBt(float b, int c) { return texelFetch(uBodies, ivec2(c, int(b + 0.5)), 0); }
vec4 xrDisp(float s) { return texelFetch(uDisp, ivec2(0, int(s + 0.5)), 0); }
vec3 xrQrot(vec4 q, vec3 v) { vec3 t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
vec3 xrLag(vec2 bl) { int l = int(bl.y + 0.5); return l == 0 ? vec3(0.0) : xrBt(bl.x, 4 + l).xyz; }
// layers 1 and 2 breathe about the centre (br stored in the free .w of texels 5 / 6)
vec3 xrBody(vec3 p, vec2 bl) {
  vec4 c = xrBt(bl.x, 0); vec4 h = xrBt(bl.x, 1);
  int l = int(bl.y + 0.5);
  float br = l == 0 ? 0.0 : xrBt(bl.x, 4 + l).w;
  return c.xyz + xrLag(bl) + xrQrot(xrBt(bl.x, 2 + l), p - h.xyz) * (c.w * (1.0 + br));
}
vec3 xrBodyDir(vec3 n, vec2 bl) { return xrQrot(xrBt(bl.x, 2 + int(bl.y + 0.5)), n); }
float xrScale(vec2 bl) { return xrBt(bl.x, 0).w; }
// an item (agent, project head, its rings and glyphs) keeps its place in a scaled sphere but its own size stops at uCapK
uniform float uCapK;
float xrItemScale(vec2 bl) { return min(xrBt(bl.x, 0).w, uCapK); }
vec3 xrBodyItem(vec3 p, vec3 ic, vec2 bl) {
  vec4 c = xrBt(bl.x, 0); vec4 h = xrBt(bl.x, 1);
  int l = int(bl.y + 0.5);
  vec4 q = xrBt(bl.x, 2 + l);
  float br = l == 0 ? 0.0 : xrBt(bl.x, 4 + l).w;
  float sc = c.w * (1.0 + br);
  return c.xyz + xrLag(bl) + xrQrot(q, ic - h.xyz) * sc + xrQrot(q, p - ic) * min(sc, uCapK);
}
// the item scale an orb is actually drawn with (breathing included, capped), so a billboard on the orb's face (the
// harness glyph, the badge) keeps its distance in front of the drawn surface whatever the layer breathes
float xrItemScaleB(vec2 bl) {
  int l = int(bl.y + 0.5);
  float br = l == 0 ? 0.0 : xrBt(bl.x, 4 + l).w;
  return min(xrBt(bl.x, 0).w * (1.0 + br), uCapK);
}
float xrFaded(vec2 bl) { return xrBt(bl.x, 1).w; }
`;

const OFF = 'gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;';

// Premultiplied output: rgb = light + tint * coverage, a = coverage (uGlass, 0 in VR: the old additive look).
export const ORB_VERT =
  look.DRIFT_GLSL +
  BODY_GLSL +
  `
uniform float uTime; uniform float uBobK;
attribute vec3 aColor; attribute vec4 aInfo; attribute vec2 aBody; attribute float aSlot;
varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying vec3 vCol; varying vec4 vInfo;
void main() {
  if (xrFaded(aBody) > 0.5) { ` +
  OFF +
  ` }
  float hover = mod(aInfo.w, 2.0);
  vec4 D = xrDisp(aSlot);
  vec3 ic = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz + D.xyz;
  vec3 lp = ic + mat3(instanceMatrix) * position * (1.0 + 0.15 * hover) * (1.0 - D.w);
  vec4 wp = modelMatrix * vec4(xrBodyItem(lp, ic, aBody), 1.0);
  wp.xyz += xrDrift(aInfo.z, uTime) + vec3(0.0, xrBob(aInfo.y, uTime) * mix(1.0, xrItemScale(aBody), uBobK), 0.0);
  vN = normalize(mat3(modelMatrix) * xrBodyDir(mat3(instanceMatrix) * normal, aBody));
  vV = normalize(cameraPosition - wp.xyz);
  vObj = normal; vCol = aColor; vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const ORB_FRAG = `
uniform float uTime; uniform float uGlass;
varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying vec3 vCol; varying vec4 vInfo;
void main() {
  float st = vInfo.x;
  vec3 N = normalize(vN), V = normalize(vV);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.4);
  float dim = 1.0, desat = 0.0;
  if (st < 0.5) { dim = 0.62; desat = 0.45; }
  else if (abs(st - 6.0) < 0.5) { dim = 0.66; desat = 0.55; }
  else if (st > 7.5) { dim = 0.55; desat = 1.0; }
  vec3 host = mix(vCol, vec3(dot(vCol, vec3(0.299, 0.587, 0.114))), desat);
  if (abs(st - 6.0) < 0.5) host = mix(host, vec3(0.62, 0.55, 0.78), 0.45);
  vec3 core = mix(vec3(0.035, 0.045, 0.07), host, 0.2);
  float inner = pow(ndv, 2.2);
  float flow = 0.5 + 0.5 * sin(dot(vObj, vec3(5.1, 3.7, 4.3)) + uTime * 0.8 + vInfo.y * 6.28) * sin(dot(vObj, vec3(-3.3, 6.1, 2.2)) - uTime * 0.55);
  vec3 col = core + host * (0.34 * inner + 0.16 * flow * inner);
  vec3 rim = host * fres * 1.45;
  vec3 L = normalize(vec3(-0.45, 0.8, 0.4));
  rim += vec3(1.0) * pow(max(dot(N, normalize(L + V)), 0.0), 70.0) * 0.6;
  float hover = mod(vInfo.w, 2.0);
  rim += (host * 1.1 + 0.15) * fres * hover;
  col *= dim; rim *= dim;
  // a mostly opaque core with a translucent halo over passthrough; fully opaque in VR (as before)
  float a = uGlass > 0.001 ? mix(0.96, 0.45, fres) : 1.0;
  if (st > 7.5) a *= 0.45;
  gl_FragColor = vec4(col * a + rim * (uGlass > 0.001 ? 1.0 : a), a);
}`;

// billboarded quads around an orb: aOff (x, y in camera plane, z toward the camera), aSize, aCell / aTone, aInfo as for the orbs
export const QUAD_VERT =
  look.DRIFT_GLSL +
  BODY_GLSL +
  BILLBOARD +
  `
uniform float uTime; uniform float uLod; uniform float uBobK;
attribute vec4 aInfo; attribute vec3 aOff; attribute float aSize; attribute vec4 aExtra; attribute vec3 aTone; attribute vec2 aBody; attribute float aSlot;
varying vec2 vUv; varying vec4 vInfo; varying vec4 vExtra; varying vec3 vTone; varying float vFar;
void main() {
  if (xrFaded(aBody) > 0.5) { ` +
  OFF +
  ` }
  float hover = mod(aInfo.w, 2.0);
  vec4 D = xrDisp(aSlot);
  float k = (1.0 + 0.15 * hover) * xrItemScaleB(aBody) * (1.0 - D.w);
  vec3 c = (modelMatrix * vec4(xrBody((instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz + D.xyz, aBody), 1.0)).xyz;
  c += xrDrift(aInfo.z, uTime) + vec3(0.0, xrBob(aInfo.y, uTime) * mix(1.0, xrItemScale(aBody), uBobK), 0.0);
  vec3 toCam = normalize(cameraPosition - c);
  vec3 bR, bU; eyeBasis(toCam, bR, bU);
  float s = aSize * k;
  vec3 wp = c + toCam * aOff.z * k + bR * (aOff.x * k + position.x * s) + bU * (aOff.y * k + position.y * s);
  vUv = uv; vInfo = aInfo; vExtra = aExtra; vTone = aTone;
  vFar = step(uLod, distance(cameraPosition, c));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

// glyphs: aExtra = (u0, v0, du, dv) of the atlas cell; aTone tints white symbols with the host colour (badges are white = untinted)
export const GLYPH_FRAG = `
uniform sampler2D uAtlas;
varying vec2 vUv; varying vec4 vInfo; varying vec4 vExtra; varying vec3 vTone;
void main() {
  vec4 t = texture2D(uAtlas, vExtra.xy + vUv * vExtra.zw);
  float a = t.a * (vInfo.x > 7.5 ? 0.45 : 1.0);
  if (a < 0.02) discard;
  gl_FragColor = vec4(t.rgb * vTone * a, a);
}`;

// auras: aExtra = (motion id, size in orb radii, gain, 0); uAuraT (half rate in lite, frozen by reduced motion); far ones still
export const AURA_FRAG = `
uniform float uAuraT; uniform float uStill; uniform float uGlass;
varying vec2 vUv; varying vec4 vInfo; varying vec4 vExtra; varying vec3 vTone; varying float vFar;
float band(float x, float c, float w) { return exp(-pow((x - c) / w, 2.0)); }
void main() {
  vec2 p = (vUv - 0.5) * 2.0 * vExtra.y;
  float rho = length(p);
  float ang = atan(p.y, p.x);
  float m = vExtra.x, ph = vInfo.y * 6.2831853;
  float t = (vFar > 0.5 && m < 2.5) ? 0.0 : uAuraT;
  float a = 0.0;
  if (m > 0.5 && m < 1.5) {
    a = band(rho, 1.38, 0.09) * 0.85;
  } else if (m > 1.5 && m < 2.5) {
    bool idle = vInfo.x < 0.5;
    float br = 0.5 + 0.5 * sin(t * (idle ? 0.7 : 1.3) + ph);
    if (vFar > 0.5) br = 0.5;
    a = band(rho, 1.36, 0.1) * (idle ? 0.18 + 0.12 * br : 0.45 + 0.35 * br) + exp(-max(rho - 1.0, 0.0) * 3.5) * (idle ? 0.05 : 0.18) * br;
  } else if (m > 2.5 && m < 3.5) {
    float head = t * 2.1 + ph;
    float d = mod(ang - head + 31.4159265, 6.2831853);
    float arc = smoothstep(1.9, 0.0, d) * step(d, 1.9);
    a = band(rho, 1.42, 0.075) * (0.16 + 0.95 * arc) + exp(-max(rho - 1.0, 0.0) * 3.0) * (0.16 + 0.08 * sin(t * 2.2 + ph));
  } else if (m > 3.5 && m < 4.5) {
    float dash = step(0.55, fract((ang + (vFar > 0.5 ? 0.0 : t) * 0.45) / 6.2831853 * 14.0));
    a = band(rho, 1.4, 0.055) * 0.75 * dash;
  } else if (m > 4.5) {
    float cyc = mod(t + ph * 0.25, 1.6);
    float pulse = exp(-pow(cyc / 0.12, 2.0)) + 0.8 * exp(-pow((cyc - 0.34) / 0.12, 2.0));
    float rip = uStill > 0.5 ? 0.5 : fract((t + ph * 0.25) / 1.6);
    a = band(rho, 1.35, 0.1) * (0.75 + 0.25 * pulse) + exp(-max(rho - 1.0, 0.0) * 1.8) * (0.25 + 0.45 * pulse)
      + band(rho, 1.35 + 1.6 * rip, 0.12) * (1.0 - rip) * 0.8;
  }
  float sel = step(1.5, vInfo.w);
  a += band(rho, 1.75, 0.05) * 0.85 * sel;
  float hover = mod(vInfo.w, 2.0);
  a *= (1.0 + 0.5 * hover) * vExtra.z;
  if (a < 0.004) discard;
  a = clamp(a, 0.0, 1.0);
  gl_FragColor = vec4(mix(vTone, vec3(1.0), 0.35 * sel) * a, a * 0.35 * uGlass);
}`;

// shells: aColor; aMood x needs, y hover, z selected or locked, w loose (Ungrouped); aPh the group phase
// phase; aBead 1 for an empty group (a tiny glass bead)
export const SHELL_VERT =
  look.DRIFT_GLSL +
  BODY_GLSL +
  `
uniform float uTime;
attribute vec3 aColor; attribute vec4 aMood; attribute float aPh; attribute vec2 aBody;
varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying vec3 vCol; varying vec4 vMood; varying float vPh;
void main() {
  if (xrFaded(aBody) > 0.5) { ` +
  OFF +
  ` }
  vec3 lp = (instanceMatrix * vec4(position, 1.0)).xyz;
  vec4 wp = modelMatrix * vec4(xrBody(lp, aBody), 1.0);
  wp.xyz += xrDrift(aPh, uTime);
  vN = normalize(mat3(modelMatrix) * xrBodyDir(mat3(instanceMatrix) * normal, aBody));
  vV = normalize(cameraPosition - wp.xyz);
  vObj = position; vCol = aColor; vMood = aMood; vPh = aPh;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const SHELL_FRAG = `
uniform float uTime; uniform float uHaze; uniform float uGlass; uniform vec3 uHl; uniform float uHlOn;
varying vec3 vN; varying vec3 vV; varying vec3 vObj; varying vec3 vCol; varying vec4 vMood; varying float vPh;
void main() {
  vec3 N = normalize(vN), V = normalize(vV);
  float ndv = abs(dot(N, V));
  float fres = pow(1.0 - ndv, 3.0);
  float loose = vMood.w;
  vec3 calm = mix(vec3(0.36, 0.56, 1.0), vCol, 0.45);
  float pulse = 0.5 + 0.5 * sin(uTime * 3.4 + vPh * 6.28);
  vec3 tint = mix(calm, vec3(1.0, 0.33, 0.4), vMood.x * (0.6 + 0.4 * pulse));
  // three highlight levels (bright sphere / medium inner item / dim), old terms when uHlOn is 0
  float lv = vMood.y;
  float br = step(0.75, lv) * uHlOn;
  float inn = step(0.25, lv) * (1.0 - step(0.75, lv)) * uHlOn;
  float boost = uHlOn > 0.5 ? (br * uHl.x + inn * uHl.y + (1.0 - br - inn) * 0.55 * vMood.z) : (0.55 * vMood.z + 0.35 * vMood.y);
  float tintMix = uHlOn > 0.5 ? (0.35 * br + uHl.z * inn + 0.35 * vMood.z * (1.0 - br - inn)) : (0.35 * vMood.z);
  tint = mix(tint, vec3(1.0), tintMix);
  float front = gl_FrontFacing ? 1.0 : 0.45;
  float edge = fres * front * (0.45 + boost + 0.3 * vMood.x * pulse) * (1.0 - 0.55 * loose);
  float haze = pow(ndv, 1.5) * 0.03 * uHaze * (1.0 - 0.6 * loose);
  float ang = uTime * 0.16 + vPh * 6.2831853;
  vec3 axis = normalize(vec3(cos(ang), 0.42, sin(ang)));
  float bandv = exp(-pow(dot(normalize(vObj), axis) / 0.04, 2.0)) * 0.06 * front * (1.0 - 0.6 * loose);
  vec3 L = normalize(vec3(-0.45, 0.8, 0.4));
  float spec = gl_FrontFacing ? pow(max(dot(N, normalize(L + V)), 0.0), 900.0) * 0.9 * (1.0 - loose) : 0.0;
  vec3 col = tint * edge + calm * haze + vec3(0.85, 0.92, 1.0) * (bandv + spec);
  // glass over passthrough: a real coverage, low in the middle, higher at the rim (the light above is added on top of it)
  float cov = uGlass * mix(0.07, 0.5, fres) * front * (1.0 - 0.5 * loose) * (uHlOn > 0.5 ? (0.8 + 0.4 * max(br, vMood.z) + 0.15 * inn) : (0.8 + 0.4 * vMood.z));
  gl_FragColor = vec4(col + tint * cov * 0.35, cov);
}`;

// crystals: faceted octahedra (the graph's project rhombus in 3D); aInfo x frame (master: edges only), y phase, z group phase, w hover
export const CRYSTAL_VERT =
  look.DRIFT_GLSL +
  BODY_GLSL +
  `
uniform float uTime;
attribute vec3 aColor; attribute vec4 aInfo; attribute vec3 aBary; attribute vec2 aBody; attribute float aSlot;
varying vec3 vN; varying vec3 vV; varying vec3 vCol; varying vec4 vInfo; varying vec3 vBary;
void main() {
  if (xrFaded(aBody) > 0.5) { ` +
  OFF +
  ` }
  float a = uTime * 0.35 + aInfo.y * 6.2831853;
  mat3 ry = mat3(cos(a), 0.0, -sin(a), 0.0, 1.0, 0.0, sin(a), 0.0, cos(a));
  vec4 D = xrDisp(aSlot);
  vec3 ic = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz + D.xyz;
  vec3 p = ry * position * (1.0 + 0.12 * aInfo.w) * (1.0 - D.w);
  vec3 lp = ic + mat3(instanceMatrix) * p;
  vec4 wp = modelMatrix * vec4(xrBodyItem(lp, ic, aBody), 1.0);
  wp.xyz += xrDrift(aInfo.z, uTime);
  vN = normalize(mat3(modelMatrix) * xrBodyDir(mat3(instanceMatrix) * (ry * normal), aBody));
  vV = normalize(cameraPosition - wp.xyz);
  vCol = aColor; vInfo = aInfo; vBary = aBary;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const CRYSTAL_FRAG = `
varying vec3 vN; varying vec3 vV; varying vec3 vCol; varying vec4 vInfo; varying vec3 vBary;
void main() {
  vec3 N = normalize(vN), V = normalize(vV);
  float e = min(min(vBary.x, vBary.y), vBary.z);
  float edge = 1.0 - smoothstep(0.02, 0.06, e);
  if (vInfo.x > 0.5 && edge < 0.05) discard;
  vec3 L = normalize(vec3(-0.45, 0.8, 0.4));
  float lit = 0.35 + 0.65 * max(dot(N, L), 0.0);
  float fres = pow(1.0 - abs(dot(N, V)), 2.0);
  vec3 col = vCol * lit * 0.85 + vec3(1.0) * (fres * 0.35 + edge * 0.55) + vCol * 0.4 * vInfo.w;
  float a = vInfo.x > 0.5 ? 0.9 * edge : 0.82;
  gl_FragColor = vec4(col * a, a);
}`;

export const LINE_VERT =
  look.DRIFT_GLSL +
  BODY_GLSL +
  `
uniform float uTime;
attribute float aPh; attribute vec4 aCol; attribute vec2 aBody; attribute float aSlot;
varying vec4 vCol;
void main() {
  if (xrFaded(aBody) > 0.5) { ` +
  OFF +
  ` }
  vec4 wp = modelMatrix * vec4(xrBody(position + xrDisp(aSlot).xyz, aBody), 1.0); wp.xyz += xrDrift(aPh, uTime); vCol = aCol;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const LINE_FRAG =
  'uniform float uGlass; varying vec4 vCol; void main() { gl_FragColor = vec4(vCol.rgb * vCol.a, vCol.a * 0.3 * uGlass); }';

// labels: aExtra atlas rect; aOff.xy size (m); aInfo.y visible; aInfo.w 1 = a faded group's faint symbol; height clamped 3-12 cm
export const LABEL_VERT =
  look.DRIFT_GLSL +
  BODY_GLSL +
  BILLBOARD +
  `
uniform float uTime; uniform vec4 uLblFar;
attribute vec4 aInfo; attribute vec3 aOff; attribute vec4 aExtra; attribute vec2 aBody; attribute float aSlot;
varying vec2 vUv; varying vec4 vExtra; varying float vA;
void main() {
  float fade = xrFaded(aBody);
  vec4 D = xrDisp(aSlot);
  float vis = aInfo.y * (aInfo.w > 0.5 ? step(0.5, fade) : 1.0 - step(0.5, fade)) * step(D.w, 0.5);
  vec3 lp = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz + D.xyz;
  vec3 bp = aInfo.w > 0.5 ? lp - xrBt(aBody.x, 1).xyz + xrBt(aBody.x, 0).xyz : xrBody(lp, aBody);
  if (aOff.z > 0.0) bp += xrQrot(xrBt(aBody.x, 2 + int(aBody.y + 0.5)), vec3(0.0, aOff.z, 0.0)) * xrItemScale(aBody);   // an agent's name rides above its capped orb
  vec3 c = (modelMatrix * vec4(bp, 1.0)).xyz + xrDrift(aInfo.z, uTime);
  float s = aInfo.w > 0.5 ? 1.0 : aOff.z > 0.0 ? xrItemScale(aBody) : xrScale(aBody);   // an agent's / project's name follows its capped size
  float k = clamp(aOff.y * s, min(aOff.y, 0.03), max(aOff.y, 0.12)) / max(1e-4, aOff.y);
  // an agent / project name is quieter far away (uLblFar: near m, far m, size there, opacity there) and fades in / out
  // (aInfo.y 0..1 is the fade; any non-zero value draws the quad at full size)
  float far = aOff.z > 0.0 ? clamp((distance(cameraPosition, c) - uLblFar.x) / max(1e-3, uLblFar.y - uLblFar.x), 0.0, 1.0) : 0.0;
  k *= mix(1.0, uLblFar.z, far);
  vec3 wp = c + (camRight() * position.x * aOff.x + camUp() * position.y * aOff.y) * step(0.001, vis) * k;
  vA = vis * mix(1.0, uLblFar.w, far);
  vUv = uv; vExtra = aExtra;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

// the label atlas is supersampled like the panels (a rotated-grid 4 taps at LOD bias -1; one tap at -0.5 in lite
// mode, uSs 1) so a minified glyph is filtered once, not blended between two blurry mip levels
export const LABEL_FRAG = `
uniform sampler2D uAtlas; uniform float uSs;
varying vec2 vUv; varying vec4 vExtra; varying float vA;
vec4 lbl(vec2 uv, float bias) { vec4 t = texture2D(uAtlas, vExtra.xy + uv * vExtra.zw, bias); return vec4(t.rgb * t.a, t.a); }
void main() {
  vec4 t;
  if (uSs > 1.5) {
    vec2 dx = dFdx(vUv), dy = dFdy(vUv);
    vec2 o1 = 0.125 * dx + 0.375 * dy, o2 = 0.375 * dx - 0.125 * dy;
    t = 0.25 * (lbl(vUv + o1, -1.0) + lbl(vUv - o1, -1.0) + lbl(vUv + o2, -1.0) + lbl(vUv - o2, -1.0));
  } else t = lbl(vUv, -0.5);
  t *= vA;
  if (t.a < 0.02) discard;
  gl_FragColor = t;
}`;

export const MOTE_VERT = `
uniform float uTime; uniform float uPx;
attribute float aPh;
varying float vA;
void main() {
  vec3 p = position;
  p.y = 0.15 + mod(p.y - 0.15 + uTime * (0.012 + 0.01 * aPh), 3.1);
  p.x += 0.25 * sin(uTime * 0.07 + aPh * 6.28);
  p.z += 0.25 * cos(uTime * 0.05 + aPh * 4.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vA = 0.18 + 0.22 * (0.5 + 0.5 * sin(uTime * 0.6 + aPh * 20.0));
  gl_PointSize = uPx * (0.6 + aPh) / max(0.3, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

export const MOTE_FRAG =
  'varying float vA; void main() { vec2 q = gl_PointCoord - 0.5; float a = vA * exp(-dot(q, q) * 14.0); gl_FragColor = vec4(0.7, 0.82, 1.0, a); }';

export const SKY_VERT =
  'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

export const SKY_FRAG = `
varying vec3 vDir;
void main() {
  float h = vDir.y;
  vec3 zen = vec3(0.016, 0.022, 0.04), hor = vec3(0.07, 0.09, 0.15), gnd = vec3(0.025, 0.03, 0.045);
  vec3 c = h > 0.0 ? mix(hor, zen, smoothstep(0.0, 0.65, h)) : mix(hor * 0.8, gnd, smoothstep(0.0, -0.25, h));
  c += vec3(0.12, 0.18, 0.32) * exp(-abs(h) * 22.0) * 0.35;
  gl_FragColor = vec4(c, 1.0);
}`;

export const FLOOR_FRAG = `
varying vec2 vP;
void main() {
  float r = length(vP);
  float rings = exp(-pow((fract(r) - 0.5) / 0.012, 2.0)) * 0.6;
  float fade = smoothstep(7.0, 1.0, r);
  float glow = exp(-r * 0.55) * 0.35;
  vec3 c = vec3(0.3, 0.45, 0.8) * (rings * 0.12 + glow * 0.25) * fade;
  gl_FragColor = vec4(c, 1.0);
}`;

export const FOOT_FRAG = `
varying vec2 vP;
void main() { float r = length(vP); float a = exp(-pow((r - 0.42) / 0.035, 2.0)) * 0.55 + exp(-r * 4.0) * 0.12; gl_FragColor = vec4(vec3(0.5, 0.72, 1.0) * a, 1.0); }`;

export function instAttr(geo, name, size, n) {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size);
  a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute(name, a);
  return a;
}
