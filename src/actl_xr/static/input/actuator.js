import { METHODS, errText, resultText } from './haptic.js';

// the old actuator description (kept for the once-per-controller log line and old callers)
export function actuatorOf(pad) {
  if (!pad) return { how: null, line: 'no gamepad' };
  let list = null;
  try {
    list = pad.hapticActuators;
  } catch {
    list = null;
  }
  const n = list && typeof list.length === 'number' ? list.length : 0;
  let a = null;
  for (let k = 0; k < n; k++) {
    try {
      if (list[k] && typeof list[k].pulse === 'function') {
        a = list[k];
        break;
      }
    } catch {
      /* ignore */
    }
  }
  let va = null;
  try {
    va = pad.vibrationActuator || null;
  } catch {
    va = null;
  }
  const fx = va && Array.isArray(va.effects) ? va.effects.join(',') : va ? '?' : '';
  if (a)
    return {
      how: 'pulse',
      a,
      va,
      line: 'hapticActuators[' + n + '] pulse' + (va ? ', vibrationActuator ' + fx : ''),
    };
  if (va && typeof va.playEffect === 'function')
    return {
      how: 'rumble',
      va,
      line:
        'vibrationActuator playEffect (' +
        fx +
        ')' +
        (n ? ', hapticActuators[' + n + '] without pulse' : ''),
    };
  return {
    how: null,
    line:
      'no actuator (hapticActuators ' +
      n +
      ', vibrationActuator ' +
      (va ? 'without playEffect' : 'none') +
      ')',
  };
}

function navList(navPads) {
  let list = null;
  try {
    list = typeof navPads === 'function' ? navPads() : navPads;
  } catch {
    list = null;
  }
  if (!list) return [];
  try {
    return Array.from(list).filter(Boolean);
  } catch {
    return [];
  }
}

function matchNavPad(navPads, hand, pad) {
  const list = navList(navPads);
  if (!list.length) return null;
  let h = hand;
  if (!h || (h !== 'left' && h !== 'right')) {
    try {
      h = (pad && (pad.hand || pad.handedness)) || null;
    } catch {
      h = null;
    }
  }
  const re = h === 'left' || h === 'right' ? new RegExp(h, 'i') : /left|right/i;
  for (const g of list) {
    let id = '';
    try {
      id = String(g && g.id != null ? g.id : '');
    } catch {
      id = '';
    }
    if (!re.test(id)) continue;
    let va = null;
    try {
      va = g.vibrationActuator || null;
    } catch {
      va = null;
    }
    if (va && typeof va.playEffect === 'function') return g;
    if (va) return g;
  }
  return null;
}

// what a gamepad offers: [{how, ok, why}] in METHODS order (never throws).
export function methodsOf(pad, navPads, hand = null) {
  const out = {};
  const mark = (how, ok, why = '') => {
    out[how] = { how, ok: !!ok, why: ok ? '' : why };
  };
  let list = null;
  try {
    list = pad && pad.hapticActuators;
  } catch {
    list = null;
  }
  const n = list && typeof list.length === 'number' ? list.length : 0;
  let pulse = false;
  for (let k = 0; k < n; k++) {
    try {
      if (list[k] && typeof list[k].pulse === 'function') {
        pulse = true;
        break;
      }
    } catch {
      /* ignore */
    }
  }
  mark('pulse', pulse, n ? 'no pulse' : 'no hapticActuators');
  let va = null;
  try {
    va = (pad && pad.vibrationActuator) || null;
  } catch {
    va = null;
  }
  // an empty / missing effects list is "unknown" (some runtimes list nothing yet play dual-rumble): try it, a rejection moves on
  const fx = va && Array.isArray(va.effects) && va.effects.length ? va.effects.slice() : null;
  const canPlay = !!(va && typeof va.playEffect === 'function');
  const dualOk = canPlay && (!fx || fx.includes('dual-rumble'));
  mark('rumble', dualOk, !canPlay ? 'no vibrationActuator' : 'no dual-rumble effect');
  const trigOk = canPlay && !!fx && fx.includes('trigger-rumble');
  mark('trigger', trigOk, !canPlay ? 'no vibrationActuator' : 'no trigger-rumble effect');
  const np = matchNavPad(navPads, hand, pad);
  let npOk = false,
    npWhy = 'no navpad';
  if (np) {
    let nva = null;
    try {
      nva = np.vibrationActuator || null;
    } catch {
      nva = null;
    }
    npOk = !!(nva && typeof nva.playEffect === 'function');
    if (!npOk) npWhy = 'navpad without vibrationActuator';
  }
  mark('navpad', npOk, npWhy);
  return METHODS.map((how) => out[how] || { how, ok: false, why: 'unknown' });
}

// one pulse with a named method; never throws, never awaits (the promise calls onResult). -> bool: the call was made.
// force (the Debug test): call playEffect even when the effects list does not name the effect (the runtime's answer is logged)
export function playWith(how, pad, v, ms, navPads, onResult, hand = null, force = false) {
  const done = (r) => {
    if (typeof onResult !== 'function') return;
    try {
      onResult(resultText(r));
    } catch {
      /* ignore */
    }
  };
  const fail = (e) => {
    if (typeof onResult !== 'function') return;
    try {
      onResult(errText(e));
    } catch {
      /* ignore */
    }
  };
  const attach = (p) => {
    try {
      if (p && typeof p.then === 'function')
        p.then(
          (r) => done(r),
          (e) => fail(e),
        );
      else if (p === false || typeof p === 'string' || p === true) done(p);
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };
  try {
    if (how === 'pulse') {
      let list = null;
      try {
        list = pad && pad.hapticActuators;
      } catch {
        list = null;
      }
      const a =
        list && typeof list.length === 'number'
          ? Array.from(list).find((x) => x && typeof x.pulse === 'function')
          : null;
      if (!a) return false;
      return attach(a.pulse(v, ms));
    }
    if (how === 'rumble' || how === 'trigger') {
      let va = null;
      try {
        va = (pad && pad.vibrationActuator) || null;
      } catch {
        va = null;
      }
      if (!va || typeof va.playEffect !== 'function') return false;
      const fx = Array.isArray(va.effects) && va.effects.length ? va.effects : null;
      if (!force && how === 'rumble' && fx && !fx.includes('dual-rumble')) return false;
      if (!force && how === 'trigger' && !(fx && fx.includes('trigger-rumble'))) return false;
      const o = { startDelay: 0, duration: ms, strongMagnitude: v, weakMagnitude: v };
      if (how === 'trigger') {
        o.leftTrigger = v;
        o.rightTrigger = v;
      }
      return attach(va.playEffect(how === 'trigger' ? 'trigger-rumble' : 'dual-rumble', o));
    }
    if (how === 'navpad') {
      const np = matchNavPad(navPads, hand, pad);
      let va = null;
      try {
        va = (np && np.vibrationActuator) || null;
      } catch {
        va = null;
      }
      if (!va || typeof va.playEffect !== 'function') return false;
      return attach(
        va.playEffect('dual-rumble', {
          startDelay: 0,
          duration: ms,
          strongMagnitude: v,
          weakMagnitude: v,
        }),
      );
    }
  } catch (e) {
    fail(e);
    return false;
  }
  return false;
}

// the old single-pulse helper (kept for the existing unit test / old callers); -> 'pulse' | 'rumble' | null
export function playOn(pad, v, ms, onResult = null) {
  try {
    const act = actuatorOf(pad);
    let p = null;
    if (act.how === 'pulse') p = act.a.pulse(v, ms);
    else if (act.how === 'rumble')
      p = act.va.playEffect('dual-rumble', {
        startDelay: 0,
        duration: ms,
        strongMagnitude: v,
        weakMagnitude: v,
      });
    if (p && typeof p.then === 'function')
      p.then(
        (r) => {
          if (onResult) onResult(String(r));
        },
        (err) => {
          if (onResult) onResult('error ' + ((err && err.message) || err));
        },
      );
    return act.how;
  } catch (err) {
    if (onResult)
      try {
        onResult('threw ' + ((err && err.message) || err));
      } catch {
        /* ignore */
      }
    return null;
  }
}

export const padShape = (pad) => {
  if (!pad) return { line: 'no gamepad', n: 0, va: 'null' };
  let list = null;
  try {
    list = pad.hapticActuators;
  } catch {
    list = null;
  }
  const n = list && typeof list.length === 'number' ? list.length : 0;
  let va = null;
  try {
    va = pad.vibrationActuator || null;
  } catch {
    va = null;
  }
  const vaText = va
    ? Array.isArray(va.effects) && va.effects.length
      ? 'effects ' + va.effects.join(',')
      : 'present'
    : 'null';
  return { line: 'hapticActuators ' + n + ', vibrationActuator ' + vaText, n, va: vaText };
};
