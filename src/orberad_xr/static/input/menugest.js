// the menu gesture is BOTH thumbstick clicks together. Pure state machine, no DOM:
// `step(st, inp, P)` is called every frame with {now, left, right (stick click pressed), blocked}; it returns {st, fire, rescue}.
// Both clicks must land within P.stickMs of each other and then stay down P.holdMs; a `blocked` frame (blockOf: a grip or a trigger
// down, a stick that moves something) at ANY frame of the press spoils the toggle until both sticks are up again, so it cannot fire
// during manipulation. Both sticks held P.rescueMs fire `rescue` once per press whatever blocked it (the menu in front and the
// Exit pill started over: the user can never be locked out by a stale hold).
// ONE stick's short click also toggles (`clickStep`): up within clickMaxMs, the stick near its centre (deflection below centerFrac
// the whole press, so a push while clicking for a move does nothing), the other stick never down, nothing blocked. It fires on release.
export const MENUG = {
  stickMs: 250,
  holdMs: 150,
  rescueMs: 1200,
  clickMaxMs: 350,
  centerFrac: 0.4,
};

export function clickBegin() {
  return { on: false, t0: 0, bad: false, why: null };
}

// One hand: {now, down (stick click pressed), defl (stick deflection 0..1), blocked, other (the other stick is down)} -> {st, fire}.
// A press is judged at every frame; releasing a clean short one fires. A press that outlives clickMaxMs is spoiled (a hold: recenter).
export function clickStep(st, inp, P = MENUG) {
  const s = st || clickBegin();
  const now = Number(inp && inp.now) || 0;
  if (!(inp && inp.down)) {
    const fire = !!(s.on && !s.bad && now - s.t0 < P.clickMaxMs);
    return { st: clickBegin(), fire, why: s.on && !fire ? s.why || 'long' : null };
  }
  const n = s.on ? { ...s } : { on: true, t0: now, bad: false };
  const why = inp.blocked
    ? 'blocked'
    : inp.other
      ? 'other stick'
      : !(Number(inp.defl) < P.centerFrac)
        ? 'stick pushed'
        : now - n.t0 >= P.clickMaxMs
          ? 'long'
          : null;
  if (why) {
    n.bad = true;
    if (!n.why) n.why = why;
  }
  return { st: n, fire: false };
}

export function begin() {
  return { l: 0, r: 0, bad: false, fired: false, both: 0, rescued: false };
}

export function step(st, inp, P = MENUG) {
  const s = st || begin();
  const now = Number(inp && inp.now) || 0;
  const l = !!(inp && inp.left),
    r = !!(inp && inp.right);
  if (!l && !r) return { st: begin(), fire: false, rescue: false };
  const n = {
    ...s,
    l: l ? s.l || now : 0,
    r: r ? s.r || now : 0,
    bad: s.bad || !!(inp && inp.blocked),
    fired: s.fired,
  };
  n.both = l && r ? s.both || now : 0;
  let rescue = false;
  const rescueMs = Number.isFinite(P.rescueMs) ? P.rescueMs : MENUG.rescueMs;
  if (n.both && !n.rescued && now - n.both >= rescueMs) {
    n.rescued = true;
    rescue = true;
  }
  if (n.bad || n.fired || !l || !r) return { st: n, fire: false, rescue };
  if (Math.abs(n.l - n.r) > P.stickMs)
    n.bad = true; // one click long before the other: not a double press
  else if (now - Math.max(n.l, n.r) >= P.holdMs) {
    n.fired = true;
    return { st: n, fire: true, rescue };
  }
  return { st: n, fire: false, rescue };
}

// the owner of a stick that is not a held panel, a drag or the scrolling is a room tool or a kind's layer
export const roomOwnsStick = (owner) =>
  typeof owner === 'string' && !!owner && !['panel', 'drag', 'scroll'].includes(owner);

// what blocks the toggle, from what the hands do THIS frame. hands: [{hand, pad (has a gamepad), trig, grip (pressed now),
// stickMoving (deflected now), owner (stickOwner), holds (some held state names this hand)}] -> a reason string or null.
// A controller's held object, panel grab or two-hand gesture always has its grip or trigger down, so a hold whose buttons are all up is
// stale state (a lost squeezeend, a grab that was never ended) and does not count; an open menu or a panel under the ray never does.
// Only a pure hand (no gamepad: no buttons to read) is judged by its hold. A stick deflected while a room tool owns it moves
// something (far placement, a held point); 'panel' and 'drag' owners need a grip or trigger, which is judged already.
export function blockOf(hands) {
  for (const h of Array.isArray(hands) ? hands : []) {
    if (!h) continue;
    const who = h.hand || '?';
    if (h.trig) return who + ' trigger down';
    if (h.grip) return who + ' grip down';
    if (!h.pad && h.holds) return who + ' hand holds something';
    if (h.stickMoving && roomOwnsStick(h.owner)) return who + ' stick moves ' + h.owner;
  }
  return null;
}
