// Markdown in the headset chats. Pure parser + styled-run layout (no DOM: node-tested in tests/js/md.test.mjs) and one
// canvas painter for a laid-out row (`paintRow`, called by panel.js's transcript painter). text.js chatLayout uses `mdRows` for the text of
// user and assistant turns that look like markdown (`looksMd`); plain text keeps the old wrap exactly. The rows are cached per turn and
// width by chatLayout, so nothing is parsed or measured per frame.
//
// Blocks: # headings, - * + bullets and 1. 2) numbered lists (hanging indent, nested by leading spaces), > quotes, ``` fenced code
// (monospace, sunken background, long lines broken by characters with the indentation kept), --- rules, blank lines.
// Inline: **bold** __bold__, *italic* _italic_, `code` (monospace, tinted box), ~~strike~~, [links](url), <url> and bare http(s) URLs
// (underlined accent text, not clickable), backslash escapes.

export const MD = {
  body: 32,
  code: 26,
  line: 1.3,
  h: [0, 42, 38, 35, 34, 33, 32], // heading sizes by level
  hWeight: [0, 800, 760, 720, 700, 700, 700],
  weight: 500,
  bold: 750,
  listIndent: 34,
  quoteIndent: 30,
  codeInset: 18,
  blankK: 0.6,
  hrK: 0.8,
};

const MD_HINT =
  /(\*\*|__|~~|`|\[[^\]]*\]\(|<https?:|^\s{0,3}#{1,6}\s|^\s{0,3}>|^\s*([-*+]|\d{1,3}[.)])\s+\S|^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$|(^|[\s(])[*_][^\s*_][^\n]*[*_])/m;

export const looksMd = (text) => MD_HINT.test(String(text == null ? '' : text));

// ---- inline -------------------------------------------------------------------------------------------------------------------------
const URL_RE = /^https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"]/;

const isWord = (c) => !!c && /[\p{L}\p{N}]/u.test(c);

const same = (a, b) =>
  !!a.b === !!b.b && !!a.i === !!b.i && !!a.c === !!b.c && !!a.x === !!b.x && !!a.a === !!b.a;

// text -> [{s, b, i, c, x, a}] (b bold, i italic, c code, x strike, a link)
export function inline(text, base = {}) {
  const s = String(text == null ? '' : text);
  const out = [];
  const st = { b: !!base.b, i: !!base.i, x: !!base.x, a: !!base.a };
  let buf = '';
  const push = (str, extra = {}) => {
    if (!str) return;
    const r = { s: str, b: st.b, i: st.i, c: false, x: st.x, a: st.a, ...extra };
    const last = out[out.length - 1];
    if (last && same(last, r)) last.s += str;
    else out.push(r);
  };
  const flush = () => {
    push(buf);
    buf = '';
  };
  // a closing delimiter `d` exists after position j (outside code spans)
  const closes = (d, j) => {
    let k = j;
    while (k < s.length) {
      if (s[k] === '\\') {
        k += 2;
        continue;
      }
      if (s[k] === '`') {
        const e = s.indexOf('`', k + 1);
        if (e < 0) return false;
        k = e + 1;
        continue;
      }
      if (s.startsWith(d, k) && s[k - 1] !== ' ' && (d.length > 1 || s[k + 1] !== d)) return true;
      k++;
    }
    return false;
  };
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length && /[\\`*_~[\]()#>+\-.!|<]/.test(s[i + 1])) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (ch === '`') {
      let n = 1;
      while (s[i + n] === '`') n++;
      const fence = '`'.repeat(n),
        e = s.indexOf(fence, i + n);
      if (e > i) {
        flush();
        let code = s.slice(i + n, e);
        if (code.length > 2 && code[0] === ' ' && code[code.length - 1] === ' ')
          code = code.slice(1, -1);
        push(code, { c: true, b: false, i: false });
        i = e + n;
        continue;
      }
      buf += fence;
      i += n;
      continue;
    }
    if (ch === '[') {
      const m = /^\[([^\]\n]*)\]\(([^)\s]*)(?:\s+"[^"]*")?\)/.exec(s.slice(i));
      if (m) {
        flush();
        for (const r of inline(m[1] || m[2], { ...st, a: true })) push(r.s, { ...r });
        i += m[0].length;
        continue;
      }
    }
    if (ch === '<') {
      const m = /^<(https?:\/\/[^\s>]+)>/.exec(s.slice(i));
      if (m) {
        flush();
        push(m[1], { a: true });
        i += m[0].length;
        continue;
      }
    }
    if (ch === 'h' && !isWord(s[i - 1])) {
      const m = URL_RE.exec(s.slice(i));
      if (m) {
        flush();
        push(m[0], { a: true });
        i += m[0].length;
        continue;
      }
    }
    if ((ch === '*' || ch === '_') && s[i + 1] === ch) {
      const d = ch + ch,
        open = !st.b;
      const okOpen =
        open &&
        s[i + 2] &&
        s[i + 2] !== ' ' &&
        (ch === '*' || !isWord(s[i - 1])) &&
        closes(d, i + 3);
      const okClose = !open && s[i - 1] !== ' ' && (ch === '*' || !isWord(s[i + 2]));
      if (okOpen || okClose) {
        flush();
        st.b = open;
        i += 2;
        continue;
      }
      buf += d;
      i += 2;
      continue;
    }
    if (ch === '~' && s[i + 1] === '~') {
      const open = !st.x;
      if (
        (open && s[i + 2] && s[i + 2] !== ' ' && closes('~~', i + 3)) ||
        (!open && s[i - 1] !== ' ')
      ) {
        flush();
        st.x = open;
        i += 2;
        continue;
      }
      buf += '~~';
      i += 2;
      continue;
    }
    if (ch === '*' || ch === '_') {
      const open = !st.i;
      // no emphasis inside a word (2*3*4, snake_case): the opener follows no letter/digit, the closer is followed by none
      const okOpen = open && s[i + 1] && s[i + 1] !== ' ' && !isWord(s[i - 1]) && closes(ch, i + 2);
      const okClose = !open && s[i - 1] !== ' ' && !isWord(s[i + 1]);
      if (okOpen || okClose) {
        flush();
        st.i = open;
        i += 1;
        continue;
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

export const plainOf = (runs) => (runs || []).map((r) => r.s).join('');

// ---- blocks -------------------------------------------------------------------------------------------------------------------------
// text -> [{t: 'p'|'h'|'li'|'quote'|'code'|'hr'|'blank', ...}]
export function parse(text) {
  const lines = String(text == null ? '' : text)
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .split('\n');
  const out = [];
  for (let k = 0; k < lines.length; k++) {
    const ln = lines[k];
    const fence = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/.exec(ln);
    if (fence) {
      const close = fence[1][0],
        n = fence[1].length,
        body = [];
      let j = k + 1;
      for (; j < lines.length; j++) {
        const c = new RegExp('^\\s{0,3}\\' + close + '{' + n + ',}\\s*$');
        if (c.test(lines[j])) break;
        body.push(lines[j]);
      }
      out.push({ t: 'code', lang: fence[2] || '', lines: body });
      k = j;
      continue;
    }
    if (!ln.trim()) {
      out.push({ t: 'blank' });
      continue;
    }
    if (/^\s{0,3}(-\s*){3,}$|^\s{0,3}(\*\s*){3,}$|^\s{0,3}(_\s*){3,}$/.test(ln)) {
      out.push({ t: 'hr' });
      continue;
    }
    let m = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(ln);
    if (m) {
      out.push({ t: 'h', level: m[1].length, runs: inline(m[2]) });
      continue;
    }
    m = /^\s{0,3}>\s?(.*)$/.exec(ln);
    if (m) {
      out.push({ t: 'quote', runs: inline(m[1]) });
      continue;
    }
    m = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(ln);
    if (m) {
      const num = /\d/.test(m[2]);
      const task = !num && /^\[([ xX])\]\s+/.exec(m[3]);
      const body = task ? m[3].slice(task[0].length) : m[3];
      const marker = task ? (task[1] === ' ' ? '☐' : '☑') : num ? m[2].replace(')', '.') : '•';
      out.push({
        t: 'li',
        depth: Math.min(4, Math.floor(m[1].length / 2)),
        marker,
        num,
        runs: inline(body),
      });
      continue;
    }
    out.push({ t: 'p', runs: inline(ln) });
  }
  return out;
}

// ---- layout -------------------------------------------------------------------------------------------------------------------------
// the font of a run: {size, weight, family 'sans'|'mono', italic}
export function styleOf(r, base = {}) {
  const size = r.c
    ? Math.round(((base.size || MD.body) * MD.code) / MD.body)
    : base.size || MD.body;
  return {
    size,
    weight: r.c ? 500 : r.b ? Math.max(MD.bold, base.weight || 0) : base.weight || MD.weight,
    family: r.c || base.mono ? 'mono' : 'sans',
    italic: !!r.i && !r.c,
  };
}

const estimate = (text, size, weight, family) =>
  String(text).length * size * (family === 'mono' ? 0.6 : 0.55) * (weight >= 700 ? 1.05 : 1);

const mfn = (m) =>
  typeof m === 'function'
    ? (t, f) => {
        const v = Number(m(t, f.size, f.weight, f.family));
        return Number.isFinite(v) ? v : estimate(t, f.size, f.weight, f.family);
      }
    : (t, f) => estimate(t, f.size, f.weight, f.family);

// runs -> lines of pieces [{s, x, w, st: run flags, f: font}] that fit `maxW` (wrap by words across style runs; a word longer than the
// line breaks by characters)
export function wrapRuns(runs, maxW, measure, base = {}) {
  const m = mfn(measure);
  // atoms: whitespace-free sequences of pieces, each with the space before it
  const atoms = [];
  let cur = null,
    gap = null;
  for (const r of runs || []) {
    const f = styleOf(r, base);
    for (const part of r.s.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        if (cur) {
          atoms.push(cur);
          cur = null;
        }
        gap = { r, f };
        continue;
      }
      if (!cur) {
        cur = { pieces: [], gap };
        gap = null;
      }
      cur.pieces.push({ s: part, r, f });
    }
  }
  if (cur) atoms.push(cur);
  const lines = [];
  let line = [],
    x = 0;
  const end = () => {
    lines.push(line);
    line = [];
    x = 0;
  };
  const widthOf = (p) => m(p.s, p.f);
  const place = (p) => {
    const w = widthOf(p);
    line.push({ s: p.s, x, w, st: p.r, f: p.f });
    x += w;
  };
  for (const a of atoms) {
    const aw = a.pieces.reduce((t, p) => t + widthOf(p), 0);
    const sw = line.length && a.gap ? m(' ', a.gap.f) : line.length ? 0 : 0;
    if (line.length && x + sw + aw > maxW) end();
    if (line.length && a.gap) {
      const p = { s: ' ', r: a.gap.r, f: a.gap.f };
      place(p);
    }
    if (aw <= maxW - x) {
      for (const p of a.pieces) place(p);
      continue;
    }
    // too long for a line of its own: break by characters
    for (const p of a.pieces) {
      let chunk = '';
      for (const ch of p.s) {
        const w = m(chunk + ch, p.f);
        if (x + w > maxW && (chunk || line.length)) {
          if (chunk) place({ s: chunk, r: p.r, f: p.f });
          end();
          chunk = ch;
        } else chunk += ch;
      }
      if (chunk) place({ s: chunk, r: p.r, f: p.f });
    }
  }
  if (line.length || !lines.length) lines.push(line);
  return lines.map(merge);
}

// adjacent pieces of one style become one draw call
function merge(line) {
  const out = [];
  for (const p of line) {
    const last = out[out.length - 1];
    if (
      last &&
      same(last.st, p.st) &&
      last.f.size === p.f.size &&
      last.f.weight === p.f.weight &&
      last.f.family === p.f.family &&
      last.f.italic === p.f.italic
    ) {
      last.s += p.s;
      last.w = p.x + p.w - last.x;
    } else out.push({ ...p });
  }
  // a trailing space draws nothing
  if (out.length && /^\s+$/.test(out[out.length - 1].s)) out.pop();
  return out;
}

// a code line broken by characters (no word wrap: what the code says stays where it is); continuation lines keep the indentation
function wrapCode(line, maxW, m, f) {
  const s = line.replace(/\s+$/, '');
  if (!s) return [''];
  if (m(s, f) <= maxW) return [s];
  const lead = /^\s*/.exec(s)[0].slice(0, 16);
  const out = [];
  let chunk = '';
  for (const ch of s) {
    if (chunk && m(chunk + ch, f) > maxW) {
      out.push(chunk);
      chunk = lead + ch;
    } else chunk += ch;
  }
  if (chunk) out.push(chunk);
  return out;
}

const pieceOut = (p) => ({
  s: p.s,
  x: Math.round(p.x * 10) / 10,
  w: Math.round(p.w * 10) / 10,
  ...(p.st.b ? { b: 1 } : {}),
  ...(p.st.i ? { i: 1 } : {}),
  ...(p.st.c ? { c: 1 } : {}),
  ...(p.st.x ? { x2: 1 } : {}),
  ...(p.st.a ? { a: 1 } : {}),
  f: p.f,
});

// text -> rows [{text (plain), md: {runs, dx, asc, adv, deco, size, w}}]: `dx` the row's own indent, `asc` its baseline below the row's
// top, `adv` its height; deco: 'code' | 'quote' | 'hr' | 'blank' | null (+ `marker`, `mx` on a list item's first row, `first`/`last` on code)
export function mdRows(text, { width, measure, base = {} } = {}) {
  const m = mfn(measure);
  const body = base.size || MD.body,
    lh = Math.round(body * MD.line);
  const W = Math.max(40, Number(width) || 400);
  const rows = [];
  const add = (runs, extra) => {
    const plain = (extra.marker ? extra.marker + ' ' : '') + runs.map((r) => r.s).join('');
    rows.push({ text: plain, md: { runs, ...extra } });
  };
  for (const b of parse(text)) {
    if (b.t === 'blank') {
      add([], { dx: 0, asc: 0, adv: Math.round(lh * MD.blankK), deco: 'blank' });
      continue;
    }
    if (b.t === 'hr') {
      add([], { dx: 0, asc: 0, adv: Math.round(lh * MD.hrK), deco: 'hr' });
      continue;
    }
    if (b.t === 'code') {
      const f = {
        size: Math.round((body * MD.code) / MD.body),
        weight: 500,
        family: 'mono',
        italic: false,
      };
      const clh = Math.round(f.size * 1.42),
        inset = MD.codeInset;
      const lines = [];
      for (const l of b.lines.length ? b.lines : [''])
        lines.push(...wrapCode(l, W - 2 * inset, m, f));
      lines.forEach((l, j) =>
        add(l ? [{ s: l, x: inset, w: Math.round(m(l, f) * 10) / 10, c: 1, f, block: 1 }] : [], {
          dx: 0,
          asc: Math.round(f.size * 1.05) + (j === 0 ? 10 : 0),
          adv: clh + (j === 0 ? 10 : 0) + (j === lines.length - 1 ? 10 : 0),
          deco: 'code',
          first: j === 0,
          last: j === lines.length - 1,
        }),
      );
      continue;
    }
    let dx = 0,
      size = body,
      weight = base.weight || MD.weight,
      marker = null,
      mx = 0,
      deco = null,
      colour = null;
    if (b.t === 'h') {
      size = Math.round((body * MD.h[b.level]) / MD.body);
      weight = MD.hWeight[b.level];
    }
    if (b.t === 'quote') {
      dx = MD.quoteIndent;
      deco = 'quote';
      colour = 'muted';
    }
    if (b.t === 'li') {
      mx = b.depth * MD.listIndent;
      marker = b.marker;
      const mw = m(b.num ? marker : '•', {
        size,
        weight: b.num ? 650 : 700,
        family: 'sans',
        italic: false,
      });
      dx = mx + Math.max(MD.listIndent - 6, Math.ceil(mw) + 12); // the hanging indent: every line of the item starts here
    }
    const f0 = { size, weight };
    const lines = wrapRuns(b.runs, Math.max(20, W - dx), measure, f0);
    const rlh = Math.round(size * MD.line),
      extra = b.t === 'h' ? Math.round(size * 0.25) : 0;
    lines.forEach((ln, j) =>
      add(ln.map(pieceOut), {
        dx,
        asc: size + (j === 0 ? extra : 0),
        adv: rlh + (j === 0 ? extra : 0),
        deco,
        size,
        ...(colour ? { colour } : {}),
        ...(j === 0 && marker ? { marker, mx, num: !!b.num } : {}),
        ...(b.t === 'h' ? { h: b.level } : {}),
      }),
    );
  }
  // a style signature per row (the transcript tile repaints when a row's look changes, not only its text)
  for (const r of rows)
    r.md.sig =
      r.md.deco +
      '|' +
      r.md.runs
        .map(
          (p) =>
            (p.b ? 'b' : '') +
            (p.i ? 'i' : '') +
            (p.c ? 'c' : '') +
            (p.x2 ? 's' : '') +
            (p.a ? 'a' : '') +
            p.x,
        )
        .join(',');
  return rows;
}

// ---- paint --------------------------------------------------------------------------------------------------------------------------
// One laid-out row on a 2D context: `op` {x, y (baseline), md, colour}; `env` {TOK, font(size, weight, familyStack), FONT, right (x end)}
const COL = { code: '#ffcf9e', codeBg: 'rgba(150, 165, 200, .16)', block: '#d9e1f2' };

export function fontOf(f, FONTS) {
  const fam = f.family === 'mono' ? FONTS.mono : FONTS.family;
  return (f.italic ? 'italic ' : '') + f.weight + ' ' + f.size + 'px ' + fam;
}

export function paintRow(ctx, op, env) {
  const md = op.md,
    TOK = env.TOK,
    x0 = op.x,
    y = op.y,
    right = env.right;
  const top = y - md.asc,
    bot = top + md.adv;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  if (md.deco === 'code') {
    ctx.fillStyle = TOK.code || '#0b0e14';
    ctx.fillRect(
      x0 - 6,
      top + (md.first ? 4 : 0),
      right - x0 + 6,
      md.adv - (md.first ? 4 : 0) - (md.last ? 4 : 0),
    );
    ctx.fillStyle = TOK.line2 || 'rgba(150,165,200,.24)';
    ctx.fillRect(
      x0 - 6,
      top + (md.first ? 4 : 0),
      3,
      md.adv - (md.first ? 4 : 0) - (md.last ? 4 : 0),
    );
  } else if (md.deco === 'quote') {
    ctx.fillStyle = TOK.accent;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(x0 + 6, top + 2, 5, md.adv - 4);
    ctx.globalAlpha = 1;
  } else if (md.deco === 'hr') {
    ctx.fillStyle = TOK.line2 || 'rgba(150,165,200,.24)';
    ctx.fillRect(x0, Math.round(top + md.adv / 2) - 1, right - x0, 2);
  }
  const base = md.colour === 'muted' ? TOK.muted : op.colour || TOK.text;
  if (md.marker) {
    ctx.font = fontOf(
      { size: md.size || MD.body, weight: md.num ? 650 : 700, family: 'sans' },
      env.FONT,
    );
    ctx.fillStyle = md.num ? TOK.muted : TOK.accent;
    ctx.fillText(md.marker, x0 + md.mx, y);
  }
  for (const p of md.runs) {
    const px = x0 + (p.block ? 0 : md.dx) + p.x;
    if (p.c && !p.block) {
      // inline code: a tinted box behind it
      ctx.fillStyle = COL.codeBg;
      rrect(ctx, px - 4, y - p.f.size * 0.92, p.w + 8, p.f.size * 1.24, 6);
      ctx.fill();
    }
    ctx.font = fontOf(p.f, env.FONT);
    const col = p.block ? COL.block : p.c ? COL.code : p.a ? TOK.accent : base;
    ctx.fillStyle = col;
    ctx.fillText(p.s, px, y);
    if (p.a || p.x2) {
      ctx.fillStyle = col;
      const ly = p.a ? y + Math.max(2, p.f.size * 0.12) : y - p.f.size * 0.3;
      ctx.fillRect(px, Math.round(ly), p.w, Math.max(2, Math.round(p.f.size / 16)));
    }
  }
  ctx.restore();
}

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.rect(x, y, w, h);
}
