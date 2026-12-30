// Dictation in the headset: push to talk on a chat, a name field or a field a room kind claimed. The recorder and the speech to
// text belong to another plugin, which contributes one item to xr.dictation; this module only adapts it to the controller.
// Without an item every microphone control says that voice is off.
import { items } from '../kernel/points.js';

// the first dictation item (one is expected; a second one is ignored, the order is the plugins' boot order)
export function dictationItem() {
  let list = [];
  try {
    list = items('xr.dictation');
  } catch {
    list = [];
  }
  return list.find((it) => it && typeof it.create === 'function') || null;
}

// whether the item works for this session (`on(session)`; an item without `on` is on)
export function dictationOn(item, session) {
  if (!item) return false;
  if (typeof item.on !== 'function') return true;
  try {
    return !!item.on(session);
  } catch {
    return false;
  }
}

// The recorder the controller drives: {held, busy, busyTarget, target, level, partial, start(target), stop(), cancel()}.
// onText(text, why) gets the final text of one take (why: '' | 'silence' | 'dropped' | an error text); onState({busy, level,
// partial}) is called whenever one of them changes, so the panel that shows them can redraw.
export function createDictation(item, { onText, onState, now = () => Date.now() } = {}) {
  if (!item) return idle();
  let rec = null;
  try {
    rec = item.create({ onText, onState, now });
  } catch {
    rec = null;
  }
  if (!rec || typeof rec.start !== 'function') return idle();
  return rec;
}

function idle() {
  return {
    held: false,
    busy: false,
    busyTarget: null,
    target: null,
    level: 0,
    partial: '',
    start() {},
    stop() {},
    cancel() {},
  };
}
