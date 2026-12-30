// The hand binder. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bindHands, sideOf, bindLine } from '../../src/orberad_xr/static/input/bind.js';

const HEAD = { pos: [0, 1.6, 0], yaw: 0 };
const L = { name: 'left-ctrl' },
  R = { name: 'right-ctrl' },
  HR = { name: 'right-hand' };
const slot = (i, src, handedness, pos = null) => ({ i, src, handedness, pos });

test('handedness decides, whatever the slot order', () => {
  assert.deepEqual(bindHands([slot(0, L, 'left'), slot(1, R, 'right')], new Map(), HEAD).hands, [
    'left',
    'right',
  ]);
  assert.deepEqual(
    bindHands([slot(0, R, 'right'), slot(1, L, 'left')], new Map(), HEAD).hands,
    ['right', 'left'],
    'scrambled',
  );
});

test('a reorder mid-session changes nothing; the sticky map follows the sources', () => {
  let r = bindHands([slot(0, L, 'left'), slot(1, R, 'right')], new Map(), HEAD);
  r = bindHands([slot(0, R, 'right'), slot(1, L, 'left')], r.sticky, HEAD);
  assert.deepEqual(r.hands, ['right', 'left']);
  assert.equal(r.sticky.get(L), 'left');
  assert.equal(r.sticky.get(R), 'right');
});

test('handedness none: the hand it had (sticky), else by position left/right of the head', () => {
  let r = bindHands([slot(0, L, 'left'), slot(1, R, 'right')], new Map(), HEAD);
  r = bindHands([slot(0, L, 'none'), slot(1, R, 'none')], r.sticky, HEAD);
  assert.deepEqual(r.hands, ['left', 'right'], 'sticky');
  assert.deepEqual(r.why, ['sticky', 'sticky']);
  // never seen before, no handedness: placed by position (slot 0 is on the RIGHT of the head here)
  const a = { n: 1 },
    b = { n: 2 };
  const p = bindHands(
    [slot(0, a, 'none', [0.3, 1.2, -0.3]), slot(1, b, null, [-0.3, 1.2, -0.3])],
    new Map(),
    HEAD,
  );
  assert.deepEqual(p.hands, ['right', 'left']);
  assert.deepEqual(p.why, ['position', 'position']);
  // the head turned 90 degrees left (yaw +pi/2, looking down -X): +Z is now its left... a point at -Z is on its right
  assert.equal(sideOf([0, 1.2, -0.4], { pos: [0, 1.6, 0], yaw: Math.PI / 2 }), 'right');
});

test('two sources with the same handedness (a controller and a hand): the sticky one keeps it, the other gets the other hand', () => {
  let r = bindHands([slot(0, L, 'left'), slot(1, R, 'right')], new Map(), HEAD);
  // slot 0 now reports a right HAND while slot 1 still has the right controller
  r = bindHands(
    [slot(0, HR, 'right', [-0.3, 1.2, -0.3]), slot(1, R, 'right', [0.3, 1.2, -0.3])],
    r.sticky,
    HEAD,
  );
  assert.deepEqual(r.hands, ['left', 'right']);
  assert.notEqual(r.hands[0], r.hands[1]);
});

test('null sources and a source swapped in mid-session', () => {
  let r = bindHands([slot(0, null, null), slot(1, R, 'right')], new Map(), HEAD);
  assert.deepEqual(r.hands, ['left', 'right']);
  r = bindHands([slot(0, L, 'left'), slot(1, null, null)], r.sticky, HEAD);
  assert.deepEqual(r.hands, ['left', 'right']);
  r = bindHands([], new Map(), HEAD);
  assert.deepEqual(r.hands, []);
  assert.match(
    bindLine(
      [
        {
          i: 0,
          handedness: 'left',
          profiles: ['oculus-touch'],
          spaces: { grip: true, ray: true, wrist: false },
        },
      ],
      { hands: ['left'], why: ['handedness'] },
      { left: [{ t: 0 }, { t: 120 }] },
    ),
    /slot 0 left \[oculus-touch\] spaces grip\+ray -> left \(handedness\) buf 2\/120ms/,
  );
});

// The Exit pill follows only the source's OWN handedness; fallbacks never count.
import { wristSlot } from '../../src/orberad_xr/static/input/bind.js';

test('wristSlot takes a live source whose own handedness is want, never a fallback slot', () => {
  // the left source is missing for a period: never slot 1 (the right controller)
  const missing = wristSlot(
    [
      { i: 0, handedness: 'left', live: false, pure: false },
      { i: 1, handedness: 'right', live: true, pure: false },
    ],
    'left',
    null,
  );
  assert.deepEqual(missing, { slot: null, why: 'missing' });
  // swapped order: the left source is in slot 1
  assert.deepEqual(
    wristSlot(
      [
        { i: 0, handedness: 'right', live: true, pure: false },
        { i: 1, handedness: 'left', live: true, pure: false },
      ],
      'left',
      null,
    ),
    { slot: 1, why: 'handedness' },
  );
  // a 'none' handedness slot sits physically on the left; the right controller is in the other slot
  assert.deepEqual(
    wristSlot(
      [
        { i: 0, handedness: 'none', live: true, pure: true },
        { i: 1, handedness: 'right', live: true, pure: false },
      ],
      'left',
      null,
    ),
    { slot: null, why: 'missing' },
  );
  assert.deepEqual(
    wristSlot(
      [
        { i: 0, handedness: 'none', live: true, pure: true },
        { i: 1, handedness: 'right', live: true, pure: false },
      ],
      'right',
      null,
    ),
    { slot: 1, why: 'handedness' },
  );
  // a controller and a hand both report 'left': the previous slot is kept, else the controller (pure false), else the first
  const both = [
    { i: 0, handedness: 'left', live: true, pure: true },
    { i: 1, handedness: 'left', live: true, pure: false },
  ];
  assert.deepEqual(wristSlot(both, 'left', null), { slot: 1, why: 'handedness (controller)' });
  assert.deepEqual(wristSlot(both, 'left', 0), { slot: 0, why: 'handedness (prev)' });
  assert.deepEqual(wristSlot(both, 'left', 1), { slot: 1, why: 'handedness (prev)' });
  const pureBoth = [
    { i: 0, handedness: 'left', live: true, pure: true },
    { i: 1, handedness: 'left', live: true, pure: true },
  ];
  assert.deepEqual(wristSlot(pureBoth, 'left', null), { slot: 0, why: 'handedness' });
  assert.deepEqual(wristSlot(pureBoth, 'left', 1), { slot: 1, why: 'handedness (prev)' });
  // unknown / absent want and empty slots
  assert.deepEqual(wristSlot([], 'left'), { slot: null, why: 'missing' });
  assert.deepEqual(wristSlot([{ i: 0, handedness: 'right', live: true }], 'left'), {
    slot: null,
    why: 'missing',
  });
});

import { wristHold, wristPlace, WRIST_GRACE_MS } from '../../src/orberad_xr/static/input/bind.js';

// a sequence of source lists (reorder, dropout, handedness 'none', hand<->controller) through wristSlot + wristHold
test('the pill slot holds through a one-frame dropout, detaches after the grace and reattaches', () => {
  const st = { slot: null, lostAt: null },
    ev = [];
  let prev = null,
    t = 0;
  const step = (slots, dt = 11) => {
    t += dt;
    const r = wristSlot(slots, 'left', prev);
    const h = wristHold(st, r, t);
    prev = h.slot;
    if (h.event) ev.push(h.event);
    return h.slot;
  };
  const C = (i, handedness, live = true, pure = false) => ({ i, handedness, live, pure });
  assert.equal(step([C(0, 'left'), C(1, 'right')]), 0);
  assert.equal(
    step([C(0, 'left', false), C(1, 'right')]),
    0,
    'one frame without a pose holds the slot',
  );
  assert.equal(step([C(0, 'left'), C(1, 'right')]), 0);
  assert.deepEqual(ev, ['hold', 'reattach']);
  assert.equal(step([C(0, 'none'), C(1, 'right')]), 0, 'handedness none for a frame holds');
  assert.equal(step([C(0, 'left'), C(1, 'right')]), 0);
  assert.equal(step([C(0, 'right'), C(1, 'left')]), 1, 'reorder follows the left source');
  assert.equal(
    step([C(0, 'right'), C(1, 'left', true, true)]),
    1,
    'controller -> hand keeps the slot',
  );
  assert.equal(
    step([C(0, 'right'), C(1, 'left', true, false)]),
    1,
    'hand -> controller keeps the slot',
  );
  ev.length = 0;
  assert.equal(step([C(0, 'right')], 100), 1, 'the list lost the left source: held');
  assert.equal(step([C(0, 'right')], 200), 1);
  assert.equal(
    step([C(0, 'right')], 300),
    null,
    'past the grace (time and frames) the binding drops',
  );
  assert.equal(step([C(0, 'right')], 300), null);
  assert.deepEqual(ev, ['hold', 'detach']);
  assert.equal(step([C(0, 'right'), C(1, 'left')]), 1);
  assert.equal(ev.at(-1), 'reattach');
  assert.ok(WRIST_GRACE_MS >= 200 && WRIST_GRACE_MS <= 1000);
});

test('wristPlace holds the last pose, is lost after the grace, view before the first attach', () => {
  const st = { pos: null, at: 0, was: false };
  assert.equal(wristPlace(st, false, null, 0).mode, 'view');
  assert.deepEqual(wristPlace(st, true, [1, 2, 3], 10), { mode: 'live', pos: [1, 2, 3] });
  assert.deepEqual(wristPlace(st, false, null, 21), { mode: 'hold', pos: [1, 2, 3] });
  assert.equal(wristPlace(st, false, null, 10 + WRIST_GRACE_MS).mode, 'hold');
  assert.equal(wristPlace(st, false, null, 11 + WRIST_GRACE_MS).mode, 'lost');
  // slow frames: two missed frames far apart in time are still a dropout, the third is a loss
  const slow = { pos: null, at: 0, was: false };
  wristPlace(slow, true, [0, 0, 0], 0);
  assert.equal(wristPlace(slow, false, null, 900).mode, 'hold');
  assert.equal(wristPlace(slow, false, null, 1800).mode, 'hold');
  assert.equal(wristPlace(slow, false, null, 2700).mode, 'lost');
  assert.deepEqual(wristPlace(st, true, [4, 5, 6], 5000), { mode: 'live', pos: [4, 5, 6] });
});

import { wristShow, bindHands as bindH } from '../../src/orberad_xr/static/input/bind.js';

test('the pill is never hidden: lost and never-attached both draw it in the view spot', () => {
  assert.deepEqual(wristShow('live'), { visible: true, spot: 'wrist' });
  assert.deepEqual(wristShow('hold'), { visible: true, spot: 'wrist' });
  assert.deepEqual(wristShow('lost'), { visible: true, spot: 'view' });
  assert.deepEqual(wristShow('view'), { visible: true, spot: 'view' });
});

test('a slot the binder gave the hand carries the pill while its own handedness reads none; never one that says the other hand', () => {
  const S = (i, handedness, bound, live = true) => ({ i, handedness, bound, live });
  assert.deepEqual(wristSlot([S(0, 'none', 'left'), S(1, 'right', 'right')], 'left'), {
    slot: 0,
    why: 'bound',
  });
  assert.deepEqual(wristSlot([S(0, null, 'left'), S(1, 'right', 'right')], 'left'), {
    slot: 0,
    why: 'bound',
  });
  assert.deepEqual(wristSlot([S(0, 'right', 'left'), S(1, 'right', 'right')], 'left'), {
    slot: null,
    why: 'missing',
  });
  assert.deepEqual(wristSlot([S(0, 'none', 'left', false), S(1, 'right', 'right')], 'left'), {
    slot: null,
    why: 'missing',
  });
  assert.deepEqual(
    wristSlot([S(0, 'left', 'right'), S(1, 'none', 'left')], 'left'),
    { slot: 0, why: 'handedness' },
    'own handedness first',
  );
});

// A headset-like run: two controllers that carry an XRHand (hand: true, 7 buttons), the left one moving; one-frame pose dropouts, a
// source list change that swaps the slots, a 2 s stretch where the left source reads handedness 'none', a 1.5 s loss of the left
// controller. The whole chain (bindHands -> wristSlot -> wristHold -> wristPlace -> wristShow) runs at 72 Hz for 10 s.
test('on a headset-like source list over 10 s the pill is visible every frame and on the wrist whenever the left controller is live', () => {
  const left = { name: 'L', hand: true },
    right = { name: 'R', hand: true };
  let sticky = new Map();
  const hold = { slot: null, lostAt: null, everLost: false },
    pose = { pos: null, at: 0, was: false };
  let prev = null,
    wrong = 0,
    hidden = 0,
    onWristLive = 0,
    liveFrames = 0;
  for (let t = 0; t < 10000; t += 1000 / 72) {
    const swapped = t >= 3000; // a source list change: three.js gave them the other slots
    const none = t >= 4500 && t < 6500; // the left source reads 'none'
    const gone = t >= 8000 && t < 9500; // the left controller lost (tracking, put down)
    const drop = Math.floor(t / 16.7) % 50 === 7; // a one-frame pose dropout now and then
    const lx = -0.25 + 0.1 * Math.cos(t / 500),
      ly = 1.1 + 0.05 * Math.sin(t / 300);
    const lSrc = {
      src: left,
      handedness: none ? 'none' : 'left',
      pos: [lx, ly, -0.3],
      live: !gone && !drop,
    };
    const rSrc = { src: right, handedness: 'right', pos: [0.25, 1.1, -0.3], live: true };
    const order = swapped ? [rSrc, lSrc] : [lSrc, rSrc];
    const slots = order.map((s, i) => ({
      i,
      src: s.src,
      handedness: s.handedness,
      pos: s.pos,
      live: s.live,
    }));
    const b = bindH(slots, sticky, { pos: [0, 1.6, 0], yaw: 0 });
    sticky = b.sticky;
    const r = wristSlot(
      slots.map((s, i) => ({ ...s, pure: false, bound: b.hands[i] })),
      'left',
      prev,
    );
    const h = wristHold(hold, r, t);
    prev = h.slot;
    const s = h.slot == null ? null : slots[h.slot];
    if (s && s.src !== left) wrong++;
    const pl = wristPlace(
      pose,
      !!(s && s.live),
      s && s.live ? [s.pos[0], s.pos[1] + 0.06, s.pos[2]] : null,
      t,
    );
    const show = wristShow(pl.mode);
    if (!show.visible) hidden++;
    if (lSrc.live) {
      liveFrames++;
      if (show.spot === 'wrist' && pl.pos && Math.abs(pl.pos[0] - lx) < 0.05) onWristLive++;
    }
  }
  assert.equal(hidden, 0, 'never hidden');
  assert.equal(wrong, 0, 'never on the right controller');
  assert.ok(
    onWristLive / liveFrames > 0.97,
    'on the moving left wrist ' + onWristLive + '/' + liveFrames,
  );
});

// The runtime replaces both sources with NEW objects in one change; three.js gives
// the new RIGHT controller slot 0 before either reports a handedness or a pose. The slot-order guess must not make it 'left' for the
// pill (the bound fallback put the Exit pill on the right controller until the 5 s tick), nor be remembered as sticky; once the
// handedness arrives in place the next bind (bindKey changed) puts every hand back on its own controller.
import { bindKey } from '../../src/orberad_xr/static/input/bind.js';
test('new sources in swapped slots without handedness: no trusted guess, the pill never on the right controller', () => {
  const L0 = { n: 'L0' },
    R0 = { n: 'R0' },
    L1 = { n: 'L1' },
    R1 = { n: 'R1' };
  let r = bindHands([slot(0, L0, 'left'), slot(1, R0, 'right')], new Map(), HEAD, new Map());
  assert.deepEqual(r.trusted, [true, true]);
  // the change: slot 0 = the new right controller, slot 1 = the new left one, both 'none', no pose yet
  const ns = [slot(0, R1, 'none'), slot(1, L1, 'none')];
  const g = bindHands(ns, r.sticky, HEAD, r.trust);
  assert.deepEqual(g.why, ['slot', 'slot']);
  assert.deepEqual(g.trusted, [false, false], 'a slot-order guess is never trusted');
  assert.equal(g.sticky.size, 0, 'nor remembered');
  const pill = wristSlot(
    ns.map((s, k) => ({
      i: k,
      handedness: s.handedness,
      live: true,
      bound: g.hands[k],
      trusted: g.trusted[k],
    })),
    'left',
    0,
  );
  assert.equal(pill.slot, null, 'slot 0 holds the RIGHT controller: no pill there');
  // the key changes when the handedness arrives (in place, no event) or a guessed slot gets its pose
  const k0 = bindKey(
    ns.map((s) => ({ handedness: s.handedness, live: false })),
    g.why,
  );
  assert.notEqual(
    bindKey(
      [
        { handedness: 'right', live: false },
        { handedness: 'none', live: false },
      ],
      g.why,
    ),
    k0,
  );
  assert.notEqual(
    bindKey(
      [
        { handedness: 'none', live: true },
        { handedness: 'none', live: false },
      ],
      g.why,
    ),
    k0,
  );
  const f = bindHands([slot(0, R1, 'right'), slot(1, L1, 'left')], g.sticky, HEAD, g.trust);
  assert.deepEqual(f.hands, ['right', 'left']);
  assert.deepEqual(f.trusted, [true, true]);
  // later 'none' again: the trusted sticky hand (from its own handedness) keeps the pill on the left controller
  const n2 = bindHands([slot(0, R1, 'none'), slot(1, L1, 'none')], f.sticky, HEAD, f.trust);
  assert.deepEqual(n2.hands, ['right', 'left']);
  assert.deepEqual(n2.trusted, [true, true]);
  assert.equal(
    wristSlot(
      [
        { i: 0, handedness: 'none', live: true, bound: 'right', trusted: true },
        { i: 1, handedness: 'none', live: true, bound: 'left', trusted: true },
      ],
      'left',
    ).slot,
    1,
  );
});
