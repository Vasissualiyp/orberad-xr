// Which controller slot is the LEFT hand and which the RIGHT. Pure; tests/js/bind.test.mjs.
// A slot's source is the one three.js handed it in its 'connected' event (never inputSources[i]: three.js gives a reconnected source
// the first free slot, so the list order and the slots drift apart). The binding is keyed on the source's handedness; a source
// whose handedness is missing ('none', null) or taken twice (a controller and a hand both 'right' for a moment) keeps the hand it had
// (sticky, by source identity), else is placed by where it is: left or right of the head's forward direction. The two slots never
// share a hand. A mere reorder or a re-sent change event changes nothing.
const isLR = (h) => h === 'left' || h === 'right';

const other = (h) => (h === 'left' ? 'right' : 'left');

// slots: [{i, src (identity, any object or null), handedness, pos ([x, y, z] or null)}]; sticky: Map src -> hand (from the last call);
// head: {pos, yaw} (yaw 0 = looking down -Z). -> {hands: [hand per slot], sticky: Map, why: [reason per slot]}
// `trust` (Map src -> true, from the last call) says which sticky hands came from the source's OWN handedness. A hand guessed
// from the slot order or the position is never trusted (res.trusted[k] false) and is never remembered as sticky by slot order: three.js
// puts a NEW source in the first free slot before it reports a handedness or a pose, so slot 0 may hold the RIGHT controller; the old
// slot-order guess made it 'left' (sticky), carried the Exit pill (the bound fallback) and took the left hand's held point.
export function bindHands(slots, sticky = new Map(), head = null, trust = null) {
  const list = Array.isArray(slots) ? slots : [];
  const hands = list.map(() => null),
    why = list.map(() => null);
  const taken = new Set();
  const take = (k, h, w) => {
    hands[k] = h;
    why[k] = w;
    taken.add(h);
  };
  const want = list.map((s) => (s && s.src && isLR(s.handedness) ? s.handedness : null));
  // 1. a unique left/right handedness
  list.forEach((s, k) => {
    if (want[k] && want.filter((w) => w === want[k]).length === 1 && !taken.has(want[k]))
      take(k, want[k], 'handedness');
  });
  // 2. sticky: the hand this source had
  list.forEach((s, k) => {
    if (!hands[k] && s && s.src && sticky.has(s.src) && !taken.has(sticky.get(s.src)))
      take(k, sticky.get(s.src), 'sticky');
  });
  // 3. duplicate handedness: the one that has it wins... unless already given; then by position
  list.forEach((s, k) => {
    if (!hands[k] && want[k] && !taken.has(want[k])) take(k, want[k], 'handedness (dup)');
  });
  // 4. by position relative to the head
  list.forEach((s, k) => {
    if (hands[k] || !s || !Array.isArray(s.pos) || !head || !Array.isArray(head.pos)) return;
    const h = sideOf(s.pos, head);
    if (h && !taken.has(h)) take(k, h, 'position');
  });
  // 5. whatever is left, in slot order
  list.forEach((s, k) => {
    if (hands[k]) return;
    const h = !taken.has(k === 0 ? 'left' : 'right')
      ? k === 0
        ? 'left'
        : 'right'
      : !taken.has('left')
        ? 'left'
        : !taken.has('right')
          ? 'right'
          : 'c' + k;
    take(k, h, 'slot');
  });
  const trusted = list.map(
    (s, k) =>
      why[k] === 'handedness' ||
      why[k] === 'handedness (dup)' ||
      (why[k] === 'sticky' && !!s && !!s.src && (!trust || trust.get(s.src) === true)),
  );
  const next = new Map(),
    nextTrust = new Map();
  list.forEach((s, k) => {
    if (!s || !s.src || !isLR(hands[k]) || why[k] === 'slot') return;
    next.set(s.src, hands[k]);
    if (trusted[k]) nextTrust.set(s.src, true);
  });
  return { hands, sticky: next, why, trusted, trust: nextTrust };
}

// A binding that may change as soon as the sources say more: a source's handedness changed in place (a headset source that
// read 'none' at its 'connected' event), or a slot whose hand was a guess (slot order / position) now has a pose or a handedness.
// slots: [{handedness, live}] now; prev: the key of the last bind. -> string (compare with the last bind's key)
export function bindKey(slots, why = []) {
  return (Array.isArray(slots) ? slots : [])
    .map((s, k) => {
      const w = why[k];
      const guess = w === 'slot' || w === 'position';
      return ((s && s.handedness) || '-') + (guess ? (s && s.live ? '+' : '.') : '');
    })
    .join('|');
}

// left or right of the head's forward direction (horizontal), null when right in front
export function sideOf(pos, head) {
  const yaw = Number(head.yaw) || 0;
  const rx = Math.cos(yaw),
    rz = -Math.sin(yaw); // the head's right in the horizontal plane (yaw 0: +X)
  const d = (pos[0] - head.pos[0]) * rx + (pos[2] - head.pos[2]) * rz;
  return Math.abs(d) < 0.02 ? null : d < 0 ? 'left' : 'right';
}

// The Exit pill's slot from the source's OWN handedness only (never a fallback label). Pure.
// slots: [{i, handedness, live, pure}] (handedness = the source's OWN value, never the bound hand); want 'left'|'right'; prev = last slot
// -> {slot: i | null, why: 'handedness'|'handedness (prev)'|'handedness (controller)'|'missing'}
// When no live source reports the hand itself, a live slot that the binder gave that hand (`bound`, by sticky identity or
// position) and whose own handedness does not name the OTHER hand carries the pill ('bound'): a source that reads 'none' for a while
// must not take the pill off the wrist for good. A source that says it is the other hand never does.
export function wristSlot(slots, want, prev = null) {
  const list = Array.isArray(slots) ? slots : [];
  const cand = list.filter((s) => s && s.live && s.handedness === want && isLR(want));
  if (!cand.length) {
    // Only a TRUSTED binding (the source said this hand itself earlier: `trusted` !== false) carries it; a slot-order or
    // position guess never does (that put the pill on the right controller for seconds after a source change)
    const bound = list.filter(
      (s) =>
        s &&
        s.live &&
        isLR(want) &&
        s.bound === want &&
        s.trusted !== false &&
        !(isLR(s.handedness) && s.handedness !== want),
    );
    if (bound.length) {
      const k = bound.find((c) => c.i === prev) || bound[0];
      return { slot: k.i, why: 'bound' };
    }
    return { slot: null, why: 'missing' };
  }
  if (cand.length === 1) return { slot: cand[0].i, why: 'handedness' };
  if (prev != null) {
    const kept = cand.find((c) => c.i === prev);
    if (kept) return { slot: kept.i, why: 'handedness (prev)' };
  }
  const ctrl = cand.find((c) => !c.pure);
  if (ctrl) return { slot: ctrl.i, why: 'handedness (controller)' };
  return { slot: cand[0].i, why: 'handedness' };
}

// the startup diagnostic line: per slot handedness, profiles, hand, spaces, the assignment and its reason, and the
// flick buffer of that hand (n samples / span ms)
export function bindLine(slots, res, buffers = {}) {
  return (Array.isArray(slots) ? slots : [])
    .map((s, k) => {
      const h = res && res.hands ? res.hands[k] : '?';
      const b = buffers[h] || [];
      const span = b.length > 1 ? Math.round(b[b.length - 1].t - b[0].t) : 0;
      const sp =
        s && s.spaces
          ? Object.entries(s.spaces)
              .filter(([, v]) => v)
              .map(([k2]) => k2)
              .join('+') || '-'
          : '?';
      return (
        'slot ' +
        s.i +
        ' ' +
        (s.handedness || 'none') +
        (s.hand ? ' hand' : '') +
        ' [' +
        ((s.profiles || []).slice(0, 2).join(',') || '-') +
        '] spaces ' +
        sp +
        ' -> ' +
        h +
        ' (' +
        ((res && res.why && res.why[k]) || '?') +
        ') buf ' +
        b.length +
        '/' +
        span +
        'ms'
      );
    })
    .join('; ');
}

// the Exit pill keeps its wrist through short dropouts. Pure; tests/js/bind.test.mjs.
export const WRIST_GRACE_MS = 400;

export const WRIST_GRACE_FRAMES = 3; // a slow renderer (one frame per 500 ms) must not turn one missed frame into 'lost'

// slot hold: r = wristSlot() result; st = {slot, lostAt} (mutated) -> {slot, held, event: null|'detach'|'reattach'|'hold'}
// A bound slot that goes missing keeps the pill on it for graceMs ('hold'), then the binding is dropped ('detach'); the slot coming back
// (same or another) after a hold or a detach is a 'reattach'.
export function wristHold(st, r, now, graceMs = WRIST_GRACE_MS) {
  const slot = r && r.slot != null ? r.slot : null;
  if (slot != null) {
    const was = st.lostAt != null || (st.slot == null && st.everLost);
    st.slot = slot;
    st.lostAt = null;
    st.everLost = false;
    return { slot, held: false, event: was ? 'reattach' : null };
  }
  if (st.slot == null) return { slot: null, held: false, event: null };
  if (st.lostAt == null) {
    st.lostAt = now;
    st.miss = 1;
    return { slot: st.slot, held: true, event: 'hold' };
  }
  st.miss = (st.miss || 0) + 1;
  if (now - st.lostAt <= graceMs || st.miss < WRIST_GRACE_FRAMES)
    return { slot: st.slot, held: true, event: null };
  st.slot = null;
  st.lostAt = null;
  st.everLost = true;
  return { slot: null, held: false, event: 'detach' };
}

// pose hold: st = {pos, at, was} (mutated); live = the bound slot has a pose this frame, pos its position
// -> {mode: 'live'|'hold'|'lost'|'view', pos}: hold = last pose through one-frame dropouts; lost = it was attached and the pose is gone
// longer than graceMs; view = never attached. Both 'lost' and 'view' draw the pill in the view spot (wristShow): the earlier
// rule "lost = hidden" left the user without an Exit pill whenever the binding stayed lost.
export function wristPlace(st, live, pos, now, graceMs = WRIST_GRACE_MS) {
  if (live && Array.isArray(pos)) {
    st.pos = pos.slice();
    st.at = now;
    st.was = true;
    st.miss = 0;
    return { mode: 'live', pos: st.pos };
  }
  if (!st.was) return { mode: 'view', pos: null };
  st.miss = (st.miss || 0) + 1;
  if (now - st.at <= graceMs || st.miss < WRIST_GRACE_FRAMES) return { mode: 'hold', pos: st.pos };
  return { mode: 'lost', pos: null };
}

// The pill is ALWAYS visible; mode -> where it is drawn ('wrist' = the held or live pose, 'view' = low in the view)
export function wristShow(mode) {
  return { visible: true, spot: mode === 'live' || mode === 'hold' ? 'wrist' : 'view' };
}
