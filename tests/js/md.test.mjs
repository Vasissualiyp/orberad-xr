// markdown in the headset chats (md.js parser, styled-run layout, painter) and its use by text.js chatLayout.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../src/orberad_xr/static/ui/md.js';
import * as X from '../../src/orberad_xr/static/ui/text.js';

const flags = (rs) =>
  rs
    .map(
      (r) =>
        r.s +
        (r.b ? '[b]' : '') +
        (r.i ? '[i]' : '') +
        (r.c ? '[c]' : '') +
        (r.x ? '[s]' : '') +
        (r.a ? '[a]' : ''),
    )
    .join('|');

test('md inline: bold, italic, code, strike, links; no stars or backticks left', () => {
  assert.equal(flags(M.inline('a **bold** b')), 'a |bold[b]| b');
  assert.equal(flags(M.inline('__also__ *it* _it2_')), 'also[b]| |it[i]| |it2[i]');
  assert.equal(flags(M.inline('run `ls -la` now')), 'run |ls -la[c]| now');
  assert.equal(flags(M.inline('~~old~~ new')), 'old[s]| new');
  assert.equal(
    flags(M.inline('see [the docs](https://x.y/z) and https://a.b/c.')),
    'see |the docs[a]| and |https://a.b/c[a]|.',
  );
  assert.equal(flags(M.inline('**bold with `code` inside**')), 'bold with [b]|code[c]| inside[b]');
  assert.equal(flags(M.inline('***both***')), 'both[b][i]');
  // left alone: math, snake_case, a lone star, unclosed bold, escapes
  assert.equal(M.plainOf(M.inline('2*3*4 and snake_case_name')), '2*3*4 and snake_case_name');
  assert.equal(M.plainOf(M.inline('a * b')), 'a * b');
  assert.equal(M.plainOf(M.inline('**never closed')), '**never closed');
  assert.equal(M.plainOf(M.inline('\\*\\*not bold\\*\\*')), '**not bold**');
  assert.equal(flags(M.inline('`**raw**`')), '**raw**[c]', 'code keeps its stars');
});

test('md blocks: headings, lists, quotes, fences, rules', () => {
  const b = M.parse(
    '# Title\n## Sub\n- one\n  - two\n3. three\n> quoted\n```py\nx = 1\n\n  y\n```\n---\n\nplain',
  );
  assert.deepEqual(
    b.map((x) => x.t),
    ['h', 'h', 'li', 'li', 'li', 'quote', 'code', 'hr', 'blank', 'p'],
  );
  assert.equal(b[0].level, 1);
  assert.equal(b[1].level, 2);
  assert.equal(b[3].depth, 1);
  assert.equal(b[4].marker, '3.');
  assert.deepEqual(b[6].lines, ['x = 1', '', '  y']);
  assert.equal(b[6].lang, 'py');
  assert.equal(
    M.parse('```\nopen fence\nto the end')[0].t,
    'code',
    'an unterminated fence runs to the end',
  );
  assert.ok(
    M.looksMd('**x**') &&
      M.looksMd('- a') &&
      M.looksMd('# h') &&
      M.looksMd('`c`') &&
      !M.looksMd('plain words, 2*3') &&
      !M.looksMd('a - b'),
  );
});

test('md layout: wraps by words across style runs, hanging indent, long words break, code never word-wraps', () => {
  const W = 400;
  const rows = M.mdRows(
    '- some **bold words** and `code` in a list item that is long enough to wrap twice or more here',
    { width: W },
  );
  assert.ok(rows.length >= 2);
  const dx = rows[0].md.dx;
  assert.ok(
    dx > 0 && rows.every((r) => r.md.dx === dx),
    'every line of the item starts at the hanging indent',
  );
  assert.equal(rows[0].md.marker, '•');
  assert.ok(!rows[1].md.marker);
  for (const r of rows)
    for (const p of r.md.runs) assert.ok(dx + p.x + p.w <= W + 0.5, JSON.stringify(p));
  assert.ok(rows.every((r) => !r.text.includes('**') && !r.text.includes('`')));
  assert.ok(
    rows.some((r) => r.md.runs.some((p) => p.b)) &&
      rows.some((r) => r.md.runs.some((p) => p.c && p.f.family === 'mono')),
  );
  // a word longer than the line breaks by characters
  const long = M.mdRows('**' + 'x'.repeat(200) + '**', { width: W });
  assert.ok(
    long.length > 2 && long.every((r) => r.md.runs.every((p) => p.x + p.w <= W + 0.5 && p.b)),
  );
  // a fenced code block: one row per line (long lines broken by characters, the indentation kept), mono, a code background
  const code = M.mdRows('```\n    deep = ' + 'y'.repeat(120) + '\nshort\n```', { width: W });
  assert.ok(code.every((r) => r.md.deco === 'code'));
  assert.ok(code[0].md.first && code[code.length - 1].md.last);
  assert.ok(
    code.length >= 3 && code[1].text.startsWith('    '),
    'a continuation keeps the indentation',
  );
  assert.equal(code[code.length - 1].text, 'short');
  // headings are bigger and taller
  const h = M.mdRows('# Big', { width: W })[0];
  assert.ok(h.md.size > M.MD.body && h.md.adv > M.MD.body * M.MD.line);
});

test('chatLayout: an assistant turn with markdown has styled rows and no literal stars; plain text is laid out as before', () => {
  const turns = [
    { role: 'assistant', text: 'Hello **world**, run `make`\n\n1. first\n2. second' },
    { role: 'assistant', text: 'plain text only' },
  ];
  const lay = X.chatLayout(turns, { width: 1024 });
  const md = lay.rows.filter((r) => r.md);
  assert.ok(md.length >= 3);
  for (const r of lay.rows) assert.ok(!r.text.includes('**'), r.text);
  const plain = lay.rows.find((r) => r.text === 'plain text only');
  assert.ok(plain && !plain.md);
  // y grows with each row's own height; the cache returns the same rows
  for (let i = 1; i < lay.rows.length; i++)
    assert.ok(
      lay.rows[i].y > lay.rows[i - 1].y ||
        lay.rows[i].b !== lay.rows[i - 1].b ||
        lay.rows[i].md.deco === 'blank',
    );
  const cache = new WeakMap();
  const a = X.chatLayout(turns, { width: 1024, cache }),
    b = X.chatLayout(turns, { width: 1024, cache });
  assert.equal(a.rows[0].md, b.rows[0].md, 'cached per turn: no relayout');
  assert.equal(
    X.chatLayout([{ role: 'assistant', text: 'plain' }], { width: 1024 }).rows[0].y,
    X.FONT.body,
  );
});

test('paintRow: the canvas gets no literal markdown, the right fonts and the decorations', () => {
  const calls = [];
  const ctx = new Proxy(
    {},
    {
      get: (o, k) =>
        k in o
          ? o[k]
          : typeof k === 'string' &&
              /^(fillText|fillRect|beginPath|roundRect|rect|fill|save|restore|stroke|moveTo|lineTo)$/.test(
                k,
              )
            ? (...a) => calls.push([k, ctx.font, ...a])
            : undefined,
      set: (o, k, v) => {
        o[k] = v;
        return true;
      },
    },
  );
  const env = { TOK: X.TOK, FONT: X.FONT, right: 996 };
  const lay = X.chatLayout(
    [
      {
        role: 'assistant',
        text: '## Plan\n- **bold** and *it* `code` ~~x~~ [l](u)\n> q\n```\ncode()\n```\n---',
      },
    ],
    { width: 1024 },
  );
  for (const r of lay.rows) M.paintRow(ctx, { x: 28, y: r.y, md: r.md, colour: X.TOK.text }, env);
  const texts = calls.filter((c) => c[0] === 'fillText');
  assert.ok(texts.length >= 6);
  for (const c of texts) assert.ok(!/\*\*|`|~~|\]\(/.test(c[2]), c[2]);
  assert.ok(
    texts.some((c) => c[2] === 'bold' && /^7\d\d /.test(c[1])),
    'bold weight',
  );
  assert.ok(
    texts.some((c) => c[2] === 'it' && /^italic /.test(c[1])),
    'italic',
  );
  assert.ok(
    texts.some((c) => c[2] === 'code' && c[1].includes('monospace')),
    'mono code',
  );
  assert.ok(
    texts.some((c) => c[2] === 'Plan' && / 38px /.test(c[1])),
    'heading size',
  );
  assert.ok(
    calls.filter((c) => c[0] === 'fillRect').length >= 4,
    'code bg, quote bar, rule, underline / strike',
  );
});
