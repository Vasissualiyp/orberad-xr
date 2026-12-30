import { fit } from '../ui/audit.js';
import { createPanel } from '../ui/panel.js';
import * as T from '../ui/theme.js';
import { page } from '../ui/ui.js';

function atHead(head, dist, dy) {
  const pos = Array.isArray(head && head.pos) && head.pos.length === 3 ? head.pos : [0, 1.6, 0];
  const yaw = Number(head && head.yaw) || 0;
  const p = [pos[0] - Math.sin(yaw) * dist, pos[1] + dy, pos[2] - Math.cos(yaw) * dist];
  const dx = pos[0] - p[0],
    dz = pos[2] - p[2];
  const rot =
    Math.abs(dx) < 1e-12 && Math.abs(dz) < 1e-12
      ? [0, 0, 0, 1]
      : [0, Math.sin(Math.atan2(dx, dz) / 2), 0, Math.cos(Math.atan2(dx, dz) / 2)];
  return { pos: p, rot, space: 'local-floor' };
}

// the prompt is 0.62 x 0.2 m seen from about 0.8 m, which is the 'room' geometry (0.8 m at 1.05 m),
// so it takes that kind's type sizes; the question is the title, a warning about swapped points takes the sub line, the body is the info line
const H_APPROX = Math.round((T.LW * 0.2) / 0.62);

export function approxSpec({ info = null, measure } = {}) {
  const n = info && info.rest > 0 ? info.rest : 0;
  const sections = [];
  if (n)
    sections.push({
      text: `${n} more point${n === 1 ? '' : 's'} would appear where they should be: grip each onto its real spot`,
      role: 'meta',
      maxLines: 2,
      gap: 8,
    });
  // a weak pair (close together across the floor, or ghosts far from it) says how far off the ghosts may be and
  // which one to confirm first; the swapped-points warning wins the one sub line
  const weak =
    info && info.weak && !info.warn
      ? `Points 1-2 are ${Number(info.hM || 0).toFixed(1)} m apart across: ghosts may be ${Math.round(info.worstCm || 0)} cm off. Confirm ${info.farLabel || 'the farthest'} first`
      : '';
  const warn =
    info && info.warn
      ? `The two distances differ by ${Math.round(info.mismatchCm)} cm: the points may be swapped`
      : weak;
  return page({
    kind: 'room',
    H: H_APPROX,
    title: 'Approximate alignment from these 2 points?',
    sub: warn,
    sym: 'target',
    data: { sub: true },
    sections,
    // an icon, the question, one line; Yes (primary, at the right) and No with their icons
    footer: {
      buttons: [
        { id: 'approx-no', label: 'No, place all points myself', style: 'plain', sym: 'close' },
        { id: 'approx-yes', label: 'Yes', style: 'primary', sym: 'check' },
      ],
    },
    measure,
  }).spec;
}

export const FIT_CASES = [
  { id: 'approx-plain', info: { rest: 6 } },
  { id: 'approx-warn', info: { rest: 12, warn: true, mismatchCm: 123456 } },
  { id: 'approx-none-left', info: { rest: 0 } },
  {
    id: 'approx-weak',
    info: {
      rest: 11,
      weak: true,
      hM: 0.75,
      worstCm: 135,
      farLabel: 'Sample mark number seven long label',
    },
  },
].map((c) => ({
  id: c.id,
  kind: 'room',
  check: (measure) => {
    const spec = approxSpec({ info: c.info, measure });
    return fit(spec, { H: H_APPROX, kind: 'room', measure, ux: true });
  },
}));

// h: {scene, head(), registerPanel, unregisterPanel, answer(bool), log(text)}
export function createApproxPrompt(h) {
  const call = (fn, ...a) => {
    try {
      if (typeof fn === 'function') return fn(...a);
    } catch {
      /* never break */
    }
    return undefined;
  };
  let panel = null,
    obj = null,
    visible = false,
    info = null;
  const id = 'xr-room-approx';

  function draw() {
    if (!panel || !visible) return;
    try {
      panel.draw(approxSpec({ info, measure: panel.measureFn }));
    } catch {
      /* no canvas */
    }
  }
  function build() {
    if (obj) return obj;
    const scene = h.scene,
      THREE = scene && scene.THREE;
    if (!scene || !THREE || typeof document === 'undefined') return null;
    try {
      panel = createPanel({ id, w: 0.62, h: 0.2, THREE, kind: 'room' });
    } catch {
      panel = null;
      return null;
    }
    let place = atHead(call(h.head) || { pos: [0, 1.6, 0], yaw: 0 }, 0.8, -0.3);
    try {
      panel.setPlace(place);
    } catch {
      /* ignore */
    }
    obj = {
      id,
      panel,
      kind: 'room',
      closed: false,
      get place() {
        return place;
      },
      setPlace(p) {
        place = p;
        try {
          panel.setPlace(p);
        } catch {
          /* ignore */
        }
      },
      get hidden() {
        return !visible;
      },
      press(button) {
        if (!visible) return false;
        const b = String(button || '');
        if (b === 'approx-yes') {
          hide();
          call(h.answer, true);
          return true;
        }
        if (b === 'approx-no') {
          hide();
          call(h.answer, false);
          return true;
        }
        return false;
      },
      draw,
    };
    return obj;
  }
  // i: {rest, mismatchCm, warn, weak, hM, worstCm, farLabel}
  function show(i) {
    info = i || {};
    const o = build();
    if (!o) return false;
    if (!visible) {
      visible = true;
      try {
        if (h.scene && typeof h.scene.addPanel === 'function') h.scene.addPanel(panel);
      } catch {
        /* ignore */
      }
      call(h.registerPanel, o, 'room');
    }
    draw();
    call(h.log, 'approx prompt shown');
    return true;
  }
  function hide() {
    if (!visible) return false;
    visible = false;
    try {
      if (h.scene && typeof h.scene.removePanel === 'function' && panel) h.scene.removePanel(id);
    } catch {
      /* ignore */
    }
    call(h.unregisterPanel, id);
    return true;
  }
  function dispose() {
    hide();
    if (panel) {
      try {
        panel.dispose();
      } catch {
        /* gone */
      }
    }
    panel = null;
    obj = null;
  }
  return { show, hide, dispose, visible: () => visible };
}
