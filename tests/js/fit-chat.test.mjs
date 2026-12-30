// the chat page (header, option columns, prompt box, transcript window, dock), confirm and new group.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chatPage,
  CHAT_H,
  chatSpec,
  confirmSpec,
  newGroupSpec,
} from '../../src/orberad_xr/static/chat/page.js';
import { FIT_CASES, ID_TABLE } from '../../src/orberad_xr/static/chat/confirm.js';
import * as T from '../../src/orberad_xr/static/ui/theme.js';
import { audit as UI_audit } from '../../src/orberad_xr/static/ui/audit.js';
import { layout } from '../../src/orberad_xr/static/ui/ui.js';
import { fitLabel } from '../../src/orberad_xr/static/ui/widgets.js';
import { withZoom } from '../../src/orberad_xr/static/ui/zoom.js';
import { measure, LONG, checkCase } from './fitkit.mjs';

const base = {
  title: 'agent',
  sub: 'claude · a title',
  chip: { text: 'working', colour: '#5ad19a' },
  voiceOn: true,
};
const opts = (labels) => labels.map((label, i) => ({ n: String(i + 1), label }));
const audit = (spec, kind = 'chat', w = 0.9, h = 1.125) => {
  const H = Math.round((1024 * h) / w);
  return UI_audit(layout(spec, { W: 1024, H, kind, measure }), { W: 1024, H, kind });
};
const by = (spec) => Object.fromEntries(spec.buttons.map((b) => [b.id, b]));

test('chat: the dock keeps its ids; a plain chat has no prompt box and the transcript reaches the dock', () => {
  const r = chatPage(base, measure);
  assert.deepEqual(
    r.spec.buttons.map((b) => b.id),
    ['mic', 'send', 'continue', 'up', 'down', 'close'],
    "no draft: no clear x; the close button is the header's",
  );
  assert.deepEqual(
    chatPage({ ...base, draft: 'hi' }, measure).spec.buttons.map((b) => b.id),
    ['clear', 'mic', 'send', 'continue', 'up', 'down', 'close'],
  );
  assert.ok(
    !chatPage({ ...base, cont: false }, measure).spec.buttons.some((b) => b.id === 'continue'),
    'Continue hides while the agent works',
  );
  assert.equal(r.viewBot, CHAT_H - 250);
  assert.equal(r.spec.prompt, null);
  assert.equal(
    by(chatSpec({ ...base, sendOff: true }, measure)).send.disabled,
    true,
    'no draft: Send is off',
  );
  assert.equal(by(chatSpec({ ...base, sendOff: false }, measure)).send.disabled, false);
  assert.ok(r.spec.buttons.some((b) => b.id === 'mic'));
  assert.ok(!chatSpec({ ...base, voiceOn: false }, measure).buttons.some((b) => b.id === 'mic'));
  for (const b of r.spec.buttons) assert.ok(b.y + b.h <= CHAT_H - 8, b.id + ' inside the panel');
  const dock = r.spec.buttons.filter((b) => b.y >= CHAT_H - 250);
  assert.equal(
    dock.length,
    5,
    "all the dock buttons are in the dock layer (the header's close is not)",
  );
  const f = r.spec,
    close = by(f).close;
  assert.ok(
    close.y + close.h <= 120 && close.x + close.w <= 1024,
    "close is the header's top-right icon button",
  );
  assert.equal(close.widget, 'icon');
  assert.ok(f.hdrReserve >= close.w, 'the header chips make room for it');
  const bm = by(f),
    field = { x: 28, y: CHAT_H - 232, w: 1024 - 56, h: f.draftH };
  for (const id of ['mic', 'send'])
    assert.ok(
      bm[id].x >= field.x &&
        bm[id].x + bm[id].w <= field.x + field.w &&
        bm[id].y >= field.y &&
        bm[id].y + bm[id].h <= field.y + field.h,
      id + ' sits inside the draft field',
    );
  assert.ok(f.draftInset >= bm.send.w + bm.mic.w, 'the field leaves room for them');
  assert.equal(bm.send.r, bm.send.h / 2, 'Send is round');
});

test('chat: a permission with the three real Claude labels reads in full, one per line, none cut', () => {
  const prompt = {
    kind: 'permission',
    text: 'Bash command\n\n  rm -rf build\n\nDo you want to proceed?',
    options: opts([
      'Yes',
      "Yes, and don't ask again for rm commands in /home/alice/project",
      LONG.option,
    ]),
  };
  const r = chatPage({ ...base, prompt }, measure);
  const b = by(r.spec);
  assert.deepEqual(
    ['opt-1', 'opt-2', 'opt-3'].map((i) => b[i].style),
    ['perm1', 'perm2', 'perm3'],
  );
  for (const id of ['opt-1', 'opt-2', 'opt-3']) {
    assert.equal(fitLabel(b[id], { kind: 'chat', measure }).cut, false, id);
    assert.ok(b[id].y >= r.box.bottom, id + ' under the prompt box');
    assert.ok(b[id].y + b[id].h <= CHAT_H - 250, id + ' above the dock');
  }
  assert.ok(b['opt-2'].w > 600, 'the long option has the full width: ' + b['opt-2'].w);
  assert.deepEqual(audit(r.spec), []);
});

test('chat: the transcript window ends above the prompt box (no half hidden last row)', () => {
  const prompt = { kind: 'permission', text: 'p', options: opts(['Yes', 'No']) };
  const r = chatPage({ ...base, prompt }, measure);
  assert.equal(r.viewBot, r.box.top - 8);
  assert.ok(
    r.viewBot - r.viewTop >= 240,
    'the transcript keeps at least 240 units: ' + (r.viewBot - r.viewTop),
  );
  assert.equal(r.spec.prompt.box.top, r.box.top);
  assert.equal(
    chatPage({ ...base, banner: 'offline', prompt }, measure).viewTop,
    148,
    'a banner line moves the top down',
  );
});

test('chat: a question with 9 options of 80 characters uses the columns that cut least, within the space', () => {
  const q = Array.from({ length: 9 }, (_, i) => ({
    n: String(i + 1),
    label: 'Option ' + (i + 1) + ' ' + 'lorem ipsum dolor sit amet '.repeat(3).slice(0, 72),
  }));
  const r = chatPage(
    { ...base, prompt: { kind: 'question', text: 'Think. '.repeat(100), options: q } },
    measure,
  );
  const opt = r.spec.buttons.filter((b) => b.id.startsWith('opt-'));
  assert.equal(opt.length, 9);
  assert.ok(
    opt.every((b) => b.style === 'plain' && !b.full && b.data),
    'question options are user data, plain',
  );
  assert.ok(r.viewBot - r.viewTop >= 240);
  assert.ok(opt.at(-1).y + opt.at(-1).h <= CHAT_H - 250);
  assert.deepEqual(audit(r.spec), []);
  // short options: three columns
  const short = chatPage(
    {
      ...base,
      prompt: { kind: 'question', text: 'x', options: opts(['A', 'B', 'C', 'D', 'E', 'F']) },
    },
    measure,
  ).spec.buttons.filter((b) => b.id.startsWith('opt-'));
  assert.equal(new Set(short.map((b) => b.x)).size, 3);
});

test('chat: a 4000 character prompt is at most four lines with an ellipsis', () => {
  const r = chatPage(
    {
      ...base,
      prompt: { kind: 'permission', text: 'word '.repeat(800), options: opts(['Yes', 'No']) },
    },
    measure,
  );
  const ops = layout(r.spec, { W: 1024, H: CHAT_H, kind: 'chat', measure }).filter((o) =>
    /^prompt\d/.test(o.id),
  );
  assert.ok(ops.length <= 4 && ops.length >= 1);
  assert.ok(ops.at(-1).shown.endsWith('…'));
  assert.ok(ops.at(-1).cut && ops.at(-1).data);
});

test('chat: disabled flags reach the dock and the options; the focus frame; the header carries the data flags', () => {
  const r = chatPage(
    {
      ...base,
      dis: true,
      focused: true,
      held: true,
      prompt: { kind: 'question', text: 'q', options: opts(['A', 'B']) },
    },
    measure,
  );
  assert.ok(r.spec.buttons.every((b) => b.disabled || b.id === 'close'));
  assert.equal(r.spec.frame, 'focus');
  assert.equal(by(r.spec).mic.style, 'held');
  assert.ok(!by(r.spec).mic.label, 'the mic is an icon button');
  assert.deepEqual(r.spec.data, { title: true, sub: true, banner: true });
});

test('confirm: the option is shown in full (300 characters), the buttons are big and keep their ids', () => {
  const spec = confirmSpec(
    {
      name: LONG.name,
      text: 'Bash command\n' + 'x '.repeat(300),
      option: { n: '2', label: 'Yes, and ' + 'do not ask again '.repeat(17).slice(0, 290) },
      on: true,
    },
    measure,
  );
  assert.deepEqual(
    spec.buttons.map((b) => b.id),
    ['cancel', 'confirm'],
  );
  assert.equal(spec.frame, 'confirm');
  assert.ok(spec.buttons.every((b) => b.h >= 88));
  assert.deepEqual(audit(spec, 'confirm', 0.7, 0.63), []);
  assert.equal(
    confirmSpec({ option: { n: '1', label: 'Yes' }, on: false }, measure).buttons[1].disabled,
    true,
    'Confirm waits its 600 ms',
  );
  assert.equal(
    confirmSpec({ option: { n: '1', label: 'Yes' }, on: true, busy: true }, measure).buttons[1]
      .label,
    'Sending…',
  );
});

test('new group: the name is data (cut allowed), the buttons keep their ids', () => {
  const spec = newGroupSpec({ name: 'G'.repeat(80), agent: 'h/' + LONG.name }, measure);
  assert.deepEqual(
    spec.buttons.map((b) => b.id),
    ['cancel', 'create'],
  );
  assert.deepEqual(audit(spec, 'newgroup', 0.7, 0.63), []);
  assert.equal(newGroupSpec({ busy: true }, measure).buttons[1].label, 'Creating…');
});

test('FIT_CASES of the chat: every case runs and is clean', () => {
  assert.ok(FIT_CASES.length >= 8);
  for (const c of FIT_CASES) assert.deepEqual(checkCase(c), [], c.id);
});

// ---- the confirm panel and the new group ------------------------------------------------------------------------------------------------------------
const perm = {
  kind: 'permission',
  text: 'Bash command\n\n  rm -rf build\n\nDo you want to proceed?',
  options: opts(['Yes', "Yes, and don't ask again for rm", 'No']),
};
const allIds = () => {
  const ids = new Set();
  for (const b of chatSpec({ ...base, draft: 'hello', prompt: perm }, measure).buttons)
    ids.add(b.id);
  for (const b of confirmSpec(
    { name: 'bear', text: 'x', option: { n: '2', label: 'Yes' }, on: true },
    measure,
  ).buttons)
    ids.add('confirm:' + b.id);
  for (const b of newGroupSpec({ name: 'G' }, measure).buttons) ids.add('newgroup:' + b.id);
  return ids;
};

test('ID_TABLE: every kept id of the chat, confirm and new group panels is still a button', () => {
  const ids = allIds();
  for (const re of ID_TABLE.chat.kept)
    assert.ok(
      [...ids].some((i) => !i.includes(':') && new RegExp('^' + re + '$').test(i)),
      'chat ' + re,
    );
  for (const id of ID_TABLE.confirm.kept) assert.ok(ids.has('confirm:' + id), 'confirm ' + id);
  for (const id of ID_TABLE.newgroup.kept) assert.ok(ids.has('newgroup:' + id), 'newgroup ' + id);
  for (const t of Object.values(ID_TABLE))
    assert.deepEqual(t.retired, [], 'nothing was retired in this part');
});

test('chat: icon buttons carry a tooltip; no button is a bare label list (the dock is icons, a chip and a field)', () => {
  const b = by(chatSpec({ ...base, draft: 'hello' }, measure));
  for (const id of ['clear', 'mic', 'send', 'up', 'down', 'close']) {
    assert.equal(b[id].widget, 'icon', id);
    assert.ok(b[id].tip, id + ' has a tip');
    assert.equal(b[id].label, '', id);
  }
  assert.equal(b.continue.widget, 'chip');
  // Send is a filled accent disc in both states (the old `primary` icon painted black on black)
  assert.equal(b.send.style, 'send', 'a draft: Send is the bright accent disc');
  assert.equal(
    by(chatSpec({ ...base, sendOff: true }, measure)).send.style,
    'sendOff',
    'no draft: the deep accent disc, still readable',
  );
});

test('chat: permission options carry their icons (yes, always, no); a question option is a circle; icons give way to a whole label', () => {
  const r = by(chatPage({ ...base, prompt: perm }, measure).spec);
  assert.deepEqual(
    ['opt-1', 'opt-2', 'opt-3'].map((i) => r[i].sym),
    ['check', 'shield', 'close'],
  );
  const q = chatPage(
    { ...base, prompt: { kind: 'question', text: 'x', options: opts(['A', 'B']) } },
    measure,
  ).spec.buttons.filter((b) => b.id.startsWith('opt-'));
  assert.ok(q.every((b) => b.sym === 'select'));
  const p2 = '/home/alice/' + 'very-long-directory-name/'.repeat(2);
  const long = withZoom(1.1, () =>
    chatPage(
      {
        ...base,
        prompt: {
          kind: 'permission',
          text: 'x'.repeat(4000),
          options: opts([
            'Yes, allow this one time for ' + p2,
            'Yes, always for ' + p2,
            LONG.option + ' ' + p2,
          ]),
        },
      },
      measure,
    ),
  );
  for (const b of long.spec.buttons.filter((b) => b.id.startsWith('opt-')))
    assert.equal(fitLabel(b, { kind: 'chat', measure }).cut, false, b.id);
});

test('chat: every case audits clean with the ux rules at every zoom its kind allows (0.5 .. max)', () => {
  const MAXZ = { chat: 1.1, confirm: 1, newgroup: 1.9 };
  for (const c of FIT_CASES)
    for (const zoom of [0.5, 0.75, 1, 1.1, 1.5, 1.9].filter((z) => z <= MAXZ[c.kind]))
      assert.deepEqual(checkCase(c, { zoom }), [], c.id + ' @' + zoom);
});

test('confirm: a shield, the command in a mono code card, the exact option in its button colour, Cancel left and the danger Confirm right', () => {
  const s = confirmSpec(
    { name: 'bear', text: 'rm -rf build', option: { n: '3', label: 'No, tell Claude' }, on: true },
    measure,
  );
  assert.equal(s.sym, 'shield');
  assert.equal(s.sub, 'Send to bear');
  const b = by(s);
  assert.ok(
    b.cancel.x < b.confirm.x &&
      b.confirm.style === 'danger' &&
      b.confirm.sym === 'check' &&
      b.cancel.sym === 'close',
  );
  assert.ok(
    s.rows.some((r) => r.family === 'mono' && r.text === 'rm -rf build'),
    'the command is mono',
  );
  assert.ok(s.rects.length >= 2, 'two cards');
  const opt = s.rows.find((r) => r.text.startsWith('3 ·'));
  const opt1 = confirmSpec(
    { name: 'bear', text: 'x', option: { n: '1', label: 'Yes' }, on: true },
    measure,
  ).rows.find((r) => r.text.startsWith('1 ·'));
  assert.notEqual(opt1.colour, opt.colour);
  assert.equal(
    by(confirmSpec({ name: 'b', text: 'x', option: { n: '1', label: 'Yes' }, busy: true }, measure))
      .confirm.disabled,
    true,
    'busy: disabled',
  );
  assert.equal(
    by(confirmSpec({ name: 'b', text: 'x', option: { n: '1', label: 'Yes' }, on: false }, measure))
      .confirm.disabled,
    true,
    'the first 600 ms: disabled',
  );
});

test('new group: a card with the name in the accent, Cancel left and the one primary Create right', () => {
  const s = newGroupSpec({ name: 'Sample group', agent: 'host/bear' }, measure);
  const b = by(s);
  assert.equal(s.sym, 'people');
  assert.ok(b.cancel.x < b.create.x && b.create.style === 'primary' && b.create.sym === 'plus');
  assert.equal(s.buttons.filter((x) => x.style === 'primary').length, 1);
  assert.equal(by(newGroupSpec({ name: 'G', busy: true }, measure)).create.disabled, true);
});

test('the chat page spec carries the draft field geometry the panel paints (draftH, draftInset) and the zoom', () => {
  const r = withZoom(0.5, () => chatPage({ ...base, draft: 'x' }, measure));
  assert.equal(r.spec.zoom, 0.5);
  const flat = chatPage({ ...base, voiceOn: false, draft: '' }, measure).spec;
  assert.equal(flat.draftInset, 52 + 6 + 6, 'only Send: one 52 unit button and its gaps');
});
