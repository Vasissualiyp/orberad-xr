// The page of a room mode (its palette) spawns like every other menu, once, in front of the user (or where the room remembers it,
// rooms.uiPlace), pinned in the room, grabbed and resized by the panel code and kept where it was left. NOTHING here reads a
// controller pose: a page never follows the left controller.
import { items } from '../kernel/points.js';

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

// the Stop placing button ids the modes name (bandSpec)
const stopIds = () => {
  try {
    return items('xr.modes')
      .map((m) => m && m.stopId)
      .filter(Boolean);
  } catch {
    return [];
  }
};

function yawQuat(yaw) {
  const a = Number(yaw) || 0;
  return [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
}

// the panel stands in front of the head, turned to face it (same placement as the other room pages); head is local-floor {pos, yaw}
export function atHead(head, yawDeg, dist, dy) {
  const pos =
    Array.isArray(head && head.pos) && head.pos.length === 3 && head.pos.every(fin)
      ? head.pos
      : [0, 1.6, 0];
  const yaw = (Number(head && head.yaw) || 0) + (yawDeg * Math.PI) / 180;
  const p = [pos[0] - Math.sin(yaw) * dist, pos[1] + dy, pos[2] - Math.cos(yaw) * dist];
  const dx = pos[0] - p[0],
    dz = pos[2] - p[2];
  const rot =
    Math.abs(dx) < 1e-12 && Math.abs(dz) < 1e-12 ? [0, 0, 0, 1] : yawQuat(Math.atan2(dx, dz));
  return { pos: p, rot, space: 'local-floor' };
}

// the place of a page that has none yet: the room's remembered place for `kind`, else in front of the head
export function spawnPlace(api, kind, yawDeg = 0, dist = 1.0, dy = -0.15) {
  try {
    const pl = api && typeof api.uiPlace === 'function' ? api.uiPlace(kind) : null;
    if (pl && Array.isArray(pl.pos) && pl.pos.length >= 3 && pl.pos.every(fin)) {
      return {
        pos: pl.pos.slice(0, 3),
        rot: (Array.isArray(pl.rot) ? pl.rot : [0, 0, 0, 1]).slice(0, 4),
        space: 'local-floor',
        ...(fin(pl.w) ? { w: pl.w } : {}),
      };
    }
  } catch {
    /* none */
  }
  const head = api && typeof api.head === 'function' ? api.head() : null;
  const preview = api && api.mode === 'preview';
  return atHead(
    head || { pos: [0, 1.6, 0], yaw: 0 },
    preview ? Math.max(yawDeg, 24) : yawDeg,
    dist,
    dy,
  );
}

// a collapsed palette keeps its band (title, Done, + / Stop placing) and nothing else
export function collapseSpec(spec) {
  if (!spec || typeof spec !== 'object') return spec;
  const keep = new Set(['mode-collapse', 'mode-exit', 'mode-stop', ...stopIds()]);
  const buttons = (Array.isArray(spec.buttons) ? spec.buttons : []).filter(
    (b) => b && keep.has(b.id),
  );
  // a ui page spec also loses its cards and icons (an empty card frame must not stay behind)
  return {
    ...spec,
    rows: [],
    buttons,
    ...(spec.rects ? { rects: [] } : {}),
    ...(spec.icons ? { icons: [] } : {}),
  };
}
