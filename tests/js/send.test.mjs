// the chat's Send button is a readable filled disc in every state, and the send state machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../src/orberad_xr/static/ui/send.js';
import * as T from '../../src/orberad_xr/static/ui/theme.js';
import { BTN } from '../../src/orberad_xr/static/ui/icons.js';
import { chatPage } from '../../src/orberad_xr/static/chat/page.js';

const base = {
  title: 'a',
  sub: 'b',
  chip: { text: 'idle', colour: '#888' },
  draft: '',
  voiceOn: false,
};
const sendOf = (s) =>
  chatPage({ ...base, ...s }, (t) => String(t).length * 16).spec.buttons.find(
    (b) => b.id === 'send',
  );

test('Send: a filled accent disc with a contrasting icon, enabled and disabled; never the dark surface', () => {
  for (const st of ['send', 'sendOff', 'sending', 'sendErr']) {
    const pair = T.STYLE_PAIRS[st],
      sty = BTN[st];
    assert.ok(sty && sty.solid, st + ' paints at full opacity (no 0.45 disabled alpha)');
    const look = T.iconLook(sty);
    assert.equal(look.fill, pair.bg);
    assert.ok(
      T.contrast(look.icon, look.fill) >= 4.5,
      `${st}: icon ${T.contrast(look.icon, look.fill).toFixed(2)}`,
    );
    assert.notEqual(look.fill, T.C.surface2, st + ' is not the surface');
    assert.ok(
      T.contrast(look.fill, T.C.surface) >= 1.8 || T.contrast(look.fill, '#11141c') >= 1.8,
      st + ' disc stands out of the panel',
    );
  }
  // the old bug: a gradient style (primary) has no flat fill; its icon disc takes the gradient's colour, not the dark surface
  const pl = T.iconLook(BTN.primary);
  assert.equal(pl.fill, BTN.primary.grad[0]);
  assert.ok(T.contrast(pl.icon, pl.fill) >= 4.5);
  // the chat picks the styles
  assert.equal(sendOf({ draft: 'hi' }).style, 'send');
  assert.equal(sendOf({ draft: '', sendOff: true }).style, 'sendOff');
  assert.equal(sendOf({ draft: 'hi', sendView: S.view({ phase: 'sending' }) }).style, 'sending');
  assert.ok(sendOf({ draft: 'hi', sendView: S.view({ phase: 'sending' }) }).disabled);
  const err = sendOf({ draft: 'hi', sendView: S.view({ phase: 'error', error: 'offline' }) });
  assert.equal(err.style, 'sendErr');
  assert.ok(!err.disabled);
  assert.equal(err.sym, 'refresh');
});

test('Send: idle -> sending -> sent -> idle; double presses ignored; error -> retry; timeout', () => {
  let st = S.initial();
  let r = S.press(st, '   ', 0);
  assert.equal(r.go, null, 'an empty draft sends nothing');
  r = S.press(st, 'hello', 100);
  assert.equal(r.go, 'hello');
  st = r.st;
  assert.equal(st.phase, 'sending');
  assert.equal(S.view(st).note, 'Sending…');
  assert.ok(S.view(st).dim && S.view(st).busy);
  const again = S.press(st, 'hello', 150);
  assert.ok(
    again.ignored && again.go === null && again.st === st,
    'a double press while pending does nothing',
  );
  st = S.answer(st, r.seq, true, 400);
  assert.equal(st.phase, 'sent');
  assert.equal(S.tick(st, 400 + S.SEND.sentMs - 1).phase, 'sent');
  st = S.tick(st, 400 + S.SEND.sentMs);
  assert.equal(st.phase, 'idle');
  assert.equal(S.view(st), null);
  // a failure: red, the text kept, the next press resends it
  r = S.press(st, 'again', 1000);
  st = r.st;
  st = S.answer(st, r.seq, false, 1200, 'offline');
  assert.equal(st.phase, 'error');
  assert.match(S.view(st).note, /offline.*retry/);
  assert.equal(S.view(st).tone, 'red');
  const retry = S.press(st, '', 1300);
  assert.equal(retry.go, 'again');
  assert.equal(retry.st.phase, 'sending');
  // a stale answer of an older request changes nothing
  assert.equal(S.answer(retry.st, r.seq, true, 1400), retry.st);
  // a timeout
  st = S.tick(retry.st, 1300 + S.SEND.timeoutMs);
  assert.equal(st.phase, 'error');
  assert.match(st.error, /Timed out/);
  // a late success after the timeout still counts
  assert.equal(S.answer(st, retry.seq, true, 1300 + S.SEND.timeoutMs + 5).phase, 'sent');
});
