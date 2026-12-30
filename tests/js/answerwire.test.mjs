// How a press or a text in a chat reaches core: a permission only from the confirm panel, a question by
// its parts, everything else as sent text. The panels draw on a stand-in that accepts every call.
import test from 'node:test';
import assert from 'node:assert/strict';

// any property, call or `new` gives another stand-in; a number where one is asked for
function anything(own = {}) {
  const fn = function () {};
  const made = new Map(Object.entries(own));
  return new Proxy(fn, {
    get(_, key) {
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === 'then') return undefined;
      if (!made.has(key)) made.set(key, anything());
      return made.get(key);
    },
    set(_, key, value) {
      made.set(key, value);
      return true;
    },
    apply: () => anything(),
    construct: () => anything(),
  });
}
const context2d = () => anything({ measureText: (t) => ({ width: String(t).length * 10 }) });
globalThis.document = { createElement: () => anything({ getContext: context2d }) };

const { openChat } = await import('../../src/orberad_xr/static/chat/chat.js');
const { NetError } = await import('../../src/orberad_xr/static/kernel/net.js');

const SINCE = '2026-01-01T00:00:00Z';
const card = (over = {}) => ({
  ref: 'box1/a1',
  host: 'box1',
  key: 'a1',
  name: 'alder',
  kind: 'fake',
  state: 'idle',
  state_since: SINCE,
  ...over,
});
const part = (over = {}) => ({
  key: 'q0',
  kind: 'choice',
  required: true,
  options: [
    { n: '1', label: 'SQLite' },
    { n: '2', label: 'PostgreSQL' },
  ],
  ...over,
});
const asking = (parts) => card({ state: 'waiting_input', question: { parts } });
const questionBrief = (parts) => ({
  blocked_on: { type: 'question', options: parts[0].options, expect_since: SINCE, multi: false },
});

function setup({ fail = null } = {}) {
  const calls = [],
    toasts = [],
    panels = [];
  let now = 1000;
  const api = {};
  for (const name of ['send', 'reply', 'answer'])
    api[name] = async (...args) => {
      calls.push([name, ...args]);
      if (fail) throw fail;
    };
  api.agent = async () => {
    calls.push(['agent']);
    throw new NetError(0, { error: 'offline' });
  };
  api.transcript = async () => ({ turns: [] });
  const ctx = {
    api,
    scene: { THREE: anything() },
    toast: (t) => toasts.push(t),
    now: () => now,
    registerPanel: (p) => panels.push(p),
  };
  const chat = openChat(ctx, 'box1/a1');
  return { chat, calls, toasts, panels, wait: (ms) => (now += ms) };
}

test('a permission option opens the confirm panel; only its Confirm answers', async (t) => {
  const s = setup();
  t.after(() => s.chat.close());
  s.chat.card = card({ state: 'needs_permission' });
  s.chat.brief = {
    blocked_on: {
      type: 'permission',
      options: [
        { n: '1', label: 'Yes' },
        { n: '3', label: 'No' },
      ],
      expect_since: SINCE,
    },
  };
  await s.chat.press('opt-3');
  assert.equal(s.panels.length, 1);
  await s.panels[0].press('confirm'); // under 600 ms: the button is still off
  assert.deepEqual(s.calls, []);
  s.wait(700);
  await s.panels[0].press('confirm');
  assert.deepEqual(s.calls, [['answer', 'box1/a1', '3', 'No', SINCE]]);
});

test('a question is answered by its part: the option pressed, or the text typed', async (t) => {
  const s = setup();
  t.after(() => s.chat.close());
  const parts = [part()];
  s.chat.card = asking(parts);
  s.chat.brief = questionBrief(parts);
  await s.chat.press('opt-2');
  s.chat.setDraft('a plain file');
  await s.chat.press('send');
  assert.deepEqual(s.calls, [
    ['reply', 'box1/a1', [{ key: 'q0', values: ['PostgreSQL'], text: '' }], SINCE],
    ['reply', 'box1/a1', [{ key: 'q0', values: [], text: 'a plain file' }], SINCE],
  ]);
});

// The card comes with the stream, the prompt's text and options with the next read of the chat: between the two a press meets
// a prompt that is not the one on the panel.
test('a question that became a permission: a press only opens the confirm panel, and it names the old state', async (t) => {
  const s = setup();
  t.after(() => s.chat.close());
  const parts = [part()];
  s.chat.card = asking(parts);
  s.chat.brief = questionBrief(parts);
  s.chat.onCard(card({ state: 'needs_permission', state_since: '2026-01-01T00:05:00Z' }));
  await s.chat.press('opt-1');
  assert.deepEqual(s.calls, []);
  assert.equal(s.panels.length, 1);
  s.wait(700);
  await s.panels[0].press('confirm');
  // core refuses an answer to a state that is over
  assert.deepEqual(s.calls, [['answer', 'box1/a1', '1', 'SQLite', SINCE]]);
  // a typed text goes to core's send, which refuses while a permission is open
  s.chat.setDraft('1');
  await s.chat.press('send');
  assert.deepEqual(s.calls.at(-1), ['send', 'box1/a1', '1']);
});

test('a permission that became a question: the reply names the old state', async (t) => {
  const s = setup();
  t.after(() => s.chat.close());
  s.chat.card = card({ state: 'needs_permission' });
  s.chat.brief = {
    blocked_on: { type: 'permission', options: [{ n: '1', label: 'Yes' }], expect_since: SINCE },
  };
  await s.chat.press('opt-1');
  const next = { ...asking([part()]), state_since: '2026-01-01T00:05:00Z' };
  s.chat.onCard(next);
  s.wait(700);
  await s.panels[0].press('confirm'); // the confirm panel closed with the change
  assert.deepEqual(s.calls, []);
  await s.chat.press('opt-1');
  assert.deepEqual(
    s.calls.map((c) => [c[0], c.at(-1)]),
    [['reply', SINCE]],
  );
});

test('a question that needs more than one reply is not answered from here', async (t) => {
  const s = setup();
  t.after(() => s.chat.close());
  const parts = [part(), part({ key: 'q1', kind: 'text', options: [] })];
  s.chat.card = asking(parts);
  s.chat.brief = questionBrief(parts);
  await s.chat.press('opt-1');
  assert.deepEqual(s.calls, []);
  assert.deepEqual(s.toasts, ['Answer this one on the phone or desktop']);
});

test('with nothing pending the text is sent; a refused send says why', async (t) => {
  const s = setup();
  t.after(() => s.chat.close());
  s.chat.card = card();
  await s.chat.press('continue');
  assert.deepEqual(s.calls, [['send', 'box1/a1', 'continue']]);

  const stale = setup({ fail: new NetError(409, { error: 'the prompt changed', code: 'stale' }) });
  t.after(() => stale.chat.close());
  stale.chat.card = card();
  await stale.chat.press('continue');
  assert.deepEqual(stale.toasts, ['The agent moved on']);
  assert.ok(
    stale.calls.some(([name]) => name === 'agent'),
    'the chat is read again',
  );

  const pending = setup({
    fail: new NetError(409, { error: 'answer the prompt first', code: 'permission_pending' }),
  });
  t.after(() => pending.chat.close());
  pending.chat.card = card();
  await pending.chat.press('continue');
  assert.deepEqual(pending.toasts, ['answer the prompt first']);
});
