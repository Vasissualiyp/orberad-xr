import { boundaryRing } from '../fleet/space.js';
import { D } from '../kernel/dims.js';
import * as look from './look.js';
import { BW } from './scene.js';
import { drawSymbol } from '../ui/icons.js';
import * as THREE from '../vendor/three.module.min.js';

export function setVignette(scn, a) {
  const v = Number(a);
  const op = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  scn.vignetteMat.opacity = op;
  scn.vignette.visible = op > 0.001;
}

export function setGlass(scn, v) {
  scn.glassStrength = Math.max(0, Math.min(1, Number(v)));
  if (!Number.isFinite(scn.glassStrength)) scn.glassStrength = 0.7;
  scn.GLASS_U.uGlass.value = scn.bgMode === 'passthrough' ? scn.glassStrength : 0;
}

export function setBackground(scn, kind) {
  scn.bgMode = kind === 'passthrough' ? 'passthrough' : 'void';
  scn.GLASS_U.uGlass.value = scn.bgMode === 'passthrough' ? scn.glassStrength : 0;
  if (scn.bgMode === 'passthrough') {
    scn.scene.background = null;
    scn.renderer.setClearColor(0x000000, 0);
    scn.bark.visible = false;
    return;
  }
  scn.bark.visible = true;
  scn.motes.visible = !scn.lite;
  scn.scene.background = null; // the sky dome is the background
  scn.renderer.setClearColor(0x05070d, 1);
}

export const bodyRow = (scn, i, cur, s, home, fade, q0, q1, q2, lag, br) => {
  const o = i * BW * 4;
  for (let l = 1; l < 3; l++) {
    const g = lag ? lag[l] : scn.Z3;
    scn.bodyData[o + 16 + l * 4] = g[0];
    scn.bodyData[o + 17 + l * 4] = g[1];
    scn.bodyData[o + 18 + l * 4] = g[2];
    scn.bodyData[o + 19 + l * 4] = br ? Number(br[l]) || 0 : 0;
  }
  scn.bodyData[o] = cur[0];
  scn.bodyData[o + 1] = cur[1];
  scn.bodyData[o + 2] = cur[2];
  scn.bodyData[o + 3] = s;
  scn.bodyData[o + 4] = home[0];
  scn.bodyData[o + 5] = home[1];
  scn.bodyData[o + 6] = home[2];
  scn.bodyData[o + 7] = fade;
  for (let l = 0; l < 3; l++) {
    const q = l === 0 ? q0 : l === 1 ? q1 : q2;
    scn.bodyData[o + 8 + l * 4] = q[0];
    scn.bodyData[o + 9 + l * 4] = q[1];
    scn.bodyData[o + 10 + l * 4] = q[2];
    scn.bodyData[o + 11 + l * 4] = q[3];
  }
};

export const quad = (scn) => new THREE.PlaneGeometry(1, 1);

export function setSide(scn, side) {
  const segs = boundaryRing(side, [0, D.eye, 0]);
  const arr = scn.ringGeo.attributes.position.array;
  let n = 0;
  for (const [a, b] of segs) {
    if (n >= 110) break;
    arr.set(a, n * 6);
    arr.set(b, n * 6 + 3);
    n++;
  }
  scn.ringGeo.attributes.position.needsUpdate = true;
  scn.ringGeo.setDrawRange(0, n * 2);
}

// The glyph atlas: one 1024² canvas of 4 x 4 cells, drawn once (harness symbols white, badges in their colours).
export function buildGlyphAtlas(scn) {
  const size = 1024,
    cell = size / look.GLYPH_GRID;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  look.GLYPH_CELLS.forEach((name, i) => {
    const cx = (i % look.GLYPH_GRID) * cell + cell / 2,
      cy = Math.floor(i / look.GLYPH_GRID) * cell + cell / 2;
    if (name === 'claude' || name === 'opencode' || name === 'codex') {
      drawSymbol(ctx, cx, cy, cell * 0.4, '#ffffff', name);
      return;
    }
    if (name === 'unknown' || name === 'dot') {
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      return;
    }
    if (name === 'ring' || name === 'crystal') return;
    const tone = {
      '!': '#ff6b7a',
      '?': '#f5b454',
      check: '#4fd68f',
      hourglass: '#a78bce',
      x: '#ff6b7a',
    }[name];
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = tone;
    ctx.fill();
    ctx.lineWidth = cell * 0.05;
    ctx.strokeStyle = '#0d1017';
    ctx.stroke();
    ctx.fillStyle = name === '?' || name === 'check' ? '#10131a' : '#ffffff';
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (name === 'check') {
      ctx.lineWidth = cell * 0.09;
      ctx.beginPath();
      ctx.moveTo(cx - cell * 0.19, cy + cell * 0.01);
      ctx.lineTo(cx - cell * 0.05, cy + cell * 0.15);
      ctx.lineTo(cx + cell * 0.2, cy - cell * 0.13);
      ctx.stroke();
      return;
    }
    if (name === 'hourglass') {
      ctx.lineWidth = cell * 0.06;
      ctx.beginPath();
      ctx.moveTo(cx - cell * 0.15, cy - cell * 0.2);
      ctx.lineTo(cx + cell * 0.15, cy - cell * 0.2);
      ctx.lineTo(cx - cell * 0.15, cy + cell * 0.2);
      ctx.lineTo(cx + cell * 0.15, cy + cell * 0.2);
      ctx.closePath();
      ctx.stroke();
      return;
    }
    if (name === 'x') {
      ctx.lineWidth = cell * 0.09;
      ctx.beginPath();
      ctx.moveTo(cx - cell * 0.15, cy - cell * 0.15);
      ctx.lineTo(cx + cell * 0.15, cy + cell * 0.15);
      ctx.moveTo(cx + cell * 0.15, cy - cell * 0.15);
      ctx.lineTo(cx - cell * 0.15, cy + cell * 0.15);
      ctx.stroke();
      return;
    }
    ctx.font = `900 ${Math.round(cell * 0.6)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, cx, cy + cell * 0.03);
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = scn.maxAniso;
  return tex;
}
