// Headset mode: text layout, wrapping, prompt view and label packing.
// The brief fixture comes from gen/brief.mjs, the glyph table from scripts/glyph_widths.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../../src/orberad_xr/static/ui/text.js';

const measure = (s) => String(s).length * 14;
const SYMBOLS = {
  claude: {
    strokes:
      'M0.00 -2.60L0.00 -10.40M1.30 -2.25L3.70 -6.41M2.25 -1.30L9.01 -5.20M2.60 0.00L7.40 0.00M2.25 1.30L9.01 5.20M1.30 2.25L3.70 6.41M0.00 2.60L0.00 10.40M-1.30 2.25L-3.70 6.41M-2.25 1.30L-9.01 5.20M-2.60 0.00L-7.40 0.00M-2.25 -1.30L-9.01 -5.20M-1.30 -2.25L-3.70 -6.41',
    dot: 2.2,
    width: 2.3,
  },
  codex: {
    ellipses: [
      { rx: 3.6, ry: 9.4, a: 0 },
      { rx: 3.6, ry: 9.4, a: 60 },
      { rx: 3.6, ry: 9.4, a: 120 },
    ],
    dot: 1.6,
    width: 1.7,
  },
  opencode: {
    strokes: 'M-3.5 -7.5L-9.5 0L-3.5 7.5M3.5 -7.5L9.5 0L3.5 7.5',
    bar: { x: -1.2, y: -5, w: 2.4, h: 10 },
    width: 2.4,
  },
};
const BRIEFS = JSON.parse(
  readFileSync(new URL('./fixtures/web/brief.json', import.meta.url), 'utf8'),
);

test('FONT, STATE_WORD and hostShort', () => {
  assert.deepEqual(T.FONT, {
    family:
      'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", sans-serif',
    mono: 'ui-monospace, "SF Mono", "JetBrains Mono", "Cascadia Code", Menlo, Consolas, "DejaVu Sans Mono", monospace',
    title: 38,
    body: 32,
    small: 24,
    line: 1.3,
    pad: 28,
    weight: 500,
  });
  assert.equal(T.STATE_WORD.needs_permission, 'needs you');
  assert.equal(T.STATE_WORD.waiting_input, 'asks you');
  assert.equal(T.STATE_WORD.background, 'waiting');
  assert.equal(T.STATE_WORD.stale, 'stale');
  T.setHostTrim({ prefixes: ['lab-'], suffixes: ['-pc'] });
  assert.equal(T.hostShort('lab-box1-pc'), 'box1');
  assert.equal(T.hostShort('lab-box2-pc'), 'box2');
  assert.equal(T.hostShort('box3'), 'box3');
  assert.equal(T.hostShort(''), '');
  assert.equal(T.hostShort(null), '');
  T.setHostTrim();
});

test('hostShort: whole names by default and when nothing would be left; only short plain texts', () => {
  assert.deepEqual(T.HOST_TRIM, { prefixes: [], suffixes: [] });
  assert.equal(T.hostShort('lab-box1-pc'), 'lab-box1-pc');
  T.setHostTrim({ host_prefixes: ['lab-box1-pc'], host_suffixes: [] }); // the listing's `settings`
  assert.equal(T.hostShort('lab-box1-pc'), 'lab-box1-pc');
  T.setHostTrim({ prefixes: ['', 7, 'x'.repeat(33), 'lab-'], suffixes: '-pc' });
  assert.deepEqual(T.HOST_TRIM, { prefixes: ['lab-'], suffixes: [] });
  T.setHostTrim({ prefixes: Array.from({ length: 12 }, (_, i) => 'p' + i) });
  assert.equal(T.HOST_TRIM.prefixes.length, 8);
  T.setHostTrim();
});

test('wrap: never exceeds width, keeps newlines, hard-breaks long words', () => {
  const w = 80; // 5 chars at 14 px (70 px), 6 chars = 84 px
  const lines = T.wrap('aa bb cc dd ee ff', w, measure);
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(measure(l) <= w, l);
  assert.equal(lines.join(' '), 'aa bb cc dd ee ff');

  assert.deepEqual(T.wrap('one\n\ntwo', w, measure), ['one', '', 'two']);
  assert.deepEqual(T.wrap('', w, measure), ['']);

  const broken = T.wrap('abcdefghij', 42, measure); // 3 chars per line
  assert.deepEqual(broken, ['abc', 'def', 'ghi', 'j']);
  for (const l of broken) assert.ok(measure(l) <= 42);

  const wordAfter = T.wrap('aa abcdefgh', w, measure);
  for (const l of wordAfter) assert.ok(l.length === 1 || measure(l) <= w, l);

  // a single character wider than maxW is still emitted alone
  const tiny = T.wrap('abc', 10, measure);
  assert.deepEqual(tiny, ['a', 'b', 'c']);
});

test('clip: ellipsis on the last kept line and more flag', () => {
  assert.deepEqual(T.clip(['a', 'b'], 5), { lines: ['a', 'b'], more: false });
  assert.deepEqual(T.clip(['a', 'b', 'c'], 2), { lines: ['a', 'b…'], more: true });
  assert.deepEqual(T.clip(['a', 'b'], 2), { lines: ['a', 'b'], more: false });
  assert.deepEqual(T.clip(['a'], 0), { lines: [], more: true });
  assert.deepEqual(T.clip([], 3), { lines: [], more: false });
});

test('turnLines: user, assistant, tools, truncated, long text clip, marker, event ignored', () => {
  assert.deepEqual(T.turnLines({ role: 'user', text: 'hello' }), [{ kind: 'user', text: 'hello' }]);
  assert.deepEqual(
    T.turnLines({
      role: 'assistant',
      text: 'Hi',
      thinking: 'secret',
      text_truncated: true,
      tools: [
        { name: 'Bash', summary: '$ ls' },
        { name: 'Read', summary: 'a file' },
      ],
    }),
    [
      { kind: 'assistant', text: 'Hi …' },
      { kind: 'tool', tool: 'Bash', text: '$ ls' },
      { kind: 'tool', tool: 'Read', text: 'a file' },
    ],
  );
  assert.deepEqual(
    T.turnLines({ role: 'assistant', text: '', tools: [{ name: 'Grep', summary: '' }] }),
    [{ kind: 'tool', tool: 'Grep', text: 'Grep' }],
  );
  const longTool = T.turnLines({
    role: 'assistant',
    text: '',
    tools: [{ name: 'Bash', summary: 'x'.repeat(300) }],
  });
  assert.equal(longTool.length, 1);
  assert.equal(longTool[0].text.length, 120);
  assert.ok(longTool[0].text.startsWith('xxx') && longTool[0].tool === 'Bash');

  const longText = 'a'.repeat(4500);
  const [line] = T.turnLines({ role: 'user', text: longText });
  assert.ok(line.text.startsWith('… '));
  assert.equal(line.text.length, 4002);
  assert.equal(line.text.slice(2), longText.slice(-4000));

  assert.deepEqual(T.turnLines({ role: 'user', text: 'x', marker: 'compact' }), [
    { kind: 'marker', label: 'compact', text: 'x' },
  ]);
  assert.deepEqual(T.turnLines({ role: 'system', text: '', marker: 'limit' }), [
    { kind: 'marker', label: 'limit', text: 'limit' },
  ]);
  assert.deepEqual(T.turnLines({ role: 'event', text: 'ignored' }), []);
  assert.deepEqual(T.turnLines(null), []);
});

test('chatLayout: rows top-down, half-line between turns, user indent, cached per turn', () => {
  const measure = (t) => String(t).length * 10;
  const turns = [
    { id: 1, role: 'user', text: 'hello there' },
    { id: 2, role: 'assistant', text: 'one two three four five six seven' },
  ];
  const cache = new WeakMap();
  const a = T.chatLayout(turns, { width: 400, measure, cache });
  assert.ok(a.rows.length >= 2);
  assert.equal(a.rows[0].kind, 'user');
  assert.equal(a.rows[0].y, T.FONT.body);
  for (let i = 1; i < a.rows.length; i++) assert.ok(a.rows[i].y > a.rows[i - 1].y);
  const lineH = T.FONT.body * T.FONT.line;
  assert.ok(Math.abs(a.contentH - (a.rows.length * lineH + 0.5 * lineH)) < 1e-9);
  let calls = 0;
  const counting = (t) => {
    calls++;
    return measure(t);
  };
  T.chatLayout(turns, { width: 400, measure: counting, cache });
  assert.equal(calls, 0, 'the same turns wrap nothing the second time');
  T.chatLayout(turns, { width: 300, measure: counting, cache });
  assert.ok(calls > 0, 'another width wraps again');
  assert.deepEqual(T.chatLayout([], { width: 400, measure }), { rows: [], contentH: 0 });
});
test('promptView: fixture permission prompt and a multi question', () => {
  const fx = BRIEFS['box1/claude-0a1b2c3d4e'];
  assert.equal(fx.state, 'needs_permission');
  const p = T.promptView(fx, fx);
  assert.equal(p.kind, 'permission');
  assert.equal(p.text, 'Bash: rm -rf dist/ (allow?)');
  assert.equal(p.options.length, 3);
  assert.deepEqual(
    p.options.map((o) => o.n),
    ['1', '2', '3'],
  );
  assert.equal(p.options[0].label, 'Yes');
  assert.equal(p.expectSince, '2026-01-15T10:00:00Z');
  assert.equal(p.multi, false);

  const q = T.promptView(
    { state: 'waiting_input' },
    {
      blocked_on: {
        type: 'question',
        full: 'Full question',
        text: 'short',
        multi: true,
        expect_since: 'T1',
        options: [
          { n: 1, label: 'One' },
          { n: '2', label: 'Two' },
        ],
      },
    },
  );
  assert.equal(q.kind, 'question');
  assert.equal(q.text, 'Full question');
  assert.deepEqual(q.options, [
    { n: '1', label: 'One' },
    { n: '2', label: 'Two' },
  ]);
  assert.equal(q.expectSince, 'T1');
  assert.equal(q.multi, true);

  const fallback = T.promptView(
    { state: 'waiting_input' },
    { now: 'waiting now', blocked_on: { text: '' } },
  );
  assert.equal(fallback.text, 'waiting now');

  assert.deepEqual(T.promptView({ state: 'working' }, fx), {
    kind: null,
    text: '',
    options: [],
    expectSince: null,
    multi: false,
  });
  assert.equal(T.promptView({ state: 'needs_permission' }, {}).kind, null);
  assert.equal(T.promptView(null, fx).kind, null);
});

test('shortOption: first line, cut at n with ellipsis', () => {
  assert.equal(T.shortOption('Yes'), 'Yes');
  assert.equal(T.shortOption('Yes\nNo'), 'Yes');
  assert.equal(T.shortOption('a'.repeat(70)), 'a'.repeat(59) + '…');
  assert.equal(T.shortOption('a'.repeat(60)).length, 60);
  assert.equal(T.shortOption('abcdef', 4), 'abc…');
  assert.equal(T.shortOption(''), '');
});

test('cardText: title fallback, kind and short host, state word', () => {
  T.setHostTrim({ prefixes: ['lab-'], suffixes: ['-pc'] });
  assert.deepEqual(
    T.cardText({
      name: 'bear',
      sid: 'a12bcd',
      kind: 'claude',
      host: 'lab-box1-pc',
      state: 'needs_permission',
    }),
    { title: 'bear', sub: 'claude · box1', state: 'needs you' },
  );
  assert.deepEqual(
    T.cardText({
      name: '',
      sid: 'a12bcd',
      kind: 'codex',
      host: 'box3',
      state: 'waiting_input',
    }),
    { title: 'a12bcd', sub: 'codex · box3', state: 'asks you' },
  );
  assert.equal(T.cardText({ sid: 'x', kind: 'opencode', host: 'h', state: 'nope' }).state, 'idle');
  assert.equal(T.cardText({}).sub, ' · ');
  T.setHostTrim();
});

test('packLabels: no overlap, 2 px gutter, new shelf, null when full', () => {
  const sizes = [
    { w: 40, h: 20 },
    { w: 30, h: 25 },
    { w: 50, h: 30 },
    { w: 100, h: 10 },
  ];
  const rects = T.packLabels(sizes, 100, 100);
  assert.equal(rects.length, 4);
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    assert.ok(r, 'fits');
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 100 && r.y + r.h <= 100);
    assert.equal(r.w, sizes[i].w);
    assert.equal(r.h, sizes[i].h);
    for (let j = 0; j < i; j++) {
      const a = rects[j];
      const sepX = r.x >= a.x + a.w + 2 || a.x >= r.x + r.w + 2;
      const sepY = r.y >= a.y + a.h + 2 || a.y >= r.y + r.h + 2;
      assert.ok(sepX || sepY, `overlap or touching ${i} ${j}`);
    }
  }
  // first row: 40 + 2 + 30 = 72, next 50 would exceed 100 at x=74 -> new shelf y=20+2=22
  assert.deepEqual(rects[0], { x: 0, y: 0, w: 40, h: 20 });
  assert.deepEqual(rects[1], { x: 42, y: 0, w: 30, h: 25 });
  assert.equal(rects[2].x, 0);
  assert.equal(rects[2].y, 27);
  // fourth 100 wide fits on a new shelf at y=27+30+2=59
  assert.deepEqual(rects[3], { x: 0, y: 59, w: 100, h: 10 });

  assert.deepEqual(
    T.packLabels(
      [
        { w: 6, h: 4 },
        { w: 6, h: 4 },
        { w: 6, h: 4 },
      ],
      10,
      10,
    ),
    [{ x: 0, y: 0, w: 6, h: 4 }, { x: 0, y: 6, w: 6, h: 4 }, null],
  );
  assert.deepEqual(T.packLabels([{ w: 20, h: 1 }], 10, 10), [null]);
  assert.deepEqual(T.packLabels([{ w: 1, h: 20 }], 10, 10), [null]);
  assert.deepEqual(T.packLabels([], 10, 10), []);
});

test('TOK: the panel tokens are the dark theme values of the web UI they came from', () => {
  const values = {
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
  };
  for (const [k, v] of Object.entries(values)) assert.equal(T.TOK[k], v, k);
  assert.deepEqual([T.TOK.r1, T.TOK.r2, T.TOK.r3, T.TOK.r4], [8, 12, 16, 22]);
});

test('mix, alpha, tones: color-mix and the graph/convo accents', () => {
  assert.equal(T.mix('#ffffff', '#000000', 0.5), '#808080');
  assert.equal(T.mix('#7c9cff', '#151922', 1), '#7c9cff');
  assert.equal(T.alpha('#ff6b7a', 0.15), 'rgba(255, 107, 122, 0.15)');
  assert.equal(T.stateTone('needs_permission'), T.TOK.red);
  assert.equal(T.stateTone('waiting_input'), T.TOK.amber);
  assert.equal(T.stateTone('working'), T.TOK.blue);
  assert.equal(T.stateTone('nonsense'), T.TOK.grey);
  assert.equal(T.toolTone('Bash'), T.TOK.green);
  assert.equal(T.toolTone('Read'), T.TOK.blue);
  assert.equal(T.toolTone('Edit'), T.TOK.amber);
  assert.equal(T.toolTone('Grep'), T.TOK.cyan);
  assert.equal(T.toolTone('Zzz'), T.TOK.line2);
  assert.equal(T.markerTone('limit'), T.TOK.purple);
  assert.equal(T.markerTone('permission'), T.TOK.red);
});

test("the harness symbols are the graph's own", () => {
  assert.deepEqual(T.SYMBOLS, SYMBOLS);
  assert.deepEqual(['claude', 'codex', 'opencode', 'nope'].map(T.symbolOf), [
    'claude',
    'codex',
    'opencode',
    'claude',
  ]);
});

// ---- fitLine / fitBlock / glyphMeasure ----------------------------------------------------------------
import fs from 'node:fs';
import path from 'node:path';
const fixed = (t, s) => String(t).length * s * 0.5; // 0.5 em per char: exact arithmetic

test('fitLine: fits unchanged; shrinks in 2-unit steps to min; then cuts with an ellipsis', async () => {
  const X = await import('../../src/orberad_xr/static/ui/text.js');
  assert.deepEqual(X.fitLine('hello', { maxW: 100, size: 30, measure: fixed }), {
    text: 'hello',
    size: 30,
    cut: false,
    shrunk: false,
    width: 75,
  });
  const sh = X.fitLine('hello world', { maxW: 100, size: 30, min: 16, measure: fixed }); // 11 chars: 30 -> 82.5 .. 18 -> 99
  assert.equal(sh.text, 'hello world');
  assert.equal(sh.size, 18);
  assert.equal(sh.shrunk, true);
  assert.equal(sh.cut, false);
  assert.equal(sh.width, 99);
  const cut = X.fitLine('hello world, this is long', {
    maxW: 100,
    size: 30,
    min: 20,
    measure: fixed,
  });
  assert.equal(cut.cut, true);
  assert.equal(cut.size, 20);
  assert.ok(cut.text.endsWith('…'));
  assert.ok(cut.width <= 100);
  assert.ok(
    fixed(cut.text, 20) <= 100 && fixed(cut.text + 'x', 20) > 100 - 0,
    'the longest cut that fits',
  );
  const noShrink = X.fitLine('hello world, this is long', { maxW: 100, size: 30, measure: fixed });
  assert.equal(noShrink.size, 30);
  assert.equal(noShrink.shrunk, false);
  assert.equal(noShrink.cut, true);
});

test('fitLine: middle mode keeps both ends; empty text, newlines, a box narrower than the ellipsis, surrogate pairs', async () => {
  const X = await import('../../src/orberad_xr/static/ui/text.js');
  const p = X.fitLine('/home/user/projects/deep/file.txt', {
    maxW: 160,
    size: 20,
    measure: fixed,
    mode: 'middle',
  });
  assert.ok(
    p.text.startsWith('/home') && p.text.endsWith('.txt') && p.text.includes('…') && p.width <= 160,
    p.text,
  );
  assert.deepEqual(X.fitLine('', { maxW: 10, size: 20, measure: fixed }), {
    text: '',
    size: 20,
    cut: false,
    shrunk: false,
    width: 0,
  });
  assert.equal(X.fitLine(null, { maxW: 10, size: 20, measure: fixed }).text, '');
  assert.equal(X.fitLine('a\nb', { maxW: 500, size: 20, measure: fixed }).text, 'a b');
  assert.equal(X.fitLine('abcdef', { maxW: 5, size: 20, measure: fixed }).text, '…');
  const emoji = X.fitLine('😀😀😀😀😀😀', {
    maxW: 70,
    size: 20,
    measure: (t, s) => Array.from(t).length * s * 0.5,
  });
  assert.ok(!/[\ud800-\udbff]$/.test(emoji.text.replace('…', '')), 'never splits a pair');
});

test('fitBlock: wraps; maxLines / h shrink first, then cut with an ellipsis on the last line', async () => {
  const X = await import('../../src/orberad_xr/static/ui/text.js');
  const words = 'aaaa bbbb cccc dddd eeee ffff gggg hhhh'; // 8 words of 4 chars: 5 chars with a space = 50 units at 20
  const ok = X.fitBlock(words, { w: 110, size: 20, line: 1.5, measure: fixed });
  assert.deepEqual(
    ok.lines,
    ['aaaa bbbb', 'cccc dddd', 'eeee ffff', 'gggg hhhh'].map((s) => s),
  );
  assert.equal(ok.cut, false);
  assert.equal(ok.lineH, 30);
  assert.equal(ok.height, 120);
  const shrink = X.fitBlock(words, {
    w: 110,
    size: 20,
    min: 12,
    maxLines: 3,
    line: 1.5,
    measure: fixed,
  });
  assert.ok(shrink.size < 20 && shrink.lines.length <= 3);
  const cut = X.fitBlock(words, { w: 110, size: 20, min: 20, maxLines: 2, measure: fixed });
  assert.equal(cut.lines.length, 2);
  assert.equal(cut.cut, true);
  assert.ok(cut.lines[1].endsWith('…'));
  assert.ok(fixed(cut.lines[1], 20) <= 110);
  const byH = X.fitBlock(words, { w: 110, size: 20, min: 20, h: 70, line: 1.5, measure: fixed });
  assert.equal(byH.lines.length, 2);
  assert.equal(byH.cut, true);
  assert.ok(byH.height <= 70);
  assert.deepEqual(X.fitBlock('', { w: 100, size: 20, measure: fixed }), {
    lines: [],
    size: 20,
    lineH: 26,
    cut: false,
    height: 0,
  });
  assert.equal(
    X.fitBlock('x'.repeat(500), { w: 100, size: 20, maxLines: 2, measure: fixed }).cut,
    true,
  );
});

test('glyphMeasure: advances at 100 px from the table, the safety factor, nearest weight, an unknown char counts as the widest', async () => {
  const X = await import('../../src/orberad_xr/static/ui/text.js');
  const table = {
    sans: { 500: { a: 50, b: 60, ' ': 30 }, 800: { a: 70, b: 80, ' ': 40 } },
    mono: { 500: { a: 60, ' ': 60 } },
  };
  const m = X.glyphMeasure(table, { safety: 1 });
  assert.equal(m('ab', 100, 500, 'sans'), 110);
  assert.equal(m('ab', 20, 500, 'sans'), 22);
  assert.equal(m('ab', 100, 800, 'sans'), 150);
  assert.equal(m('ab', 100, 700, 'sans'), 150, 'nearest weight');
  assert.equal(m('ab', 100, 600, 'sans'), 110);
  assert.equal(m('z', 100, 500, 'sans'), 60, 'unknown = the widest of the table');
  assert.equal(m('aa', 50, 500, 'mono'), 60);
  assert.equal(X.glyphMeasure(table)('a', 100, 500), 52, 'default safety 1.04');
  assert.ok(X.glyphMeasure(null)('abc', 10) > 0, 'no table: a flat estimate');
});

test('the committed glyph table (fixtures/xrglyphs.json) covers ASCII and the UI symbols at every weight, and agrees with itself', async () => {
  const X = await import('../../src/orberad_xr/static/ui/text.js');
  const t = JSON.parse(
    fs.readFileSync(path.join(import.meta.dirname, 'fixtures/xrglyphs.json'), 'utf8'),
  );
  for (const w of ['500', '600', '650', '700', '800']) {
    for (let c = 0x20; c < 0x7f; c++)
      assert.ok(t.sans[w][String.fromCharCode(c)] > 0, w + ' ' + String.fromCharCode(c));
    for (const ch of '…·›‹×−°✓★⇢—’◎○⚠') assert.ok(t.sans[w][ch] > 0, w + ' ' + ch);
  }
  for (let c = 0x20; c < 0x7f; c++) assert.ok(t.mono['500'][String.fromCharCode(c)] > 0);
  const widths = new Set(
    Object.values(t.mono['500'])
      .slice(0, 95)
      .map((v) => v),
  );
  assert.ok(widths.size <= 3, 'mono is (nearly) fixed-pitch');
  const m = X.glyphMeasure(t, { safety: 1 });
  assert.ok(m('iiii', 30, 500, 'sans') < m('WWWW', 30, 500, 'sans'), 'proportional');
  assert.ok(m('WWWW', 30, 800, 'sans') >= m('WWWW', 30, 500, 'sans'));
});
