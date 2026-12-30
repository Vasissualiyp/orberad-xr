import { FLICK2 } from './gravity.js';

export const READY = { frameMs: 25, minSpanMs: 40 };

// hands: [{hand: 'left'|'right'|string, live: boolean, bound: boolean, n: number, spanMs: number}]
export function readiness(
  { aim = 'ray', modelGroups = 0, hands = [], frameMsMedian = 0 } = {},
  P = READY,
) {
  const missing = [];
  if (aim !== 'alyx') missing.push('aim');
  if (!(modelGroups >= 1)) missing.push('model');
  const hs = Array.isArray(hands) ? hands : [];
  if (!hs.some((h) => h && h.live && h.bound)) missing.push('hands');
  for (const h of hs) {
    if (!h || !h.live) continue;
    if (!h.bound) missing.push('bind:' + h.hand);
    if (!(h.n >= FLICK2.minSamples) || !(h.spanMs >= P.minSpanMs))
      missing.push('samples:' + h.hand);
  }
  if (frameMsMedian > P.frameMs) missing.push('fps');
  return { ready: missing.length === 0, missing };
}

export function createTracker() {
  return { start: null, ready: false, seen: {} };
}

// -> {st, line: string|null}; st is never mutated
export function track(st, res, now) {
  const missing = res && Array.isArray(res.missing) ? res.missing : [];
  if (missing.includes('aim')) return { st: createTracker(), line: null };
  const seen = {};
  const prevSeen = st && st.seen && typeof st.seen === 'object' ? st.seen : {};
  for (const k of Object.keys(prevSeen)) {
    const v = prevSeen[k];
    seen[k] = { first: v.first, last: v.last };
  }
  let start = st && st.start != null ? st.start : now;
  let ready = !!(st && st.ready);
  let line = null;
  if (!res || !res.ready) {
    ready = false;
    for (const r of missing) {
      const s = seen[r];
      seen[r] = { first: s ? s.first : now, last: now };
    }
    return { st: { start, ready, seen }, line };
  }
  if (!ready) {
    const keys = Object.keys(seen);
    const was = keys.length
      ? '(was missing: ' +
        keys
          .map((r) => r + ' ' + ((seen[r].last - seen[r].first) / 1000).toFixed(1) + 's')
          .join(', ') +
        ')'
      : '(nothing missing)';
    line = 'alyx ready after ' + ((now - start) / 1000).toFixed(1) + ' s ' + was;
    ready = true;
    return { st: { start: now, ready, seen: {} }, line };
  }
  return { st: { start, ready, seen }, line };
}
