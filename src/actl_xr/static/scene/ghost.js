import { D } from '../kernel/dims.js';
import { auraOf, harnessCell } from './look.js';

export function ghostSpec(kind, item, { scale = 1 } = {}) {
  const it = item && typeof item === 'object' ? item : {};
  const sc = typeof scale === 'number' && Number.isFinite(scale) ? scale : 1;
  if (kind === 'agent') {
    const r = Number(it.r) > 0 ? Number(it.r) : D.orbR;
    const octa = it.shape === 'octa';
    return {
      shape: octa ? 'octa' : 'orb',
      r: r * sc * (octa ? 1.15 : 1),
      colour: it.hostColour || '#8b93a3',
      opacity: 0.95,
      glyph: {
        cell: harnessCell(it.kind),
        size: r * sc * (octa ? 1.1 : 1.3),
        z: r * sc * (octa ? 1.2 : 1.02),
      },
      ring: {
        colour: auraOf(it.state).tone,
        r: r * sc * 1.55,
        tube: r * sc * 0.06,
      },
    };
  }
  if (kind === 'project') {
    return {
      shape: 'crystal',
      r: D.crystalR * sc,
      sy: 1.45,
      colour: it.colour || '#9ecbff',
      opacity: 0.95,
    };
  }
  return null;
}
