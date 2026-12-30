// ---- logical buttons, physical maps and mode tables ---------------------------------------------------------
// The headset reports its buttons through an emulated gamepad whose physical layout is uncertain; mode tables name LOGICAL buttons and
// one per-device map (prefs.btnPhys, taught in Debug > Tools) resolves each logical button to a physical source.
export const LOGICAL = [
  'R.A',
  'R.B',
  'R.X',
  'R.Y',
  'L.UP',
  'L.DOWN',
  'L.LEFT',
  'L.RIGHT',
  'L.STICK',
  'R.STICK',
  'L.X',
  'L.Y',
];

// The headset as the page really sees it: right = A (b4) and ONE B/X/Y slot (b5), left = TWO slots (the
// D-pad collapses to b4 / b5). The default tables are written on these physical slots: R.A, R.B (= the B/X/Y slot), L.S1 (the left
// slot Teach called UP, else left b4: undo) and L.S2 (the other left slot: hold = lock, grip + it = snap-off), plus the stick clicks. Teach still walks
// LOGICAL; SLOTS is what a table may name.
export const SLOTS = [...LOGICAL, 'L.S1', 'L.S2'];

export const GESTURES = ['press', 'hold', 'grip']; // grip = the same hand's grip held at the press (a combo)

export const PHYS_DEFAULT = {
  'R.A': [{ hand: 'right', b: 4 }],
  'R.B': [{ hand: 'right', b: 5 }],
  'R.X': [{ hand: 'left', b: 4, ifNoDpad: true }],
  'R.Y': [{ hand: 'left', b: 5, ifNoDpad: true }],
  'L.UP': [{ hand: 'left', dpad: 'up' }],
  'L.DOWN': [{ hand: 'left', dpad: 'down' }],
  'L.LEFT': [{ hand: 'left', dpad: 'left' }],
  'L.RIGHT': [{ hand: 'left', dpad: 'right' }],
  'L.STICK': [{ hand: 'left', b: 3 }],
  'R.STICK': [{ hand: 'right', b: 3 }],
  'L.X': [{ hand: 'left', b: 4 }],
  'L.Y': [{ hand: 'left', b: 5 }],
};

// A mode table: slot -> action. A slot is a logical button + gesture (`press` | `hold`); one button has one gesture bound.
export const MODE_TABLES = {
  // the Room panel's own table; the tables of other modes come with their items (xr.modes `buttons`). A press of a button that
  // also has a hold fires on a SHORT release (BTN.longMs); a grip combo is the press with that hand's grip held.
  room: {
    'R.B:press': 'back',
    'R.B:hold': 'recentre',
    'L.STICK:press': 'menu',
    'R.STICK:hold': 'recentre',
  },
};

// The agent view dispatches through the per-hand DEFAULT table above (already physical: b4 talk, b5 short back / long recentre on
// both hands); this is the same thing written as a table (clues, docs). Back never opens or closes the menu.
export const AGENT_TABLE = {
  'R.A:press': 'talk',
  'R.B:press': 'back',
  'R.B:hold': 'recentre',
  'L.S1:press': 'talk',
  'L.S2:press': 'back',
  'L.S2:hold': 'recentre',
  'L.STICK:press': 'menu',
  'R.STICK:hold': 'recentre',
};

const HANDS2 = ['left', 'right'];

const DPAD_DIRS = ['up', 'down', 'left', 'right'];

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Clean a per-device taught map (prefs.btnPhys): known logical names, {hand, b int 0..31} or {hand, dpad}; null = skipped (no such button).
export function cleanPhys(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const logical of LOGICAL) {
    if (!hasOwn(v, logical)) continue;
    const e = v[logical];
    if (e === null) {
      out[logical] = null;
      continue;
    }
    if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
    if (!HANDS2.includes(e.hand)) continue;
    if (Number.isInteger(e.b) && e.b >= 0 && e.b <= 31) out[logical] = { hand: e.hand, b: e.b };
    else if (DPAD_DIRS.includes(e.dpad)) out[logical] = { hand: e.hand, dpad: e.dpad };
  }
  return out;
}

// logical -> [{hand, b | dpad}] (first that exists wins; a guess until taught). taught overrides PHYS_DEFAULT per logical button.
export function physMap(taught) {
  const t = cleanPhys(taught);
  const out = {};
  for (const logical of LOGICAL) {
    if (hasOwn(t, logical)) {
      const e = t[logical];
      out[logical] =
        e === null ? [] : [e.b != null ? { hand: e.hand, b: e.b } : { hand: e.hand, dpad: e.dpad }];
    } else {
      out[logical] = (PHYS_DEFAULT[logical] || []).map((s) =>
        s.b != null
          ? { hand: s.hand, b: s.b, ...(s.ifNoDpad ? { ifNoDpad: true } : {}) }
          : { hand: s.hand, dpad: s.dpad },
      );
    }
  }
  // The button taught as UP is undo in a mode's table and must never hide the panels: the two left slots are PHYSICAL sources.
  // L.S1 = exactly the left source Teach stored for UP (whatever index or d-pad it is: undo), L.S2 = another left source Teach stored
  // for any other button (L.DOWN, L.LEFT, L.RIGHT, L.X, L.Y, R.X, R.Y taught on the left), else the other of b4 / b5. Untaught: b4 / b5.
  const srcOf = (e) => (e.b != null ? { hand: 'left', b: e.b } : { hand: 'left', dpad: e.dpad });
  const isLeftFace = (e) => !!(e && e.hand === 'left' && (e.b == null || ![0, 1, 3].includes(e.b)));
  const up = t['L.UP'];
  const s1 = isLeftFace(up) ? srcOf(up) : { hand: 'left', b: 4 };
  const k1 = physKey('left', s1);
  let s2 = null;
  for (const l of ['L.DOWN', 'L.LEFT', 'L.RIGHT', 'L.X', 'L.Y', 'R.X', 'R.Y']) {
    const e = t[l];
    if (isLeftFace(e) && physKey('left', srcOf(e)) !== k1) {
      s2 = srcOf(e);
      break;
    }
  }
  if (!s2) s2 = { hand: 'left', b: s1.b === 4 ? 5 : 4 };
  out['L.S1'] = [s1];
  out['L.S2'] = [s2];
  return out;
}

export function physKey(hand, src) {
  const h = hand === 'left' || hand === 'right' ? hand : (src && src.hand) || '';
  if (!src) return h + ':?';
  return h + ':' + (src.b != null ? String(src.b) : 'dpad-' + src.dpad);
}

export const parseSlot = (slot) => {
  const s = String(slot == null ? '' : slot);
  const i = s.lastIndexOf(':');
  if (i <= 0) return null;
  const logical = s.slice(0, i),
    gesture = s.slice(i + 1);
  if (!SLOTS.includes(logical) || !GESTURES.includes(gesture)) return null;
  return { logical, gesture };
};

const tableEntries = (table) => {
  if (!table || typeof table !== 'object') return [];
  if (Array.isArray(table)) {
    return table.map((e, i) => {
      if (Array.isArray(e)) return { slot: String(e[0]), action: e[1] };
      if (e && typeof e === 'object')
        return {
          slot: String(e.slot != null ? e.slot : e.key != null ? e.key : e[0]),
          action: e.action != null ? e.action : e[1],
        };
      return { slot: String(e), action: undefined };
    });
  }
  return Object.keys(table).map((slot) => ({ slot, action: table[slot] }));
};

// [] = good. Problems: 'two actions on R.B:press', 'bad slot X', 'bad action on X'. press + hold (+ grip) of one
// button may all be bound (the press fires on a short release), and one action may sit on several slots (recentre on B hold and the
// right stick hold); what is never allowed is two actions on one slot and gesture.
export function checkTable(table) {
  const problems = [];
  const seenSlots = new Set();
  const byAction = new Map();
  const gestures = new Map();
  for (const { slot, action: raw } of tableEntries(table)) {
    let action = raw;
    if (Array.isArray(raw)) {
      if (raw.length > 1) problems.push('two actions on ' + slot);
      action = raw[0];
    }
    if (typeof action !== 'string' || !action) {
      problems.push('bad action on ' + slot);
      continue;
    }
    if (seenSlots.has(slot)) {
      problems.push('two actions on ' + slot);
      continue;
    }
    seenSlots.add(slot);
    const ps = parseSlot(slot);
    if (!ps) {
      problems.push('bad slot ' + slot);
      continue;
    }
    if (!byAction.has(action)) byAction.set(action, []);
    byAction.get(action).push(slot);
    if (!gestures.has(ps.logical)) gestures.set(ps.logical, new Set());
    gestures.get(ps.logical).add(ps.gesture);
  }
  return problems;
}

// Resolve a mode table against a physical map: byPhys Map("hand:b" | "hand:dpad-up" -> {slot, action}); unbound = logicals with no source.
export function resolve(table, phys, opts = {}) {
  const o =
    typeof opts === 'boolean' ? { dpadSeen: opts } : opts && typeof opts === 'object' ? opts : {};
  const dpadSeen = !!(o.dpadSeen != null ? o.dpadSeen : o.dpad);
  let pm = phys;
  if (!pm || typeof pm !== 'object') pm = physMap(null);
  else {
    // accept a raw taught map as well as the result of physMap
    const vals = Object.values(pm);
    if (vals.some((v) => v === null || (v && typeof v === 'object' && !Array.isArray(v))))
      pm = physMap(pm);
  }
  const byPhys = new Map();
  const boundLogical = new Set();
  const unbound = [];
  const aliases = []; // a second logical on a physical source already bound: {slot, action, logical, of, ofLogical, key}
  for (const { slot, action: raw } of tableEntries(table)) {
    if (typeof raw !== 'string' || !raw) continue;
    const ps = parseSlot(slot);
    if (!ps) continue;
    if (byPhys.size && [...byPhys.values()].some((v) => v.slot === slot)) continue; // duplicate slot entry
    const list = Array.isArray(pm[ps.logical]) ? pm[ps.logical] : [];
    let picked = null;
    for (const src of list) {
      if (!src || typeof src !== 'object') continue;
      if (!HANDS2.includes(src.hand)) continue;
      if (src.ifNoDpad && dpadSeen) continue;
      if (src.b != null) {
        if (!Number.isInteger(src.b) || src.b < 0 || src.b > 31) continue;
      } else if (!DPAD_DIRS.includes(src.dpad)) continue;
      picked = src;
      break;
    }
    if (!picked) continue;
    const key = physKey(picked.hand, picked);
    if (byPhys.has(key)) {
      const first = byPhys.get(key);
      const fp = parseSlot(first.slot);
      if (fp && fp.logical !== ps.logical) {
        aliases.push({
          slot,
          action: raw,
          logical: ps.logical,
          of: first.slot,
          ofLogical: fp.logical,
          key,
        });
      } else if (fp && !first.gestures[ps.gesture]) {
        // another gesture of the same button (press / hold / grip)
        first.gestures[ps.gesture] = { slot, action: raw };
      }
      boundLogical.add(ps.logical); // not unbound: it is the same button, only the first binding is live
      continue;
    }
    // { slot, action } = the first binding (the older callers); gestures = every gesture of this physical button
    byPhys.set(key, { slot, action: raw, gestures: { [ps.gesture]: { slot, action: raw } } });
    boundLogical.add(ps.logical);
  }
  for (const { slot } of tableEntries(table)) {
    const ps = parseSlot(slot);
    if (!ps) continue;
    if (!boundLogical.has(ps.logical) && !unbound.includes(ps.logical)) unbound.push(ps.logical);
  }
  unbound.sort((a, b) => SLOTS.indexOf(a) - SLOTS.indexOf(b));
  return { byPhys, unbound, aliases };
}

// the legend line of each alias ('X: alias of B (one button), only B is live')
export function aliasLines(aliases) {
  return (Array.isArray(aliases) ? aliases : [])
    .filter((a) => a && a.logical && a.ofLogical)
    .map(
      (a) =>
        shortLogical(a.logical) +
        ': alias of ' +
        shortLogical(a.ofLogical) +
        ' (one button), only ' +
        shortLogical(a.ofLogical) +
        ' is live',
    );
}

// Short human text for a logical button, e.g. 'A' / 'D-pad left' / 'stick click' and its hand.
export function logicalInfo(logical) {
  const s = String(logical || '');
  const dot = s.indexOf('.');
  const hc = dot > 0 ? s.slice(0, dot).toUpperCase() : '';
  const hand = hc === 'R' ? 'right' : hc === 'L' ? 'left' : '';
  const name = dot > 0 ? s.slice(dot + 1) : s;
  if (name === 'STICK') return { hand, name: 'stick click', label: 'stick click' };
  if (name === 'S1' || name === 'S2') {
    const n = name.slice(1);
    return { hand, name: 'left button ' + n, label: 'left button ' + n, short: 'L' + n };
  }
  if (DPAD_DIRS.includes(name.toLowerCase())) {
    const d = name.toLowerCase();
    return { hand, name: 'D-pad ' + d, label: 'D-pad ' + d, short: d };
  }
  return { hand, name, label: name };
}

export const shortLogical = (logical) => {
  const info = logicalInfo(logical);
  return info.short || info.name;
};

export function teachPrompt(logical) {
  if (!LOGICAL.includes(logical)) return '';
  const info = logicalInfo(logical);
  const something = info.label === 'stick click' ? 'the stick click' : info.label;
  return (
    'Press ' +
    (info.label === 'stick click' ? prettyStick(info) : something) +
    ' on the ' +
    info.hand +
    ' controller (or Skip)'
  );
}

function prettyStick(info) {
  return info.name === 'stick click' ? 'the stick click' : info.name;
}

export function sourceShort(src) {
  if (!src) return '?';
  const hand = src.hand === 'left' ? 'L' : src.hand === 'right' ? 'R' : '?';
  return hand + (src.b != null ? String(src.b) : 'dpad-' + src.dpad);
}

// Migrate the old stored per-action learnings (prefs.btnMap) to the logical physical map (prefs.btnPhys), once.
export function migrateBtnMap(btnMap) {
  const out = {};
  if (!btnMap || typeof btnMap !== 'object' || Array.isArray(btnMap)) return out;
  const used = new Set();
  const put = (logical, hand, raw) => {
    if (!LOGICAL.includes(logical) || !raw || typeof raw !== 'object') return;
    let src = null;
    if (
      raw.b != null &&
      Number.isInteger(Number(raw.b)) &&
      Number(raw.b) >= 0 &&
      Number(raw.b) <= 31
    )
      src = { hand, b: Number(raw.b) };
    else if (DPAD_DIRS.includes(raw.dpad)) src = { hand, dpad: raw.dpad };
    if (!src) return;
    const k = physKey(hand, src);
    if (used.has(k)) return;
    used.add(k);
    out[logical] = src;
  };
  for (const hand of HANDS2) {
    const h = btnMap[hand];
    if (!h || typeof h !== 'object') continue;
    for (const act of ['talk', 'back', 'recentre']) {
      const arr = Array.isArray(h[act]) ? h[act] : [];
      for (const raw of arr) {
        if (!raw || typeof raw !== 'object') continue;
        let logical;
        if (raw.dpad) logical = 'L.' + String(raw.dpad).toUpperCase();
        else if (hand === 'right')
          logical = act === 'talk' ? 'R.A' : act === 'back' ? 'R.B' : 'R.STICK';
        else logical = act === 'talk' ? 'L.X' : act === 'back' ? 'L.Y' : 'L.STICK';
        const before = Object.keys(out).length;
        put(logical, hand, raw);
        if (Object.keys(out).length > before) break;
      }
    }
  }
  return out;
}

// The logical button already taught to this physical source (null = free). Only explicit taught entries count (defaults are aliases).
export function physOwner(taught, hand, src, exceptLogical = null) {
  const t = cleanPhys(taught);
  const k = physKey(hand, src);
  for (const l of LOGICAL) {
    if (l === exceptLogical) continue;
    const e = t[l];
    if (!e) continue;
    if (physKey(e.hand, e) === k) return l;
  }
  return null;
}

// Teach one logical button. never refused for a source another button already has: the headset's controllers deliver X, Y and B as ONE physical
// button, so the result lists `also` (the logical buttons that share it, "also pressed: ...") and keeps both (an alias). `reassign` takes the source away
// from them instead (their entries become null = "not on this controller").
export function assignPhys(taught, logical, hand, src, opts = {}) {
  if (!LOGICAL.includes(logical)) return { ok: false, why: 'Unknown button ' + logical };
  if (!src || typeof src !== 'object' || !HANDS2.includes(hand))
    return { ok: false, why: 'Bad source' };
  let clean = null;
  if (src.b != null && Number.isInteger(src.b) && src.b >= 0 && src.b <= 31)
    clean = { hand, b: src.b };
  else if (DPAD_DIRS.includes(src.dpad)) clean = { hand, dpad: src.dpad };
  if (!clean) return { ok: false, why: 'Bad source' };
  const out = cleanPhys(taught);
  const k = physKey(hand, clean);
  const also = LOGICAL.filter((l) => l !== logical && out[l] && physKey(out[l].hand, out[l]) === k);
  if (opts && opts.reassign) for (const l of also) out[l] = null;
  out[logical] = clean;
  return { ok: true, taught: out, also };
}
