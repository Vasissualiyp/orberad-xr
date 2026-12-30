import { looksMd, mdRows } from './md.js';

export const FONT = {
  // the web UI's own body and mono font stacks; 1 web px ~ 2 logical units on a panel
  family: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", sans-serif',
  mono: 'ui-monospace, "SF Mono", "JetBrains Mono", "Cascadia Code", Menlo, Consolas, "DejaVu Sans Mono", monospace',
  title: 38,
  body: 32,
  small: 24,
  line: 1.3,
  pad: 28, // logical units; a chat is 0.9 m wide for 1024 of them: body = 2.8 cm em
  weight: 500, // body text weight on a dark panel (contrast); headers 700, buttons 550 like .btn
};

// The dark theme tokens of the web UI these panels came from, so they speak its visual language (tests/js/text.test.mjs checks them).
export const TOK = {
  bg: '#0a0c11',
  bg2: '#0d1017',
  panel: '#11141c',
  card: '#151922',
  card2: '#1c212c',
  raise: '#232938',
  code: '#0b0e14',
  user: '#1a2540',
  line: 'rgba(150, 165, 200, .12)',
  line2: 'rgba(150, 165, 200, .24)',
  text: '#e9ecf3',
  muted: '#8f98ab',
  accent: '#7c9cff',
  accent2: '#a68bfa',
  accentInk: '#0a0f22',
  red: '#ff6b7a',
  amber: '#f5b454',
  green: '#4fd68f',
  blue: '#6aa8ff',
  purple: '#b794f6',
  grey: '#7d8698',
  cyan: '#5fd4e8',
  hover: 'rgba(150, 165, 200, .08)',
  press: 'rgba(150, 165, 200, .15)',
  r1: 8,
  r2: 12,
  r3: 16,
  r4: 22,
};

const hex2 = (h) => {
  const s = String(h).replace('#', '');
  const f =
    s.length === 3
      ? s
          .split('')
          .map((c) => c + c)
          .join('')
      : s.slice(0, 6);
  const n = parseInt(f, 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [128, 128, 128];
};

// color-mix(in srgb, a t, b): the share t of colour a over colour b, as #rrggbb
export function mix(a, b, t) {
  const x = hex2(a),
    y = hex2(b),
    k = Math.max(0, Math.min(1, Number(t) || 0));
  return (
    '#' +
    x
      .map((v, i) =>
        Math.round(v * k + y[i] * (1 - k))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

export function alpha(c, a) {
  const [r, g, b] = hex2(c);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, Number(a) || 0))})`;
}

// The graph's state tones and the chat view's tool accents.
const STATE_TONE = {
  working: 'blue',
  background: 'cyan',
  needs_permission: 'red',
  waiting_input: 'amber',
  done: 'green',
  error: 'red',
  limited: 'purple',
  idle: 'grey',
  dead: 'grey',
  stale: 'grey',
};

export function stateTone(state) {
  return TOK[STATE_TONE[state] || 'grey'];
}

const TOOL_KIND = [
  [/^(bash|shell|exec|run|terminal|command)/i, 'green'],
  [/^(read|view|cat|open)/i, 'blue'],
  [/^(edit|write|multiedit|patch|apply)/i, 'amber'],
  [/^(grep|glob|search|find|ls|list)/i, 'cyan'],
  [/^(todo)/i, 'purple'],
  [/^(task|agent)/i, 'accent'],
  [/^(web|fetch)/i, 'cyan'],
  [/^mcp/i, 'purple'],
];

export function toolTone(name) {
  const n = String(name == null ? '' : name);
  for (const [re, k] of TOOL_KIND) if (re.test(n)) return TOK[k];
  return TOK.line2;
}

const MARKER_TONE = {
  permission: 'red',
  permission_pending: 'red',
  ask: 'amber',
  question: 'amber',
  limit: 'purple',
  error: 'red',
  background: 'cyan',
};

export function markerTone(label) {
  return TOK[MARKER_TONE[String(label || '').toLowerCase()] || 'muted'];
}

export const STATE_WORD = {
  needs_permission: 'needs you',
  waiting_input: 'asks you',
  working: 'working',
  background: 'waiting',
  done: 'done',
  idle: 'idle',
  limited: 'limited',
  error: 'error',
  dead: 'dead',
  stale: 'stale',
};

// The words cut from a host name on labels (the settings host_prefixes and host_suffixes); empty: names are shown whole.
export const HOST_TRIM = { prefixes: [], suffixes: [] };

const trimWords = (list) =>
  (Array.isArray(list) ? list : [])
    .filter((w) => typeof w === 'string' && w.length > 0 && w.length <= 32)
    .slice(0, 8);

// takes {prefixes, suffixes} or the listing's `settings` ({host_prefixes, host_suffixes})
export function setHostTrim(s) {
  HOST_TRIM.prefixes = trimWords(s && (s.prefixes || s.host_prefixes));
  HOST_TRIM.suffixes = trimWords(s && (s.suffixes || s.host_suffixes));
}

export function hostShort(n) {
  const s = String(n == null ? '' : n);
  const head = HOST_TRIM.prefixes.find((w) => s.startsWith(w));
  const rest = head ? s.slice(head.length) : s;
  const tail = HOST_TRIM.suffixes.find((w) => rest.endsWith(w));
  return (tail ? rest.slice(0, -tail.length) : rest) || s;
}

const measureFn = (m) => (typeof m === 'function' ? m : (s) => String(s).length * FONT.body * 0.55);

export function wrap(text, maxW, measure) {
  const measureText = measureFn(measure);
  const s = String(text == null ? '' : text);
  const out = [];
  for (const para of s.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push('');
      continue;
    }
    let cur = '';
    const flush = () => {
      if (cur !== '') {
        out.push(cur);
        cur = '';
      }
    };
    for (const raw of words) {
      const word = raw;
      if (cur === '') {
        if (measureText(word) <= maxW) {
          cur = word;
        } else {
          let chunk = '';
          for (const ch of word) {
            if (chunk === '') {
              chunk = ch;
              continue;
            }
            if (measureText(chunk + ch) <= maxW) chunk += ch;
            else {
              out.push(chunk);
              chunk = ch;
            }
          }
          cur = chunk;
        }
      } else {
        const cand = cur + ' ' + word;
        if (measureText(cand) <= maxW) {
          cur = cand;
        } else {
          flush();
          if (measureText(word) <= maxW) {
            cur = word;
          } else {
            let chunk = '';
            for (const ch of word) {
              if (chunk === '') {
                chunk = ch;
                continue;
              }
              if (measureText(chunk + ch) <= maxW) chunk += ch;
              else {
                out.push(chunk);
                chunk = ch;
              }
            }
            cur = chunk;
          }
        }
      }
    }
    flush();
  }
  return out.length ? out : [''];
}

export function clip(lines, max) {
  const arr = Array.isArray(lines) ? lines : [];
  const n = Math.max(0, Math.floor(Number(max) || 0));
  if (arr.length <= n) return { lines: arr.slice(), more: false };
  if (n === 0) return { lines: [], more: arr.length > 0 };
  const out = arr.slice(0, n);
  out[n - 1] = String(out[n - 1]) + '…';
  return { lines: out, more: true };
}

function clipText(text, n) {
  const s = String(text == null ? '' : text);
  return s.length > n ? s.slice(0, n) : s;
}

function turnText(turn, key) {
  let text = String(turn[key] == null ? '' : turn[key]);
  if (text.length > 4000) text = '… ' + text.slice(-4000);
  if (turn.text_truncated) text += ' …';
  return text;
}

export function turnLines(turn) {
  if (!turn || typeof turn !== 'object') return [];
  if (turn.marker != null && turn.marker !== '') {
    // like the web's .turn.marker: an upper-case label (permission, limit, compact ...) and the event's own text
    const label = String(turn.marker);
    const text = turnText(turn, 'text');
    return [{ kind: 'marker', label, text: text || label }];
  }
  const out = [];
  if (turn.role === 'user') {
    out.push({ kind: 'user', text: turnText(turn, 'text') });
    return out;
  }
  if (turn.role === 'assistant') {
    const text = turnText(turn, 'text');
    if (text) out.push({ kind: 'assistant', text });
    for (const tool of Array.isArray(turn.tools) ? turn.tools : []) {
      if (!tool) continue;
      // the web's tool card head shows the summary alone (`$ ls build`, `Read src/a.py:1-40`); the name picks the accent colour
      const name = String(tool.name == null ? '' : tool.name);
      const sum = String(tool.summary == null ? '' : tool.summary);
      out.push({ kind: 'tool', tool: name, text: clipText(sum || name, 120) });
    }
  }
  return out;
}

// The whole transcript laid out top-down for the scrolling layer: rows with y = baseline from the content's top and the
// content height. `cache` (a WeakMap) keeps each turn's wrapped rows by width, so a redraw that does not change the turns wraps
// nothing (a voice stall came from every draw re-wrapping 80 turns with measureText).
// user and assistant text that looks like markdown is laid out in styled runs (md.js mdRows; rows carry `md`, their own
// baseline `asc` and height `adv`); `measureStyled(text, size, weight, family)` measures a run in its own font (an estimate without it).
export function chatLayout(turns, { width, measure, cache = null, measureStyled = null }) {
  const measureText = measureFn(measure);
  const styled =
    typeof measureStyled === 'function'
      ? measureStyled
      : (t, size, weight, family) =>
          ((measureText(t) * size) / FONT.body) *
          (family === 'mono' ? 1.1 : 1) *
          (weight >= 700 ? 1.05 : 1);
  const lineH = FONT.body * FONT.line;
  const gap = 0.5 * lineH;
  const rows = [];
  let y = 0,
    bi = 0;
  for (const turn of Array.isArray(turns) ? turns : []) {
    let block = null;
    const hit = cache && turn && typeof turn === 'object' ? cache.get(turn) : null;
    if (hit && hit.w === width) block = hit.rows;
    else if (hit && hit.w2 === width) {
      block = hit.rows2;
      if (cache) cache.set(turn, { w: hit.w2, rows: hit.rows2, w2: hit.w, rows2: hit.rows }); // promote the two most recent widths
    } else {
      block = [];
      for (const line of turnLines(turn)) {
        const indent =
          line.kind === 'user' ? 40 + 52 : line.kind === 'tool' || line.kind === 'marker' ? 48 : 0;
        const maxW = Math.max(1, width - 2 * FONT.pad - indent);
        if ((line.kind === 'assistant' || line.kind === 'user') && looksMd(line.text)) {
          for (const r of mdRows(line.text, { width: maxW, measure: styled }))
            block.push({ kind: line.kind, text: r.text, md: r.md });
          continue;
        }
        let first = true;
        for (const text of wrap(line.text, maxW, measureText)) {
          const row = { kind: line.kind, text };
          if (line.tool !== undefined) row.tool = line.tool;
          if (line.label !== undefined && first) row.label = line.label;
          block.push(row);
          first = false;
        }
      }
      if (cache && turn && typeof turn === 'object') {
        cache.set(
          turn,
          hit
            ? { w: width, rows: block, w2: hit.w, rows2: hit.rows }
            : { w: width, rows: block, w2: undefined, rows2: undefined },
        );
      }
    }
    if (!block.length) continue;
    if (bi > 0) y += gap;
    for (const r of block) {
      rows.push({ ...r, y: y + (r.md ? r.md.asc : FONT.body), b: bi });
      y += r.md ? r.md.adv : lineH;
    }
    bi++;
  }
  return { rows, contentH: y };
}

export function promptView(card, brief) {
  const empty = { kind: null, text: '', options: [], expectSince: null, multi: false };
  if (!card) return empty;
  const kind =
    card.state === 'needs_permission'
      ? 'permission'
      : card.state === 'waiting_input'
        ? 'question'
        : null;
  if (!kind) return empty;
  const bo = brief && typeof brief === 'object' ? brief.blocked_on : null;
  if (!bo || typeof bo !== 'object') return empty;
  const text = bo.full || bo.text || (brief && brief.now) || '';
  const options = (Array.isArray(bo.options) ? bo.options : []).map((o) => ({
    n: String(o && o.n != null ? o.n : ''),
    label: String(o && o.label != null ? o.label : ''),
  }));
  return {
    kind,
    text: String(text),
    options,
    expectSince: bo.expect_since == null ? null : bo.expect_since,
    multi: !!bo.multi,
  };
}

export function shortOption(label, n = 60) {
  const first = String(label == null ? '' : label).split(/\r?\n/)[0];
  if (first.length <= n) return first;
  return first.slice(0, Math.max(0, n - 1)) + '…';
}

export function cardText(agent) {
  const a = agent || {};
  return {
    title: String(a.name || a.sid || ''),
    sub: String(a.kind == null ? '' : a.kind) + ' · ' + hostShort(a.host),
    state: STATE_WORD[a.state] || STATE_WORD.idle,
  };
}

export function packLabels(sizes, W = 2048, H = 2048) {
  const list = Array.isArray(sizes) ? sizes : [];
  const out = [];
  const GUT = 2;
  let x = 0,
    y = 0,
    shelfH = 0;
  for (const sz of list) {
    const w = Number(sz && sz.w),
      h = Number(sz && sz.h);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 0 || h < 0 || w > W || h > H) {
      out.push(null);
      continue;
    }
    if (x > 0 && x + w > W) {
      x = 0;
      y += shelfH + GUT;
      shelfH = 0;
    }
    if (x + w > W || y + h > H) {
      out.push(null);
      continue;
    }
    out.push({ x, y, w, h });
    x += w + GUT;
    if (h > shelfH) shelfH = h;
  }
  return out;
}

// The graph's harness symbols (graphvis.SYMBOLS, a 24-unit box), the same data kept here so the headset page does not load the graph's vocabulary
// for three glyphs; tests/js/text.test.mjs checks them against a copy of the graph's table.
const ray = (a, r0, r1) => {
  const c = Math.cos(a),
    s = Math.sin(a);
  return `M${(c * r0).toFixed(2)} ${(s * r0).toFixed(2)}L${(c * r1).toFixed(2)} ${(s * r1).toFixed(2)}`;
};

export const SYMBOLS = {
  claude: {
    strokes: Array.from({ length: 12 }, (_, i) =>
      ray((i * Math.PI) / 6 - Math.PI / 2, 2.6, i % 2 ? 7.4 : 10.4),
    ).join(''),
    dot: 2.2,
    width: 2.3,
  },
  codex: { ellipses: [0, 60, 120].map((a) => ({ rx: 3.6, ry: 9.4, a })), dot: 1.6, width: 1.7 },
  opencode: {
    strokes: 'M-3.5 -7.5L-9.5 0L-3.5 7.5M3.5 -7.5L9.5 0L3.5 7.5',
    bar: { x: -1.2, y: -5, w: 2.4, h: 10 },
    width: 2.4,
  },
};

export const symbolOf = (kind) => (SYMBOLS[kind] ? kind : 'claude');

// ---- measure-and-fit (pure) ---------------------------------------------------------------------------
// `measure` is (text, size, weight, family) => width in layout units: the panel canvas's measureText at runtime, glyphMeasure(table) in
// node tests and the server-free audit.
const mw = (measure, text, size, weight, family) => {
  const w =
    typeof measure === 'function'
      ? Number(measure(text, size, weight, family))
      : text.length * size * 0.55;
  return Number.isFinite(w) ? w : 0;
};

const cpArr = (s) => Array.from(String(s));

// the longest cut of `text` (end: "abc…", middle: "ab…yz") whose width at `size` is <= maxW
function cutTo(text, maxW, m, mode) {
  const cps = cpArr(text);
  const at = (n) => {
    if (mode === 'middle') {
      const head = Math.ceil(n / 2),
        tail = n - head;
      return (
        cps.slice(0, head).join('') + '…' + (tail > 0 ? cps.slice(cps.length - tail).join('') : '')
      );
    }
    return cps.slice(0, n).join('') + '…';
  };
  let lo = 0,
    hi = cps.length - 1; // largest n with at(n) fitting; n = 0 is the bare ellipsis
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (m(at(mid)) <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return at(lo);
}

// One line. Shrinks in 2-unit steps from `size` to `min`; then cuts with "…" (mode 'end') or in the middle (mode 'middle', for paths and ids).
export function fitLine(
  text,
  { maxW, size, min = size, weight = 500, family = 'sans', measure, mode = 'end' } = {},
) {
  const s = String(text == null ? '' : text).replace(/[\r\n]+/g, ' ');
  const lo = Math.max(1, Math.min(min, size));
  let cur = size;
  const w0 = mw(measure, s, cur, weight, family);
  if (w0 <= maxW) return { text: s, size: cur, cut: false, shrunk: false, width: w0 };
  for (cur = size - 2; cur >= lo; cur -= 2) {
    const w = mw(measure, s, cur, weight, family);
    if (w <= maxW) return { text: s, size: cur, cut: false, shrunk: true, width: w };
  }
  const fin = Math.min(size, lo);
  if (s === '') return { text: s, size: fin, cut: false, shrunk: fin < size, width: 0 };
  const shown = cutTo(
    s,
    maxW,
    (t) => mw(measure, t, fin, weight, family),
    mode === 'middle' ? 'middle' : 'end',
  );
  return {
    text: shown,
    size: fin,
    cut: true,
    shrunk: fin < size,
    width: mw(measure, shown, fin, weight, family),
  };
}

// A paragraph in a box: wrap at `size`; when the lines exceed maxLines or h, shrink (2-unit steps) down to `min` and re-wrap; still too
// long -> keep the first lines and end the last with "…" (cut: true).
export function fitBlock(
  text,
  {
    w,
    h = Infinity,
    size,
    min = size,
    line = 1.3,
    maxLines = Infinity,
    weight = 500,
    family = 'sans',
    measure,
  } = {},
) {
  const s = String(text == null ? '' : text);
  const lo = Math.max(1, Math.min(min, size));
  const lay = (sz) => {
    const lh = Math.round(sz * line);
    const lines = s.trim() === '' ? [] : wrap(s, w, (t) => mw(measure, t, sz, weight, family));
    const room = Math.max(
      1,
      Math.min(maxLines, Number.isFinite(h) ? Math.floor(h / lh) : Infinity),
    );
    return { lines, lh, room };
  };
  let sz = size,
    L = lay(sz);
  while (L.lines.length > L.room && sz - 2 >= lo) {
    sz -= 2;
    L = lay(sz);
  }
  if (L.lines.length <= L.room)
    return { lines: L.lines, size: sz, lineH: L.lh, cut: false, height: L.lines.length * L.lh };
  const kept = L.lines.slice(0, L.room);
  const last = kept[kept.length - 1];
  const m = (t) => mw(measure, t, sz, weight, family);
  kept[kept.length - 1] = m(last + '…') <= w ? last + '…' : cutTo(last, w, m, 'end');
  return { lines: kept, size: sz, lineH: L.lh, cut: true, height: kept.length * L.lh };
}

// Measure from a table of glyph advances (tests/js/fixtures/xrglyphs.json, made by scripts/glyph_widths.py in the real Chromium):
// {sans: {500: {char: advance at 100 px}, ...}, mono: {...}}. An unknown char counts as the widest of its table; `safety` covers kerning
// and font differences on the headset (the runtime always uses real measures).
export function glyphMeasure(table, { safety = 1.04 } = {}) {
  const fams = {};
  const pick = (family, weight) => {
    const key = family === 'mono' ? 'mono' : 'sans';
    const f =
      fams[key] ||
      (fams[key] = (() => {
        const byW = (table && table[key]) || {};
        const out = Object.keys(byW)
          .map(Number)
          .filter(Number.isFinite)
          .sort((a, b) => a - b)
          .map((wt) => {
            const adv = byW[wt] || {};
            return { wt, adv, max: Math.max(0, ...Object.values(adv).map(Number)) };
          });
        return out;
      })());
    if (!f.length) return null;
    let best = f[0];
    for (const e of f) if (Math.abs(e.wt - weight) < Math.abs(best.wt - weight)) best = e;
    return best;
  };
  return (text, size, weight = 500, family = 'sans') => {
    const t = pick(family, Number(weight) || 500);
    const s = String(text == null ? '' : text);
    if (!t) return s.length * size * 0.55 * safety;
    let sum = 0;
    for (const ch of s) {
      const a = t.adv[ch];
      sum += a == null ? t.max : a;
    }
    return ((sum * size) / 100) * safety;
  };
}
