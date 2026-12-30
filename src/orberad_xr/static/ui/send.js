// the chat's Send state machine (pure; tests/js/send.test.mjs). A press shows "Sending…" at once (the button turns amber
// and shimmers, the draft is dimmed), presses while it is pending are ignored, the server's answer returns it to normal ("sent" for a
// short moment, the draft cleared) and a failure or a timeout turns it red with a retry: the next press sends the same text again.
//   idle --press--> sending --ok--> sent --(SENT_MS)--> idle
//                           --fail / timeout--> error --press--> sending
export const SEND = { timeoutMs: 15000, sentMs: 900 };

export const initial = () => ({ phase: 'idle', text: '', at: 0, seq: 0, error: '' });

// -> { st, go } : go = the text to send now (null = nothing to do)
export function press(st, text, now) {
  const s = st || initial();
  if (s.phase === 'sending') return { st: s, go: null, ignored: true }; // a double press while pending
  const t = s.phase === 'error' && !String(text || '').trim() ? s.text : String(text || '');
  if (!t.trim()) return { st: s, go: null };
  return {
    st: { phase: 'sending', text: t, at: now, seq: s.seq + 1, error: '' },
    go: t,
    seq: s.seq + 1,
  };
}

// the server's answer for request `seq` (a stale answer of an older request changes nothing)
export function answer(st, seq, ok, now, error = '') {
  const s = st || initial();
  if (seq !== s.seq) return s;
  if (ok) return { ...s, phase: 'sent', at: now, error: '' };
  // a late success after a timeout still counts as sent; a late failure after one keeps the error
  return s.phase === 'sending' || s.phase === 'error'
    ? { ...s, phase: 'error', at: now, error: String(error || 'Send failed') }
    : s;
}

export function answerOk(st, seq, now) {
  return answer(st, seq, true, now);
}

// time: sending too long -> error 'timed out'; sent -> idle after SENT_MS
export function tick(st, now) {
  const s = st || initial();
  if (s.phase === 'sending' && now - s.at >= SEND.timeoutMs)
    return { ...s, phase: 'error', at: now, error: 'Timed out' };
  if (s.phase === 'sent' && now - s.at >= SEND.sentMs)
    return { ...s, phase: 'idle', text: '', error: '' };
  return s;
}

// what the chat draws for a phase: the Send button's style and busy shimmer, the note in the draft field, whether the draft is dimmed
export function view(st) {
  const p = (st && st.phase) || 'idle';
  if (p === 'sending')
    return {
      style: 'sending',
      busy: true,
      note: 'Sending…',
      tone: 'accent',
      dim: true,
      tip: 'Sending…',
    };
  if (p === 'sent')
    return { style: 'send', busy: false, note: 'Sent', tone: 'green', dim: false, tip: 'Send' };
  if (p === 'error')
    return {
      style: 'sendErr',
      busy: false,
      note: ((st && st.error) || 'Send failed') + ' — press Send to retry',
      tone: 'red',
      dim: false,
      tip: 'Retry',
    };
  return null;
}
