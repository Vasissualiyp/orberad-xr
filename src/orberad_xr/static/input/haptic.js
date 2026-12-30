import { actuatorOf, methodsOf, padShape, playWith } from './actuator.js';

// Controller haptics. One table of named events -> {v intensity 0..1, ms, n pulses, gap between
// pulses, min ms per hand}, one driver that finds the actuator per controller (methodsOf: hapticActuators pulse, vibrationActuator
// dual-rumble / trigger-rumble, navigator gamepad navpad) and a per-hand rate limiter (no spam while a ray sweeps fast over things).
// The pulse goes to the hand involved. Debug > Tuning > Haptics: a master switch, a gain and one intensity row per event (HAP table,
// tuning rows, tuning.py TUNING). Pure apart from the driver's actuator calls; tests/js/haptic.test.mjs.
//
// An agent and a group sphere feel different, so the hand knows which it is about to grab: an agent is a sharp, strong double tick
// (`agent`: 0.6, 25 ms, twice), a sphere a soft, longer single pulse (`sphere`: 0.25, 40 ms); both fire on hover ENTER of that target
// kind (per hand) and again on the grab (`grabAgent` / `grabSphere`).

// name -> [v, ms, pulses, gapMs (between pulses), minMs (per hand, this event)]
export const EVENTS = {
  hover: [0.08, 8, 1, 0, 80], // a panel control lit by the ray (ui/feedback.js)
  press: [0.3, 15, 1, 0, 0], // a panel button pressed
  detent: [0.12, 6, 1, 0, 30],
  arm: [0.5, 30, 1, 0, 0],
  confirm: [0.6, 40, 1, 0, 0],
  target: [0.12, 8, 1, 0, 60], // a new highlight that is neither an agent nor a sphere (a panel, a room object, a project)
  agent: [0.6, 25, 2, 55, 120], // hover enter on an agent: sharp double tick
  sphere: [0.25, 40, 1, 0, 120], // hover enter on a group sphere: soft and longer
  grab: [0.4, 25, 1, 0, 0], // a panel / room object / other grab
  grabAgent: [0.65, 22, 2, 50, 0],
  grabSphere: [0.35, 45, 1, 0, 0],
  grab2: [0.5, 30, 1, 0, 0], // the second hand joins (two-hand scale / turn / resize)
  carry: [0.03, 6, 1, 0, 160], // very light while something is held (optional, `carry` 0 = off)
  release: [0.3, 20, 1, 0, 0],
  throw: [0.7, 45, 1, 0, 0], // a throw / fling launch
  pull: [0.8, 60, 1, 0, 0], // a pull to the user (Alyx / Gravity flick)
  home: [0.7, 50, 1, 0, 0], // sent back home
  land: [0.22, 25, 1, 0, 0], // a thrown / pulled object arrives
  limit: [0.6, 25, 1, 0, 120], // a resize hit its hard limit
  refuse: [0.25, 12, 2, 60, 150], // an error / refused action: double pulse
  menu: [0.45, 30, 1, 0, 200], // the menu toggled
};

export const NAMES = Object.freeze(Object.keys(EVENTS));

// the Tuning table: on 0/1, gain 0.25..2, carry 0/1, the minimum pulse duration / strength, and one intensity per event (`<event>V`);
// defaults are EVENTS' intensities
export const HAP = {
  on: 1,
  gain: 1,
  carry: 1,
  minMs: 25,
  minV: 0.12,
  ...Object.fromEntries(NAMES.map((n) => [n + 'V', EVENTS[n][0]])),
};

export const TUNE_ROWS = [
  ['hap.on', 'HAP', 'on', 0, 1, 1, 'Haptics on (1) / off (0)', 'Haptics'],
  ['hap.gain', 'HAP', 'gain', 0.25, 2, 0.05, 'Haptic strength (gain)', 'Haptics'],
  ['hap.carry', 'HAP', 'carry', 0, 1, 1, 'Light pulse while carrying', 'Haptics'],
  ['hap.minMs', 'HAP', 'minMs', 5, 100, 1, 'Shortest pulse (ms, not hover / carry)', 'Haptics'],
  ['hap.minV', 'HAP', 'minV', 0, 1, 0.01, 'Weakest pulse (strength, not hover / carry)', 'Haptics'],
  ...NAMES.map((n) => [
    'hap.' + n,
    'HAP',
    n + 'V',
    0,
    1,
    0.01,
    'Pulse: ' +
      n +
      (n === 'agent' ? ' (hover an agent)' : n === 'sphere' ? ' (hover a sphere)' : ''),
    'Haptics',
  ]),
];

export const METHODS = ['pulse', 'rumble', 'trigger', 'navpad'];

export const SAME_HAND_MS = 25; // a weaker pulse within this of a stronger one on the same hand is dropped (they would blur together)

const SUCCESS = new Set(['complete', 'preempted', 'true', 'completed', 'success']);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

const RL = (hand) => (hand === 'left' ? 'L' : 'R');

export const resultText = (r) => {
  if (typeof r === 'string') return r;
  if (r === true) return 'true';
  if (r === false) return 'false';
  if (r == null) return 'undefined';
  return String(r);
};

const isOkResult = (r) => SUCCESS.has(resultText(r).toLowerCase());

export const errText = (err) => {
  const msg = err && err.message != null ? String(err.message) : '';
  if (/invalid-parameter/i.test(msg)) return 'invalid-parameter';
  if (err && err.name && err.name !== 'Error') return String(err.name);
  return 'error ' + (msg || String(err));
};

// event name + prefs -> [{v, ms, at}] (at = ms after now); [] = nothing
export function pulsesFor(name, prefs = HAP, scale = 1) {
  const e = EVENTS[name];
  if (!e || !prefs || !prefs.on) return [];
  if (name === 'carry' && !prefs.carry) return [];
  const v0 = fin(prefs[name + 'V']) ? prefs[name + 'V'] : e[0];
  const gain = fin(prefs.gain) ? clamp(prefs.gain, 0.25, 2) : 1;
  const v = Math.round(clamp(v0 * gain * (fin(scale) ? scale : 1), 0, 1) * 1000) / 1000;
  if (v <= 0) return [];
  return Array.from({ length: e[2] }, (_, i) => ({ v, ms: e[1], at: i * (e[1] + e[3]) }));
}

// the kind of a highlighted / grabbed target -> its event
export function kindEvent(kind, grab = false) {
  if (kind === 'agent') return grab ? 'grabAgent' : 'agent';
  if (kind === 'group' || kind === 'sphere') return grab ? 'grabSphere' : 'sphere';
  return grab ? 'grab' : 'target';
}

// The per-hand limiter: { allow(hand, name, v, now) -> bool }. An event repeats on a hand no sooner than its minMs; a weaker pulse right
// after a stronger one on the same hand is dropped.
export function createLimiter() {
  const last = {}; // hand -> { name -> at, _at, _v, _until }
  return {
    allow(hand, name, v, now) {
      const h = last[hand] || (last[hand] = {});
      const e = EVENTS[name];
      if (!e) return false;
      if (e[4] > 0 && h[name] != null && now - h[name] < e[4]) return false;
      if (h._until != null && now < h._until && now - h._at < SAME_HAND_MS && v < h._v)
        return false;
      h[name] = now;
      h._at = now;
      h._v = v;
      h._until = now + e[1];
      return true;
    },
    reset() {
      for (const k of Object.keys(last)) delete last[k];
    },
  };
}

// The host's haptics: `padOf(hand)` -> the hand's gamepad (or null), `sources()` the session's inputSources (for the handedness fallback),
// `log(kind, line)` the Debug log, `now()`, `schedule(fn, ms)`, `prefs` (HAP), `navPads()` the navigator gamepads.
// { emit, raw, hover, grab, frame, stats, line, test }
export function createHaptics({
  padOf,
  sources = () => [],
  log = () => {},
  now = () => Date.now(),
  schedule = (fn, ms) => setTimeout(fn, ms),
  prefs = HAP,
  navPads = () => [],
} = {}) {
  const lim = createLimiter();
  const seen = new WeakSet();
  const hoverKind = {}; // hand -> the kind:id its ray / tip last highlighted
  const st = { pulses: 0, byEvent: {}, limited: 0, none: 0, last: [] };
  const HS = {};
  for (const hand of ['left', 'right'])
    HS[hand] = {
      pad: null,
      gen: 0,
      methods: null,
      chosen: null,
      confirmed: false,
      confirmRes: null,
      lastRes: null,
      tried: [],
      failed: [],
      shape: padShape(null),
    };

  const sourceList = () => {
    let list = null;
    try {
      list = typeof sources === 'function' ? sources() : sources;
    } catch {
      list = null;
    }
    if (!list) return [];
    try {
      return Array.from(list).filter(Boolean);
    } catch {
      return [];
    }
  };
  const resolvePad = (hand) => {
    let pad = null;
    try {
      pad = typeof padOf === 'function' ? padOf(hand) : null;
    } catch {
      pad = null;
    }
    const list = sourceList();
    let sessionPad = null;
    for (const src of list) {
      let hd = null,
        gp = null;
      try {
        hd = src.handedness;
      } catch {
        hd = null;
      }
      try {
        gp = src.gamepad;
      } catch {
        gp = null;
      }
      if (hd === hand && gp) {
        sessionPad = gp;
        break;
      }
    }
    if (
      sessionPad &&
      (!pad ||
        !list.some((src) => {
          try {
            return src.gamepad === pad;
          } catch {
            return false;
          }
        }))
    )
      pad = sessionPad;
    return pad || null;
  };
  const syncPad = (hand, pad) => {
    const hs = HS[hand];
    if (hs.pad === pad && (pad == null || hs.methods)) return hs;
    hs.pad = pad || null;
    hs.gen++;
    hs.methods = null;
    hs.chosen = null;
    hs.confirmed = false;
    hs.confirmRes = null;
    hs.lastRes = null;
    hs.tried = [];
    hs.failed = [];
    hs.shape = padShape(hs.pad);
    if (hs.pad) {
      const nav = typeof navPads === 'function' ? navPads() : navPads;
      hs.methods = methodsOf(hs.pad, nav, hand);
      const first = hs.methods.find((m) => m.ok);
      if (first) {
        hs.chosen = first.how;
        hs.tried = [first.how];
      }
    }
    return hs;
  };
  const chooseMethod = (hand, hs) => {
    if (!hs.pad) return null;
    if (!hs.methods) {
      const nav = typeof navPads === 'function' ? navPads() : navPads;
      hs.methods = methodsOf(hs.pad, nav, hand);
    }
    if (
      hs.chosen &&
      !hs.failed.includes(hs.chosen) &&
      hs.methods.some((m) => m.how === hs.chosen && m.ok)
    )
      return hs.chosen;
    const next = hs.methods.find((m) => m.ok && !hs.failed.includes(m.how));
    if (!next) {
      hs.chosen = null;
      return null;
    }
    hs.chosen = next.how;
    if (!hs.tried.includes(next.how)) hs.tried.push(next.how);
    return next.how;
  };
  const onMethodResult = (hand, pad, how, gen, res) => {
    const hs = HS[hand];
    if (!hs || hs.gen !== gen || hs.pad !== pad) return;
    hs.lastRes = res;
    if (isOkResult(res)) {
      if (hs.chosen === how) {
        hs.confirmed = true;
        hs.confirmRes = res;
        log('haptic', 'haptic ' + RL(hand) + ': ' + how + ' ok (' + res + ')');
      }
      return;
    }
    if (!hs.failed.includes(how)) hs.failed.push(how);
    const nav = typeof navPads === 'function' ? navPads() : navPads;
    if (!hs.methods) hs.methods = methodsOf(pad, nav, hand);
    const next = hs.methods.find((m) => m.ok && !hs.failed.includes(m.how));
    if (hs.chosen === how) hs.chosen = next ? next.how : null;
    if (next && !hs.tried.includes(next.how)) hs.tried.push(next.how);
    log(
      'haptic',
      'haptic ' + RL(hand) + ': ' + how + ' -> ' + res + ', next ' + (next ? next.how : 'none'),
    );
  };
  const fire = (hand, v, ms, name, skipMin = false) => {
    const handOk = hand === 'left' || hand === 'right';
    const pad = handOk ? resolvePad(hand) : null;
    const hs = handOk ? syncPad(hand, pad) : null;
    let vv = clamp(Number(v) || 0, 0, 1);
    let mm = Math.max(1, Number(ms) || 10);
    if (!skipMin && name !== 'hover' && name !== 'carry') {
      const minV = fin(prefs && prefs.minV) ? prefs.minV : HAP.minV;
      const minMs = fin(prefs && prefs.minMs) ? prefs.minMs : HAP.minMs;
      if (vv < minV) vv = minV;
      if (mm < minMs) mm = minMs;
    }
    vv = Math.round(vv * 1000) / 1000;
    const how = hs ? chooseMethod(hand, hs) : null;
    const gen = hs ? hs.gen : -1;
    let called = false;
    const onRes = (r) => {
      called = true;
      if (hs) onMethodResult(hand, pad, how, gen, r);
    };
    let played = false;
    if (how && pad) {
      const nav = typeof navPads === 'function' ? navPads() : navPads;
      played = playWith(how, pad, vv, mm, nav, onRes, hand);
      if (!played && !called) onRes('false');
    }
    if (!how || !played) st.none++;
    st.pulses++;
    st.last.push({ hand, v: vv, ms: mm, name, how: how || null, at: now() });
    if (st.last.length > 40) st.last.shift();
    return how;
  };

  const api = {
    // a named event on `hand` (left / right; anything else = no controller, nothing). -> pulses sent
    emit(name, hand, scale = 1) {
      if (hand !== 'left' && hand !== 'right') return 0;
      const ps = pulsesFor(name, prefs, scale);
      if (!ps.length) return 0;
      if (!lim.allow(hand, name, ps[0].v, now())) {
        st.limited++;
        return 0;
      }
      for (const p of ps) {
        if (p.at > 0) schedule(() => fire(hand, p.v, p.ms, name), p.at);
        else fire(hand, p.v, p.ms, name);
      }
      st.byEvent[name] = (st.byEvent[name] || 0) + 1;
      return ps.length;
    },
    // a pulse with its own numbers (the panel feel of ui/feedback.js, the room tools); obeys the master switch and gain
    raw(hand, v, ms, name = 'raw') {
      if ((hand !== 'left' && hand !== 'right') || !prefs.on) return 0;
      const vv = clamp(Number(v) * (fin(prefs.gain) ? clamp(prefs.gain, 0.25, 2) : 1), 0, 1);
      if (!(vv > 0)) return 0;
      fire(hand, vv, Math.max(1, Number(ms) || 10), name);
      st.byEvent[name] = (st.byEvent[name] || 0) + 1;
      return 1;
    },
    // the highlight of `hand` on `channel` (ray / near / grav: each keeps its own) is now `target` ({kind, id} or null): a pulse of
    // that target kind on ENTER only (the limiter stops two channels from doubling one enter)
    hover(hand, target, channel = 'ray') {
      const key = target && target.kind ? target.kind + ':' + target.id : null,
        slot = hand + '|' + channel;
      if (key === (hoverKind[slot] || null)) return 0;
      hoverKind[slot] = key;
      return key ? api.emit(kindEvent(target.kind), hand) : 0;
    },
    grab(hand, kind) {
      return api.emit(kindEvent(kind, true), hand);
    },
    // once per frame: log each new controller's actuator once (and store its shape), and the light carry pulse for held hands
    frame(ctrls, held = []) {
      for (const c of ctrls || []) {
        const src = c && c.inputSource;
        let gw = null;
        try {
          gw = src && src.gamepad ? src.gamepad : null;
        } catch {
          gw = null;
        }
        const hand = c && (c.hand || (src && src.handedness));
        if (hand === 'left' || hand === 'right') {
          // the slot's pad (even before a pulse): its source is the session's
          if (gw) syncPad(hand, gw);
        }
        if (!src || seen.has(src)) continue;
        seen.add(src);
        log('haptic', 'haptic ' + (hand || '?') + ': ' + actuatorOf(gw).line);
      }
      for (const h of held) api.emit('carry', h);
    },
    // for the Debug > Tools *Test* buttons: one 200 ms pulse at 0.8 with `how`, ignoring the limiter and the master switch
    test(hand, how) {
      if (hand !== 'left' && hand !== 'right') return false;
      const pad = resolvePad(hand);
      const hs = syncPad(hand, pad);
      const method = how || hs.chosen || null;
      if (!pad || !method) {
        log('haptic', 'haptic test ' + RL(hand) + ' ' + String(method || 'pulse') + ': no gamepad');
        return false;
      }
      let called = false;
      const t0 = now();
      const onRes = (r) => {
        called = true;
        log(
          'haptic',
          'haptic test ' +
            RL(hand) +
            ' ' +
            method +
            ': ' +
            r +
            ' (' +
            Math.max(0, Math.round(now() - t0)) +
            ' ms)',
        );
      }; // timing
      const nav = typeof navPads === 'function' ? navPads() : navPads;
      const ok = playWith(method, pad, 0.8, 200, nav, onRes, hand, true);
      if (!ok && !called) log('haptic', 'haptic test ' + RL(hand) + ' ' + method + ': unavailable');
      return ok;
    },
    stats() {
      const methods = {};
      for (const hand of ['left', 'right']) {
        const hs = HS[hand];
        methods[hand] = {
          chosen: hs.chosen || null,
          tried: hs.tried.slice(),
          failed: hs.failed.slice(),
        };
      }
      return {
        pulses: st.pulses,
        byEvent: { ...st.byEvent },
        limited: st.limited,
        none: st.none,
        last: st.last.slice(),
        methods,
      };
    },
    line() {
      return ['right', 'left']
        .map((hand) => {
          const hs = syncPad(hand, resolvePad(hand)),
            rl = RL(hand);
          if (hs.pad && hs.chosen) {
            if (hs.confirmed)
              return (
                rl + ' ' + hs.chosen + ' ok (' + (hs.confirmRes || hs.lastRes || 'complete') + ')'
              );
            return rl + ' ' + hs.chosen + (hs.lastRes != null ? ' (' + hs.lastRes + ')' : '');
          }
          const shape = hs.pad ? hs.shape : padShape(null);
          return rl + ' none: ' + shape.line;
        })
        .join(' | ');
    },
  };
  return api;
}
