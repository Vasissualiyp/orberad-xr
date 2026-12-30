// the alignment quality thresholds (cm). Their own tiny table so the Tuning panel (tuning/rows.js, eager) can name them
// without pulling the whole room maths into the boot closure; rooms/room.js quality() reads them.
export const ROOMQ = { goodCm: 8, okCm: 20 }; // good <= 8 cm, ok <= 20 cm, poor above

// The residual of an alignment on a good / ok / poor scale, for the Room page's quality gauge. Pure. `frac` is how full the
// bar is (fuller = better: 1 at 0 cm, 0.7 at the good limit, 0.4 at the ok limit, 0.08 from twice the ok limit); `tone` is the theme tone
// (good = ok, ok = warn, poor = err), `sym` its icon (never colour alone: check / minus / warn), `word` the word. null / NaN -> unknown (idle).
export function gauge(resid, q = ROOMQ) {
  const cm = resid == null || resid === '' ? NaN : Number(resid);
  if (!Number.isFinite(cm) || cm < 0)
    return { frac: 0, tone: 'idle', word: '', sym: 'minus', cm: null, known: false };
  const good = q.goodCm,
    ok = q.okCm;
  let frac, tone, word, sym;
  if (cm <= good) {
    frac = 1 - 0.3 * (cm / good);
    tone = 'ok';
    word = 'good';
    sym = 'check';
  } else if (cm <= ok) {
    frac = 0.7 - 0.3 * ((cm - good) / (ok - good));
    tone = 'warn';
    word = 'ok';
    sym = 'minus';
  } else {
    frac = Math.max(0.08, 0.4 - 0.32 * Math.min(1, (cm - ok) / ok));
    tone = 'err';
    word = 'poor';
    sym = 'warn';
  }
  return {
    frac: Math.round(frac * 1000) / 1000,
    tone,
    word,
    sym,
    cm: Math.round(cm * 10) / 10,
    known: true,
  };
}
