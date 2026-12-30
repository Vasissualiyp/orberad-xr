import { fitVelocity } from '../math/near.js';

export const THROW = { fromHand: 1 }; // 1: the grab point's velocity; 0: the object centre's (the older way)

const fin = (x) => typeof x === 'number' && Number.isFinite(x);

const ok3 = (v) => Array.isArray(v) && v.length >= 3 && fin(v[0]) && fin(v[1]) && fin(v[2]);

const validTrace = (list) =>
  (Array.isArray(list) ? list : []).filter((s) => s && fin(s.t) && ok3(s.p));

function spans(list, ms) {
  if (list.length < 2) return false;
  let lo = Infinity,
    hi = -Infinity;
  for (const s of list) {
    if (s.t < lo) lo = s.t;
    if (s.t > hi) hi = s.t;
  }
  return hi - lo >= ms;
}

// handTrace / objTrace: [{t (ms), p: [3]}] in local space
export function releaseVelocity({ handTrace = [], objTrace = [] } = {}, P = THROW) {
  const hand = validTrace(handTrace),
    obj = validTrace(objTrace);
  const fromHand = P && Number(P.fromHand) > 0;
  if (fromHand && hand.length >= 2 && spans(hand, 30)) return { v: fitVelocity(hand), src: 'hand' };
  if (obj.length >= 2 && spans(obj, 30)) return { v: fitVelocity(obj), src: 'object' };
  return { v: [0, 0, 0], src: 'object' };
}
