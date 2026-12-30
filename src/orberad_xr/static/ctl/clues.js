// Floating button clues: a mode table, the physical map and label texts become small billboard labels next to the controller
// buttons, shown while the head looks at that controller (or always). The pure maths is node-tested.
import * as CPOS from '../input/cluepos.js';
import { SLOTS as LOGICAL } from '../input/logical.js';
import { adoptTable } from '../tuning/tune.js';
import { FONT } from '../ui/text.js';

export const CLUES = { on: 1, show: 0, lookDeg: 28, size: 0.012, offM: 0.035, fadeMs: 200 }; // show: 0 (or 'look') = when looked at, 1 (or 'always') = always (Tuning clues.show 0/1)

// Per controller profile: logical button -> anchor in the GRIP space (metres). the headset's values are first guesses.
const RIGHT = {
  // the right four-button cluster is a true square (side 24 mm) in the face plane tilted 35 deg: A bottom-right, B top-right, X bottom-left, Y top-left
  'R.A': [0.032, -0.01383, 0.028883],
  'R.B': [0.032, 0.00583, 0.015117],
  'R.X': [0.008, -0.01383, 0.028883],
  'R.Y': [0.008, 0.00583, 0.015117],
  'R.STICK': [-0.008, 0.01, 0.01],
  'L.X': [0.04, -0.01, 0.015],
  'L.Y': [0.03, -0.015, 0.02],
  'L.UP': [-0.03, 0.005, 0.02],
  'L.DOWN': [-0.03, -0.012, 0.02],
  'L.LEFT': [-0.04, -0.004, 0.02],
  'L.RIGHT': [-0.02, -0.004, 0.02],
  'L.STICK': [-0.008, 0.01, 0.01],
};

const LEFT = {
  'L.UP': [-0.03, 0.005, 0.02],
  'L.DOWN': [-0.03, -0.012, 0.02],
  'L.LEFT': [-0.04, -0.004, 0.02],
  'L.RIGHT': [-0.02, -0.004, 0.02],
  'L.STICK': [0.008, 0.01, 0.01],
  'R.A': [0.04, -0.01, 0.015],
  'R.B': [0.03, -0.015, 0.02],
  'R.X': [0.04, -0.01, 0.015],
  'R.Y': [0.03, -0.015, 0.02],
  'R.STICK': [0.008, 0.01, 0.01],
  'L.X': [0.04, -0.01, 0.015],
  'L.Y': [0.03, -0.015, 0.02],
};

export const ANCHORS = {
  'oculus-touch': { right: { ...RIGHT }, left: { ...LEFT } },
  generic: {
    right: { 'R.STICK': [-0.006, 0.012, 0.012], ...RIGHT },
    left: { ...LEFT },
  },
};

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

const norm3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 1];
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function rotQuat(q, v) {
  const a = Array.isArray(q) && q.length >= 4 ? q.map(Number) : [0, 0, 0, 1];
  if (!a.every(Number.isFinite)) return v.slice();
  const [x, y, z, w] = a;
  const ix = w * v[0] + y * v[2] - z * v[1];
  const iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0];
  const iw = -x * v[0] - y * v[1] - z * v[2];
  return [
    ix * w + iw * -x + iy * -z - iz * -y,
    iy * w + iw * -y + iz * -x - ix * -z,
    iz * w + iw * -z + ix * -y - iy * -x,
  ];
}

export function gazeOf(head) {
  const pos =
    head && Array.isArray(head.pos) && head.pos.length >= 3
      ? head.pos.slice(0, 3).map(Number)
      : [0, 1.6, 0];
  if (!pos.every(fin)) pos.splice(0, 3, 0, 1.6, 0);
  let dir = null;
  if (
    head &&
    Array.isArray(head.dir) &&
    head.dir.length >= 3 &&
    head.dir.slice(0, 3).every((x) => fin(Number(x)))
  )
    dir = head.dir.slice(0, 3).map(Number);
  if (!dir) {
    const yaw = head && fin(Number(head.yaw)) ? Number(head.yaw) : 0;
    dir = [-Math.sin(yaw), 0, -Math.cos(yaw)];
  }
  return { pos, dir: norm3(dir) };
}

export function lookAngleDeg(head, target) {
  if (!target || !Array.isArray(target) || target.length < 3) return 180;
  const t = target.slice(0, 3).map(Number);
  if (!t.every(fin)) return 180;
  const g = gazeOf(head);
  const v = norm3([t[0] - g.pos[0], t[1] - g.pos[1], t[2] - g.pos[2]]);
  const d = clamp(v[0] * g.dir[0] + v[1] * g.dir[1] + v[2] * g.dir[2], -1, 1);
  return (Math.acos(d) * 180) / Math.PI;
}

export function looksAt(head, target, deg) {
  const lim = fin(Number(deg)) ? Number(deg) : CLUES.lookDeg;
  return lookAngleDeg(head, target) <= lim;
}

export function fadeStep(cur, target, dtMs, fadeMs) {
  const c = clamp(fin(Number(cur)) ? Number(cur) : 0, 0, 1);
  const t = target ? 1 : 0;
  const f = fin(Number(fadeMs)) ? Math.max(0, Number(fadeMs)) : 0;
  if (f <= 0) return t;
  const step = Math.max(0, fin(Number(dtMs)) ? Number(dtMs) : 0) / f;
  return t > c ? Math.min(1, c + step) : Math.max(0, c - step);
}

// mode table label text for a slot gesture when the layer labels are already formatted; kept pure for tests
export function cluesFor(table, phys, labels) {
  if (!table || typeof table !== 'object' || !labels || typeof labels !== 'object') return [];
  let pm = phys;
  if (!pm || typeof pm !== 'object') pm = {};
  const byLogical = new Map();
  for (const logical of LOGICAL) {
    const list = Array.isArray(pm[logical]) ? pm[logical] : [];
    const src = list.find(
      (s) =>
        s &&
        typeof s === 'object' &&
        (s.hand === 'left' || s.hand === 'right') &&
        (Number.isInteger(s.b) || ['up', 'down', 'left', 'right'].includes(s.dpad)),
    );
    if (src) byLogical.set(logical, src);
  }
  let slots = [];
  if (Array.isArray(table))
    slots = table.map((e) =>
      Array.isArray(e) ? [String(e[0]), e[1]] : [String(e && e.slot), e && e.action],
    );
  else slots = Object.keys(table).map((k) => [k, table[k]]);
  // two logicals on one physical source (an alias, e.g. X and B on the headset's one right face slot) give ONE clue,
  // the first in table order (the binding input/logical.js resolve keeps live)
  const keyOf = (sv) => sv.hand + ':' + (Number.isInteger(sv.b) ? String(sv.b) : 'dpad-' + sv.dpad);
  const liveLogical = new Set(),
    usedKeys = new Set();
  for (const [slot] of slots) {
    const j = slot.lastIndexOf(':');
    const lg = j > 0 ? slot.slice(0, j) : '';
    const sv = byLogical.get(lg);
    if (!sv) continue;
    const k = keyOf(sv);
    if (usedKeys.has(k) && !liveLogical.has(lg)) continue;
    usedKeys.add(k);
    liveLogical.add(lg);
  }
  const out = [];
  for (const sl of ['L.S1', 'L.S2']) {
    const sv = byLogical.get(sl);
    if (sv && Number.isInteger(sv.b)) slotAnchors[sl] = sv.b === 5 ? 'L.Y' : 'L.X';
  }
  for (const logical of LOGICAL) {
    const src = byLogical.get(logical);
    if (!src || !liveLogical.has(logical)) continue;
    // one clue per button listing every gesture: press first, then 'hold: ...', then 'grip: ...'
    const parts = {};
    for (const [slot, action] of slots) {
      const i = slot.lastIndexOf(':');
      if (i <= 0 || slot.slice(0, i) !== logical) continue;
      const gesture = slot.slice(i + 1);
      if (!['press', 'hold', 'grip'].includes(gesture) || parts[gesture]) continue;
      let text = labels[action] != null ? String(labels[action]) : '';
      if (!text) continue;
      if (gesture !== 'press') text = text.replace(/^(hold|grip)(\s*\+\s*\w+)?:\s*/i, '');
      parts[gesture] = gesture === 'press' ? text : gesture + ': ' + text;
    }
    let texts = ['press', 'hold', 'grip'].filter((g) => parts[g]).map((g) => parts[g]);
    if (texts.length && !parts.press && parts.hold)
      texts[0] = texts[0].charAt(0).toUpperCase() + texts[0].slice(1);
    if (texts.length) out.push({ logical, hand: src.hand, text: texts.join(' · ') });
  }
  // the trigger (no table slot: the select path) carries the layer's `trigger` label on both hands
  if (labels.trigger != null && String(labels.trigger))
    for (const hand of ['right', 'left'])
      out.push({
        logical: hand === 'right' ? 'R.TRIG' : 'L.TRIG',
        hand,
        text: String(labels.trigger),
      });
  return out;
}

function posePos(p) {
  if (!p) return null;
  if (Array.isArray(p.pos) && p.pos.length >= 3) {
    const a = p.pos.slice(0, 3).map(Number);
    return a.every(fin) ? a : null;
  }
  if (
    p.position &&
    fin(Number(p.position.x)) &&
    fin(Number(p.position.y)) &&
    fin(Number(p.position.z))
  )
    return [Number(p.position.x), Number(p.position.y), Number(p.position.z)];
  return null;
}

function poseRot(p) {
  if (!p) return [0, 0, 0, 1];
  if (Array.isArray(p.rot) && p.rot.length >= 4) {
    const a = p.rot.slice(0, 4).map(Number);
    if (a.every(Number.isFinite)) return a;
  }
  if (Array.isArray(p.q) && p.q.length >= 4) {
    const a = p.q.slice(0, 4).map(Number);
    if (a.every(Number.isFinite)) return a;
  }
  if (p.quaternion && fin(Number(p.quaternion.x)))
    return [
      Number(p.quaternion.x),
      Number(p.quaternion.y),
      Number(p.quaternion.z),
      Number(p.quaternion.w == null ? 1 : p.quaternion.w),
    ];
  return [0, 0, 0, 1];
}

// the left physical slots point at the face button they are (L.S1 / L.S2 resolved to b4 = L.X, b5 = L.Y); the
// resolved side is set by cluesFor through slotAnchors (untaught: L.S1 = b4, L.S2 = b5)
const slotAnchors = { 'L.S1': 'L.X', 'L.S2': 'L.Y' };

const anchorName = (l) => slotAnchors[l] || l;

function baseAnchor(logical, hand, profile) {
  const prof = ANCHORS[profile] ? ANCHORS[profile] : ANCHORS.generic;
  const h = prof[hand] && prof[hand][logical] ? prof[hand][logical] : null;
  if (h) return h.slice(0, 3);
  const g =
    ANCHORS.generic[hand] && ANCHORS.generic[hand][logical] ? ANCHORS.generic[hand][logical] : null;
  if (g) return g.slice(0, 3);
  const x =
    CPOS.EXTRA_ANCHORS[hand] && CPOS.EXTRA_ANCHORS[hand][logical]
      ? CPOS.EXTRA_ANCHORS[hand][logical]
      : [0, 0, 0.025];
  return x.slice(0, 3);
}

// the anchor the clue points at: the default (first guess) moved by this device's clue positions (all zero = unchanged, byte for byte)
export function anchorFor(logical0, hand, profile, table) {
  const logical = anchorName(logical0);
  return CPOS.place(
    baseAnchor(logical, hand, profile),
    hand,
    logical,
    (l) => baseAnchor(l, hand, profile),
    table || CPOS.CP,
  );
}

// where one clue's leader line runs (world space): from the anchor on the controller out along its own direction by offM to the label.
// Always finite: a bad pose or anchor falls back to the origin / the grip position so a segment is never NaN or zero-length.
export function clueGeom(anchor, gripPos, gripRot, offM) {
  const a =
    Array.isArray(anchor) && anchor.length >= 3 && anchor.slice(0, 3).every(fin)
      ? anchor.slice(0, 3)
      : [0, 0, 0.025];
  const gp =
    Array.isArray(gripPos) && gripPos.length >= 3 && gripPos.slice(0, 3).every(fin)
      ? gripPos.slice(0, 3)
      : [0, 0, 0];
  const la = rotQuat(gripRot, a);
  const anchorWorld = [gp[0] + la[0], gp[1] + la[1], gp[2] + la[2]];
  const outward = norm3(la);
  const off = fin(Number(offM)) && Number(offM) > 0 ? Number(offM) : 0.035;
  const labelWorld = [
    anchorWorld[0] + outward[0] * off,
    anchorWorld[1] + outward[1] * off,
    anchorWorld[2] + outward[2] * off,
  ];
  return { anchorWorld, labelWorld };
}

// The 3D clues layer (canvas-texture label sprites, thin leader lines). set(list), frame({grips, head}), dispose().
export function createClues({ THREE, parent, profile = 'generic', now } = {}) {
  if (!THREE || !parent || typeof parent.add !== 'function') {
    return { set() {}, frame() {}, dispose() {}, stats: () => [], setProfile() {}, setForce() {} };
  }
  const root = new THREE.Group();
  root.name = 'xr-clues';
  try {
    parent.add(root);
  } catch {
    /* parent gone */
  }
  let force = false;
  let disposed = false,
    curProfile = ANCHORS[profile] ? profile : 'generic';
  let entries = [];
  const handAlpha = { left: 0, right: 0 };
  let lastT = null;
  const timeNow = () => {
    try {
      if (typeof now === 'function') {
        const v = Number(now());
        if (Number.isFinite(v)) return v;
      }
    } catch {
      /* ignore */
    }
    try {
      if (typeof performance !== 'undefined' && performance.now) return performance.now();
    } catch {
      /* ignore */
    }
    return Date.now();
  };

  function labelTexture(text) {
    const H = 96;
    let canvas;
    let ctx = null;
    let W = 512;
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      canvas = document.createElement('canvas');
      try {
        ctx = canvas.getContext('2d');
      } catch {
        ctx = null;
      }
      if (ctx) {
        ctx.font = `650 64px ${FONT.family}`;
        const tw =
          typeof ctx.measureText === 'function'
            ? ctx.measureText(text).width || text.length * 34
            : text.length * 34;
        W = Math.max(192, Math.min(1024, Math.ceil(tw + 64)));
      }
      canvas.width = W;
      canvas.height = H;
    } else {
      canvas = { width: W, height: H };
    }
    if (ctx) {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(10, 12, 17, 0.84)';
      ctx.strokeStyle = 'rgba(150, 165, 200, 0.42)';
      ctx.lineWidth = 4;
      const r = 20;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(4, 4, W - 8, H - 8, r);
      else ctx.rect(4, 4, W - 8, H - 8);
      ctx.fill();
      ctx.stroke();
      ctx.font = `650 64px ${FONT.family}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#eef1f7';
      ctx.fillText(text, W / 2, H / 2 + 2);
    }
    const tex = new THREE.CanvasTexture(canvas);
    if (THREE.SRGBColorSpace !== undefined) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return { tex, aspect: W / H };
  }

  function disposeEntry(e) {
    try {
      if (e.group && e.group.parent) e.group.parent.remove(e.group);
    } catch {
      /* ignore */
    }
    try {
      if (e.sprite && e.sprite.geometry && e.sprite.geometry.dispose) e.sprite.geometry.dispose();
    } catch {
      /* ignore */
    }
    try {
      if (e.sprite && e.sprite.material) {
        if (e.sprite.material.map && e.sprite.material.map.dispose) e.sprite.material.map.dispose();
        if (e.sprite.material.dispose) e.sprite.material.dispose();
      }
    } catch {
      /* ignore */
    }
    try {
      if (e.line && e.line.geometry && e.line.geometry.dispose) e.line.geometry.dispose();
      if (e.line && e.line.material && e.line.material.dispose) e.line.material.dispose();
    } catch {
      /* ignore */
    }
  }

  function build(list) {
    for (const e of entries) disposeEntry(e);
    entries = [];
    for (const it of list) {
      if (!it || !it.logical || !it.hand || !it.text) continue;
      const { tex, aspect } = labelTexture(it.text);
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        opacity: 0,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 20;
      const hM = (Number(CLUES.size) || 0.012) * (96 / 64);
      if (sprite.scale && typeof sprite.scale.set === 'function')
        sprite.scale.set(hM * aspect, hM, 1);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const line = new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({ color: 0xe6e9ef, transparent: true, opacity: 0 }),
      );
      line.renderOrder = 19;
      // the segment is rewritten every frame in world space but three.js computes the bounding sphere once (from the zeroed buffer at the origin):
      // every line was culled as soon as the controller was away from it (left lines gone, none with Show all). Never cull these.
      line.frustumCulled = false;
      sprite.frustumCulled = false;
      const group = new THREE.Group();
      group.add(line);
      group.add(sprite);
      group.visible = false;
      group.frustumCulled = false;
      try {
        root.add(group);
      } catch {
        /* ignore */
      }
      entries.push({
        logical: it.logical,
        hand: it.hand,
        text: it.text,
        group,
        sprite,
        line,
        aspect,
        anchor: anchorFor(it.logical, it.hand, curProfile),
      });
    }
  }

  const api = {
    set(list) {
      if (disposed) return;
      build(Array.isArray(list) ? list : []);
    },
    setForce(on) {
      force = !!on;
    },
    setProfile(p) {
      if (ANCHORS[p] && p !== curProfile) {
        curProfile = p;
        for (const e of entries) e.anchor = anchorFor(e.logical, e.hand, curProfile);
      }
    },
    frame(data) {
      if (disposed) return;
      const d = data && typeof data === 'object' ? data : {};
      const t = timeNow();
      const dt = lastT == null ? 16 : Math.max(0, Math.min(250, t - lastT));
      lastT = t;
      const grips = d.grips && typeof d.grips === 'object' ? d.grips : {};
      const head = d.head || { pos: [0, 1.6, 0], yaw: 0 };
      const poses = {};
      for (const hand of ['left', 'right']) {
        const p = grips[hand];
        const pos = posePos(p);
        const rot = poseRot(p);
        let target = 0;
        if (pos && CLUES.on) {
          if (force || CLUES.show === 'always' || CLUES.show === 1 || CLUES.show === true)
            target = 1;
          else target = looksAt(head, pos, CLUES.lookDeg) ? 1 : 0;
        }
        handAlpha[hand] = fadeStep(handAlpha[hand], target, dt, CLUES.fadeMs);
        poses[hand] = pos ? { pos, rot } : null;
      }
      for (const e of entries) {
        const p = poses[e.hand];
        const alpha = p ? handAlpha[e.hand] : 0;
        const on = !!p && alpha > 0.01;
        e.group.visible = on;
        if (e.sprite.material) e.sprite.material.opacity = alpha;
        if (e.line.material) e.line.material.opacity = alpha;
        if (!p) continue;
        const a = anchorFor(e.logical, e.hand, curProfile); // live: a Clue positions slider moves it while it is dragged
        e.anchor = a;
        const { anchorWorld, labelWorld } = clueGeom(a, p.pos, p.rot, CLUES.offM);
        if (e.sprite.position && typeof e.sprite.position.set === 'function')
          e.sprite.position.set(labelWorld[0], labelWorld[1], labelWorld[2]);
        if (e.line.geometry && e.line.geometry.attributes && e.line.geometry.attributes.position) {
          const arr = e.line.geometry.attributes.position.array;
          arr[0] = anchorWorld[0];
          arr[1] = anchorWorld[1];
          arr[2] = anchorWorld[2];
          arr[3] = labelWorld[0];
          arr[4] = labelWorld[1];
          arr[5] = labelWorld[2];
          e.line.geometry.attributes.position.needsUpdate = true;
        }
        const hM = (Number(CLUES.size) || 0.012) * (96 / 64);
        if (e.sprite.scale && typeof e.sprite.scale.set === 'function')
          e.sprite.scale.set(hM * e.aspect, hM, 1);
      }
    },
    stats() {
      const out = [];
      for (const e of entries) {
        const alpha = handAlpha[e.hand] || 0;
        let line = null; // the drawn leader segment (world space) and whether three.js may cull it
        try {
          const arr = e.line.geometry.attributes.position.array;
          line = Array.from(arr)
            .slice(0, 6)
            .map((v) => Math.round(v * 10000) / 10000);
        } catch {
          line = null;
        }
        out.push({
          logical: e.logical,
          hand: e.hand,
          text: e.text,
          visible: !!(e.group.visible && alpha > 0.01),
          alpha: Math.round(alpha * 1000) / 1000,
          line,
          culled: !!(e.line && e.line.frustumCulled),
        });
      }
      return out;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const e of entries) disposeEntry(e);
      entries = [];
      try {
        if (root.parent) root.parent.remove(root);
      } catch {
        /* ignore */
      }
      try {
        if (typeof root.traverse === 'function')
          root.traverse((n) => {
            if (n.geometry && n.geometry.dispose) n.geometry.dispose();
            if (n.material && n.material.dispose) n.material.dispose();
          });
      } catch {
        /* ignore */
      }
    },
  };
  api.setProfile(profile);
  return api;
}

// FIT_CASES: the label texture has a single centred line that must fit its 1024 px canvas width.
export const FIT_CASES = [
  {
    id: 'clue-label-worst',
    kind: 'chat',
    check() {
      const texts = [
        'Level up',
        'Level down',
        'Back',
        'Hold: talk',
        'Hide',
        'Lock',
        'Undo',
        'Hold: no snap',
        'Menu',
        'Hold: recentre',
      ];
      const bad = [];
      for (const t of texts) {
        const approx = String(t).length * 64 * 0.62 + 64; // 64 px text + 32 px padding each side (generous)
        if (approx > 1024) bad.push('clue label too wide: ' + t);
      }
      return bad;
    },
  },
];

adoptTable('CLUES', CLUES); // the Tuning rows reach this table
