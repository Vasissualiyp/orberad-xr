import { audit } from './audit.js';
import { STATE_WORD, alpha, fitLine, stateTone } from './text.js';
import * as theme from './theme.js';
import { layout } from './ui.js';

export const TAG = { w: 0.42, h: 0.1 };

const ORB_R = 52,
  ORB_X = 28;

export function tagSpec(
  a,
  measure,
  { W = theme.LW, H = Math.round((theme.LW * TAG.h) / TAG.w) } = {},
) {
  const kind = 'tag',
    m = typeof measure === 'function' ? measure : (t, sz) => String(t).length * sz * 0.55;
  const hf = theme.font(kind, 'heading'),
    mf = theme.font(kind, 'meta');
  const x0 = ORB_X + 2 * ORB_R + 20,
    right = W - theme.PAD,
    fullW = right - x0;
  const name = String((a && (a.name || a.sid || a.id)) || ''),
    state = String((a && (STATE_WORD[a.state] || a.state)) || '');
  const tone = stateTone(a && a.state);
  // the state pill sits at the right end of the first row at the smallest legible size: the name gives way to it, never the word
  const psz = mf.min,
    ph = Math.round(psz * 1.45),
    dot = Math.round(ph * 0.28),
    padL = Math.round(ph * 0.34);
  const pw = state
    ? Math.ceil(m(state, psz, 650, 'sans')) + padL + dot + 12 + Math.round(ph * 0.4)
    : 0;
  const name1 = fitLine(name, {
    maxW: Math.max(psz * 2, fullW - (pw ? pw + 16 : 0)),
    size: hf.size,
    min: hf.min,
    weight: 650,
    measure: m,
  });
  const sub =
    a && a.title
      ? fitLine(String(a.title).replace(/\s+/g, ' ').slice(0, 80), {
          maxW: fullW,
          size: mf.size,
          min: mf.min,
          weight: 500,
          measure: m,
        })
      : null;
  const r1 = Math.max(Math.round(name1.size * theme.LINE), pw ? ph : 0),
    r2 = sub && sub.text ? Math.round(sub.size * theme.LINE) : 0;
  const top = Math.max(4, Math.round((H - r1 - r2) / 2));
  const rows = [
    {
      y: top + Math.round(r1 / 2 + name1.size * 0.35),
      kind: 'title',
      text: name,
      size: name1.size,
      min: hf.min,
      weight: 650,
      x: x0,
      w: Math.max(psz * 2, fullW - (pw ? pw + 16 : 0)),
      colour: theme.C.text,
      data: true,
    },
  ];
  const rects = [];
  if (pw) {
    const px = right - pw,
      py = top + Math.round((r1 - ph) / 2);
    rects.push({
      id: 'tag-pill',
      x: px,
      y: py,
      w: pw,
      h: ph,
      fill: alpha(tone, 0.18),
      stroke: alpha(tone, 0.5),
      r: ph / 2,
    });
    rects.push({
      id: 'tag-dot',
      x: px + padL,
      y: py + Math.round((ph - dot) / 2),
      w: dot,
      h: dot,
      fill: tone,
      r: dot / 2,
    });
    rows.push({
      y: py + Math.round(ph * 0.5 + psz * 0.35),
      kind: 'muted',
      text: state,
      size: psz,
      min: psz,
      weight: 650,
      x: px + padL + dot + 12,
      w: pw - padL - dot - 12,
      colour: tone,
      data: false,
    });
  }
  if (sub && sub.text)
    rows.push({
      y: top + r1 + Math.round(r2 / 2 + sub.size * 0.35),
      kind: 'muted',
      text: sub.text,
      size: sub.size,
      min: mf.min,
      weight: 500,
      x: x0,
      w: fullW,
      colour: theme.C.textDim,
      data: true,
    });
  const badge = {
    colour: (a && a.hostColour) || '#8b93a3',
    kind: (a && a.kind) || 'claude',
    state: (a && a.state) || 'idle',
  };
  return {
    variant: 'toast',
    kind,
    rows,
    rects,
    orbs: [{ id: 'tag-orb', cx: ORB_X + ORB_R, cy: Math.round(H / 2), r: ORB_R, badge }],
    buttons: [],
    noDraft: true,
  };
}

// the tag's worst cases (a 64-char agent name, the longest state word, an 80-char title) through layout + audit
const tagProblems = (a, measure) => {
  const W = theme.LW,
    H = Math.round((W * TAG.h) / TAG.w);
  return audit(layout(tagSpec(a, measure), { W, H, kind: 'tag', measure }), { W, H, kind: 'tag' });
};

const LONG_STATE = Object.values(STATE_WORD).reduce(
  (x, y) => (String(y).length > x.length ? String(y) : x),
  '',
);

export const FIT_CASES = [
  {
    id: 'tag-short',
    kind: 'tag',
    check: (measure) =>
      tagProblems(
        { name: 'bear', state: 'working', title: 'Fix the build', kind: 'claude' },
        measure,
      ),
  },
  {
    id: 'tag-long-name',
    kind: 'tag',
    check: (measure) =>
      tagProblems(
        {
          name: 'Wmwmwmwm-'.repeat(8).slice(0, 64),
          state: 'working',
          title: 'x'.repeat(80),
          kind: 'opencode',
        },
        measure,
      ),
  },
  {
    id: 'tag-longest-state',
    kind: 'tag',
    check: (measure) =>
      tagProblems(
        {
          name: 'Wmwmwmwm-Wmwmwmwm-Wmwmwmwm',
          state: LONG_STATE,
          title:
            'The quick brown fox jumps over the lazy dog while the agents wait for a permission answer, again',
        },
        measure,
      ),
  },
  {
    id: 'tag-no-title',
    kind: 'tag',
    check: (measure) => tagProblems({ name: 'bear', state: LONG_STATE }, measure),
  },
];
