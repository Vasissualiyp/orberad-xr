// Which gamepads Chromium shows the page. The headset has A B X Y and a D-pad but a WebXR input source offers only the
// xr-standard slots (two face buttons per hand: slots 4 and 5), so this reports navigator.getGamepads() next to the sources' own gamepads: if any
// other pad is listed, the missing buttons may be readable there. Pure (the caller hands over the lists); no ids beyond 60 chars, no state.
const s1 = (v, n) =>
  String(v == null ? '' : v)
    .replace(/[^\x20-\x7e]/g, '?')
    .slice(0, n);

const cnt = (v, hi) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(hi, Math.floor(n)) : 0;
};

export function describePad(p) {
  if (!p) return null;
  return {
    id: s1(p.id, 60),
    mapping: s1(p.mapping, 20),
    buttons: cnt(p.buttons && p.buttons.length, 64),
    axes: cnt(p.axes && p.axes.length, 16),
    connected: !!p.connected,
  };
}

export function describeSource(src) {
  if (!src) return null;
  const g = src.gamepad;
  return {
    hand: s1(src.handedness || 'none', 8),
    profiles: src.profiles
      ? Array.from(src.profiles)
          .slice(0, 6)
          .map((p) => s1(p, 60))
      : [],
    mapping: g ? s1(g.mapping, 20) : '',
    buttons: g ? cnt(g.buttons && g.buttons.length, 64) : 0,
  };
}

export function snapshot({ pads = [], sources = [], when = 'session' } = {}) {
  return {
    when: s1(when, 12),
    pads: Array.from(pads || [])
      .filter(Boolean)
      .slice(0, 8)
      .map(describePad),
    sources: Array.from(sources || [])
      .filter(Boolean)
      .slice(0, 4)
      .map(describeSource),
  };
}

export function text(snap) {
  const s = snap || { pads: [], sources: [] };
  const p = s.pads.length
    ? s.pads
        .map(
          (x) =>
            `${x.id || '?'} map=${x.mapping || '-'} ${x.buttons}b ${x.axes}a${x.connected ? '' : ' off'}`,
        )
        .join(' | ')
    : 'none';
  const q = s.sources.length
    ? s.sources
        .map(
          (x) =>
            `${x.hand[0] || '-'} [${x.profiles.join(',')}] map=${x.mapping || '-'} ${x.buttons}b`,
        )
        .join(' | ')
    : 'none';
  return `navigator.getGamepads: ${p}; input sources: ${q}`;
}

// the live lists from the browser (the one place that touches navigator)
export function live(sources) {
  let pads = [];
  try {
    if (typeof navigator !== 'undefined' && navigator.getGamepads)
      pads = Array.from(navigator.getGamepads());
  } catch {
    pads = [];
  }
  return { pads, sources: Array.from(sources || []) };
}
