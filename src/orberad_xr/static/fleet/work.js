import { SPACE } from './space.js';
import { facing, place, userSpace } from '../math/geom.js';

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

const ok3 = (v) => Array.isArray(v) && v.length === 3 && fin(v[0]) && fin(v[1]) && fin(v[2]);

const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// pulled: layout.pulled {ref: place}; posOf(ref) -> [3] | null (the body if drawn, else the place); rOf(ref) -> radius (m);
// keep: Set of refs that count as live whatever their place (held, in flight)
export function liveRefs(
  pulled,
  { posOf = () => null, rOf = () => 0, head = [0, SPACE.eye, 0], keep = new Set() } = {},
) {
  const live = [],
    stale = [];
  const p = pulled && typeof pulled === 'object' ? pulled : {};
  const h = ok3(head) ? head : [0, SPACE.eye, 0];
  for (const ref of Object.keys(p)) {
    let on = !!(keep && typeof keep.has === 'function' && keep.has(ref));
    if (!on) {
      const pos = typeof posOf === 'function' ? posOf(ref) : null;
      const r = typeof rOf === 'function' ? rOf(ref) : 0;
      on = userSpace(ok3(pos) ? dist3(h, pos) : NaN, r);
    }
    if (on) live.push(ref);
    else stale.push(ref);
  }
  return { live, stale };
}

// group: its landing place is kept as its group place (with its scale) and it unpulls; agent: unpulls; a bad pos just unpulls.
export function leaveOps(ref, { kind, pos, scale = null, eye = [0, SPACE.eye, 0] } = {}) {
  if (kind !== 'group' || !ok3(pos)) return [{ op: 'unpull', ref }];
  const e = ok3(eye) ? eye : [0, SPACE.eye, 0];
  const plc = place(pos, facing(pos, e));
  if (scale && scale !== 1) plc.scale = scale;
  return [
    { op: 'place-group', gid: ref, place: plc },
    { op: 'unpull', ref },
  ];
}

export function fullText(n) {
  return 'The workspace is full: ' + n + ' spheres near you, send one back with a flick away';
}
