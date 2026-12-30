import { snapDetent } from './widgets.js';

export function createSlides(h) {
  const act = {}; // hand -> {panel, button, x, at}
  const lastEnd = {}; // hand -> time of the last release (the paired native select is swallowed)
  const objOf = (id) => {
    try {
      return h.objOf(id);
    } catch {
      return null;
    }
  };
  const where = (hand, ray, a) => {
    let p = null;
    try {
      p = ray && h.panelPoint(a.panel, ray);
    } catch {
      p = null;
    }
    return p && Number.isFinite(p.x) ? p.x : a.x;
  };
  // the detent tick: fires when the held step changes (not while the value is between two steps)
  const detent = (hand, a) => {
    const i = a.info;
    if (!i || !(i.steps >= 1) || typeof i.valueAt !== 'function') return;
    let d = null;
    try {
      d = snapDetent(i.valueAt(a.x), i.steps);
    } catch {
      d = null;
    }
    if (!d || !d.held) {
      a.idx = null;
      return;
    }
    if (a.idx !== d.index) {
      const first = a.idx === null && a.fired === undefined;
      a.idx = d.index;
      a.fired = true;
      if (!first && typeof h.onDetent === 'function') {
        try {
          h.onDetent(hand, d.index);
        } catch {
          /* feedback must not stop the drag */
        }
      }
    }
  };
  return {
    active: (hand) => !!act[hand],
    holding: () => Object.keys(act).filter((k) => act[k]),
    // true = the event is the slider's and goes no further
    onEvent(ev, now = Date.now()) {
      if (!ev || typeof ev !== 'object') return false;
      const hand = ev.hand || 'mouse';
      const a = act[hand];
      if (ev.t === 'tdown') {
        const hit = h.hoverOf(hand);
        if (!hit || hit.kind !== 'button' || !hit.panel) return false;
        const o = objOf(hit.panel);
        if (!o || typeof o.sliderAt !== 'function' || !o.sliderAt(hit.button)) return false;
        const ray = h.rayOf(hand);
        const x = ray ? h.panelPoint(hit.panel, ray) : null;
        if (!x) return false;
        const info = o.sliderAt(hit.button);
        act[hand] = {
          panel: hit.panel,
          button: hit.button,
          x: x.x,
          info: info && typeof info === 'object' ? info : null,
          idx: null,
        };
        detent(hand, act[hand]);
        o.slide(hit.button, x.x, 'start');
        return true;
      }
      if (!a) return ev.t === 'select' && now - (lastEnd[hand] || -1e9) < 400;
      const o = objOf(a.panel);
      if (ev.t === 'hover' || ev.t === 'frame') {
        a.x = where(hand, ev.ray, a);
        detent(hand, a);
        if (o) o.slide(a.button, a.x, 'move');
        return ev.t === 'hover';
      }
      if (ev.t === 'tup' || ev.t === 'select' || ev.t === 'cancel' || ev.t === 'lost') {
        delete act[hand];
        lastEnd[hand] = now;
        if (ev.t === 'cancel' || ev.t === 'lost') {
          if (o) o.slide(a.button, a.x, 'abort');
          return true;
        }
        if (o) o.slide(a.button, where(hand, ev.ray, a), 'end');
        return true;
      }
      return false;
    },
    cancelAll() {
      for (const k of Object.keys(act)) delete act[k];
    },
  };
}
