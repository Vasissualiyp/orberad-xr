// Why does the controller not buzz? Facts per input source at session start and a verbose Test: every method tried on a FRESH
// session.inputSources[i].gamepad (never a cached source object), on the hand's own source and then the other hand's, with the exact outcome
// (resolved true/false, 'complete'/'preempted', or the rejection's name and message) and the time it took. Nothing silent. Pure of the DOM: the host
// hands over the sources / navigator pads and a clock.
const s1 = (v, n = 60) =>
  String(v == null ? '' : v)
    .replace(/[^\x20-\x7e]/g, '?')
    .slice(0, n);

const arr = (list) => {
  try {
    return list ? Array.from(list).filter(Boolean) : [];
  } catch {
    return [];
  }
};

const safe = (fn, d = null) => {
  try {
    const v = fn();
    return v === undefined ? d : v;
  } catch {
    return d;
  }
};

export function errName(e) {
  if (e == null) return 'error';
  const n = e.name ? String(e.name) : '',
    m = e.message ? String(e.message) : typeof e === 'string' ? e : '';
  return s1([n, m].filter(Boolean).join(': ') || 'error', 100);
}

/** one source -> plain facts (never throws) */
export function factsOf(src) {
  const hand = s1(safe(() => src.handedness, 'none') || 'none', 8);
  const profiles = arr(safe(() => src.profiles, []))
    .slice(0, 4)
    .map((p) => s1(p));
  const gp = safe(() => src.gamepad, null);
  const acts = gp ? arr(safe(() => gp.hapticActuators, [])) : [];
  const va = gp ? safe(() => gp.vibrationActuator, null) : null;
  return {
    hand,
    profiles,
    gamepad: !!gp,
    mapping: gp
      ? s1(
          safe(() => gp.mapping, ''),
          20,
        )
      : '',
    buttons: gp ? Number(safe(() => gp.buttons.length, 0)) || 0 : 0,
    actuators: acts.length,
    actTypes: acts.map((a) =>
      s1(safe(() => a.type, '') || (typeof safe(() => a.pulse) === 'function' ? 'pulse' : '?'), 20),
    ),
    pulse: acts.some((a) => typeof safe(() => a.pulse) === 'function'),
    vibration: !!va,
    effects: va ? arr(safe(() => va.effects, [])).map((e) => s1(e, 20)) : [],
    playEffect: !!(va && typeof safe(() => va.playEffect) === 'function'),
  };
}

export function factsLine(f) {
  const h = f.hand[0] === 'l' ? 'L' : f.hand[0] === 'r' ? 'R' : '-';
  if (!f.gamepad) return `${h} [${f.profiles.join(',')}]: no gamepad`;
  return `${h} [${f.profiles.join(',')}]: gamepad ${f.mapping || '-'} ${f.buttons}b, hapticActuators ${f.actuators}${f.actuators ? ' (' + f.actTypes.join(',') + ')' : ''}, vibrationActuator ${f.vibration ? (f.effects.length ? f.effects.join('/') : 'yes') : 'no'}`;
}

export function sourcesLine(sources) {
  const l = arr(sources);
  return l.length ? l.map((s) => factsLine(factsOf(s))).join(' | ') : 'no input sources';
}

const sleep = (ms, wait) =>
  new Promise((r) => (typeof wait === 'function' ? wait(r, ms) : setTimeout(r, ms)));

async function timed(label, call, now, log, wait) {
  const t0 = now();
  let text;
  try {
    const r = await Promise.race([
      Promise.resolve(call()),
      sleep(1500, wait).then(() => '__timeout'),
    ]);
    text =
      r === '__timeout'
        ? 'no answer in 1500 ms'
        : typeof r === 'boolean'
          ? 'resolved ' + r
          : 'resolved ' + s1(r, 30);
  } catch (e) {
    text = 'rejected ' + errName(e);
  }
  const out = `${label}: ${text} (${Math.max(0, Math.round(now() - t0))} ms)`;
  log(out);
  return out;
}

/** The verbose test for `hand`: its own source, then the other hand's. Returns the summary lines. opts: {sources(), navPads(), log(text), now(), wait(resolve, ms)} */
export async function runDiag(hand, opts = {}) {
  const log = typeof opts.log === 'function' ? opts.log : () => {};
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const lines = [];
  const order = hand === 'left' ? ['left', 'right'] : ['right', 'left'];
  for (const h of order) {
    const tag = h === hand ? 'own' : 'other hand';
    const src =
      arr(typeof opts.sources === 'function' ? opts.sources() : opts.sources).find(
        (s) => safe(() => s.handedness) === h,
      ) || null; // fresh every time
    const head = `haptic diag ${h[0].toUpperCase()} (${tag})`;
    if (!src) {
      const l = head + ': no input source for this hand';
      log(l);
      lines.push(l);
      continue;
    }
    const gp = safe(() => src.gamepad, null);
    const f = factsOf(src);
    log(head + ': ' + factsLine(f));
    if (!gp) {
      lines.push(`${h[0].toUpperCase()}: no gamepad on the source`);
      continue;
    }
    const acts = arr(safe(() => gp.hapticActuators, []));
    if (!acts.length) {
      const l = head + ' hapticActuators: none (no haptic actuators)';
      log(l);
      lines.push(l);
    } // short, nothing cut off
    for (let i = 0; i < acts.length; i++) {
      if (typeof safe(() => acts[i].pulse) !== 'function') {
        const l = `${head} hapticActuators[${i}]: no pulse()`;
        log(l);
        lines.push(l);
        continue;
      }
      lines.push(
        await timed(`${head} pulse[${i}]`, () => acts[i].pulse(0.8, 200), now, log, opts.wait),
      );
      await sleep(250, opts.wait);
    }
    const va = safe(() => gp.vibrationActuator, null);
    if (!va || typeof safe(() => va.playEffect) !== 'function') {
      const l = `${head} vibrationActuator: ${va ? 'no playEffect' : 'none'}`;
      log(l);
      lines.push(l);
    } else {
      for (const [name, extra] of [
        ['dual-rumble', {}],
        ['trigger-rumble', { leftTrigger: 0.8, rightTrigger: 0.8 }],
      ]) {
        lines.push(
          await timed(
            `${head} ${name}`,
            () =>
              va.playEffect(name, {
                startDelay: 0,
                duration: 200,
                strongMagnitude: 0.8,
                weakMagnitude: 0.8,
                ...extra,
              }),
            now,
            log,
            opts.wait,
          ),
        );
        await sleep(250, opts.wait);
      }
    }
    const nav = arr(typeof opts.navPads === 'function' ? opts.navPads() : opts.navPads);
    const np = nav.find((g) => new RegExp(h, 'i').test(String(safe(() => g.id, ''))));
    if (np && safe(() => np.vibrationActuator)) {
      lines.push(
        await timed(
          `${head} navigator pad`,
          () =>
            np.vibrationActuator.playEffect('dual-rumble', {
              startDelay: 0,
              duration: 200,
              strongMagnitude: 0.8,
              weakMagnitude: 0.8,
            }),
          now,
          log,
          opts.wait,
        ),
      );
    }
  }
  return lines;
}

/** the one-line summary the card shows: every line's tail, cut to fit */
export function summaryOf(lines) {
  const l = arr(lines).map((x) => String(x).replace(/^haptic diag /, ''));
  return l.length ? l.join(' | ').slice(0, 400) : '';
}

/** the plain verdict the Haptics card shows on top when EVERY source in the facts text reports no actuator at all ('' otherwise) */
export const NO_HAPTICS =
  'This headset exposes no haptic actuators to the page (hapticActuators 0, vibrationActuator none); nothing can vibrate from WebXR here';

export function noHapticsSummary(text) {
  const t = String(text == null ? '' : text);
  const acts = [...t.matchAll(/hapticActuators (\d+)/g)].map((m) => Number(m[1]));
  const vib = [...t.matchAll(/vibrationActuator (\S+)/g)].map((m) => m[1]);
  if (/\bok\b|resolved true|complete/.test(t)) return ''; // some source did buzz
  if (
    !acts.length ||
    acts.some((n) => n > 0) ||
    vib.some((v) => !['no', 'none', 'null'].includes(v))
  )
    return '';
  return NO_HAPTICS;
}
