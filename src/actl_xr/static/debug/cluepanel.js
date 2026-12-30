// Debug > Tools > Clue positions, a lazy sub-page of the Tools tab (debug/tools.js opens it): pick a hand and a control, drag the
// sliders (a trigger drag moves the clue live; the release saves the value as an ordinary per-device Tuning value), Reset, Reset
// all, Copy settings (the `cp.*` values that are not the default, as JSON into the log) and a Show all toggle that draws a clue on
// every control, "(unbound)" ones too.
import * as CPOS from '../input/cluepos.js';
import { DEBUG_H, reportBtn } from '../menu/debug.js';
import { sliderSections, snapTune, stepsOf, tunePress } from '../menu/tuning.js';
import { TUNE, valueOf } from '../tuning/tune.js';
import { page } from '../ui/ui.js';
import { iconBtn, segmented, sliderValue } from '../ui/widgets.js';

const GROUPS = { c: ['cx', 'cy', 'cz'], r: ['rx', 'ry', 'rz'], s: ['s'] };

const GROUP_LABEL = { c: 'Centre', r: 'Turn', s: 'Spread' };

export function keysFor(st) {
  const kind = CPOS.kindOf(st.ctl);
  const fields = kind === 'point' ? CPOS.FIELDS.point : GROUPS[st.grp] || GROUPS.c;
  return fields.map((f) => CPOS.keyOf(st.hand, st.ctl, f));
}

export function normState(st = {}) {
  const hand = st.hand === 'right' ? 'right' : 'left';
  const ctls = CPOS.HAND_CTLS[hand];
  const ctl = ctls.includes(st.ctl) ? st.ctl : ctls[0];
  const grp = GROUPS[st.grp] ? st.grp : 'c';
  return {
    hand,
    ctl,
    grp,
    values: st.values || {},
    showAll: !!st.showAll,
    status: String(st.status || ''),
  };
}

export function cluePage(state = {}, measure) {
  const st = normState(state);
  const kind = CPOS.kindOf(st.ctl);
  const keys = keysFor(st);
  const moved = CPOS.keysOf(st.hand, st.ctl).some(
    (k) => Math.abs(valueOf(st.values, k) - TUNE[k].def) > 1e-12,
  );
  const any = Object.keys(st.values).some((k) => k.startsWith('cp.'));
  const sections = [
    {
      gap: 4,
      card: {
        sections: [
          {
            cells: segmented(
              'cp-hand',
              [
                { key: 'left', label: 'Left' },
                { key: 'right', label: 'Right' },
              ],
              st.hand,
            ),
            h: 'compact',
          },
          {
            cells: segmented(
              'cp-ctl',
              CPOS.HAND_CTLS[st.hand].map((c) => ({ key: c, label: CPOS.CTL_NAMES[c] })),
              st.ctl,
            ),
            h: 'compact',
            gap: 4,
          },
          ...(kind === 'cluster'
            ? [
                {
                  cells: segmented(
                    'cp-grp',
                    Object.keys(GROUPS).map((g) => ({ key: g, label: GROUP_LABEL[g] })),
                    st.grp,
                  ),
                  h: 'compact',
                  gap: 4,
                },
              ]
            : []),
          ...keys.flatMap((k) => sliderSections(k, st.values, false)),
        ],
      },
    },
  ];
  return page({
    kind: 'debug',
    H: DEBUG_H,
    title: 'Tools · Clue positions',
    sub: st.status,
    sym: 'debug',
    frame: 'plain',
    measure,
    headerButtons: [
      reportBtn(),
      iconBtn('cp-back', 'back', { tip: 'Back to Tools' }),
      iconBtn('close', 'close', { tip: 'Close' }),
    ],
    sections,
    footer: {
      h: 'std',
      buttons: [
        { id: 'cp-show', label: 'Show all', sym: 'eye', style: st.showAll ? 'sel' : 'plain' },
        { id: 'cp-reset', label: 'Reset', sym: 'refresh', disabled: !moved },
        { id: 'cp-resetall', label: 'Reset all', disabled: !any },
        { id: 'cp-copy', label: 'Copy', sym: 'copy' },
      ],
    },
  });
}

// ctx: { cpValues() -> tuning values, cpLive(key, v), cpCommit(values, key), cpShowAll(on), cpLog(text) }
export function createCluePanel(ctx = {}, redraw = () => {}) {
  const cp = { hand: 'left', ctl: 'trig', grp: 'c', showAll: true, status: '', closed: false };
  let lastSpec = null,
    preview = null,
    drawAt = 0,
    lastKeys = [];
  const call = (n, ...a) => (typeof ctx[n] === 'function' ? ctx[n](...a) : undefined);
  const values = () => ({
    ...(call('cpValues') || {}),
    ...(preview ? { [preview.key]: preview.value } : {}),
  });
  cp.state = () => ({
    hand: cp.hand,
    ctl: cp.ctl,
    grp: cp.grp,
    showAll: cp.showAll,
    status: cp.status,
  });
  cp.spec = (measure) => {
    const st = normState({ ...cp.state(), values: values() });
    cp.hand = st.hand;
    cp.ctl = st.ctl;
    cp.grp = st.grp;
    lastKeys = keysFor(st);
    const r = cluePage({ ...st, status: cp.status }, measure);
    lastSpec = r.spec;
    return lastSpec;
  };
  cp.start = () => {
    call('cpShowAll', cp.showAll);
  };
  cp.dispose = () => {
    if (cp.closed) return;
    cp.closed = true;
    preview = null;
    call('cpShowAll', false);
  };
  const barKey = (b) => {
    const m = /^t:(.+):bar$/.exec(String(b || ''));
    return m && TUNE[m[1]] && lastKeys.includes(m[1]) ? m[1] : null;
  };
  const barDef = (b) =>
    lastSpec && lastSpec.buttons ? lastSpec.buttons.find((x) => x.id === b && !x.disabled) : null;
  cp.sliderAt = (button) => {
    const k = barKey(button),
      d = k && barDef(button);
    if (!d) return null;
    const n = stepsOf(k);
    return n <= 24 ? { steps: n, valueAt: (x) => sliderValue(d, false, x) } : button;
  };
  // live preview: the clue moves while the bar is dragged; only the release saves (one Tuning change).
  // the value follows the ray through a captured grab offset (the thumb does not jump to the ray at the press), a one-pole filter takes the
  // hand tremor out and a half-step dead band stops the +-1 step flicker; the page repaints only when the preview value changed, at most every 90 ms.
  const drag = { key: null, frac: 0, off: 0, lastStep: null };
  const fracAt = (d, x) => sliderValue(d, false, x);
  cp.slide = (button, x, phase) => {
    const k = barKey(button),
      d = k && barDef(button);
    if (!d) return false;
    const r = TUNE[k];
    if (phase === 'abort') {
      drag.key = null;
      preview = null;
      call('cpLive', k, valueOf(call('cpValues') || {}, k));
      redraw();
      return true;
    }
    if (phase === 'start') {
      const cur = valueOf(call('cpValues') || {}, k);
      const thumb = r.max > r.min ? (cur - r.min) / (r.max - r.min) : 0;
      drag.key = k;
      drag.off = thumb - fracAt(d, x);
      drag.frac = thumb;
      drag.lastStep = null;
    }
    if (drag.key !== k) return true;
    const want = Math.max(0, Math.min(1, fracAt(d, x) + drag.off));
    const stepFrac = (r.step || 0.001) / (r.max - r.min || 1);
    if (phase === 'end') {
      drag.key = null;
      preview = null;
      const v = snapTune(k, r.min + want * (r.max - r.min));
      const res = tunePress(`t:${k}:set:${v}`, call('cpValues') || {});
      if (res.values) call('cpCommit', res.values, k);
      redraw();
      return true;
    }
    if (Math.abs(want - drag.frac) >= stepFrac * 0.5 || phase === 'start')
      drag.frac += (want - drag.frac) * (phase === 'start' ? 0 : 0.5);
    const v = snapTune(k, r.min + drag.frac * (r.max - r.min));
    if (preview && preview.key === k && preview.value === v && phase !== 'start') return true; // unchanged: no repaint, no clue write
    preview = { key: k, value: v };
    call('cpLive', k, v);
    const now = Date.now();
    if (phase === 'start' || now - drawAt >= 90) {
      drawAt = now;
      redraw();
    }
    return true;
  };
  cp.press = (button) => {
    const b = String(button || '');
    let m;
    if ((m = /^cp-hand-(left|right)$/.exec(b))) {
      cp.hand = m[1];
      if (!CPOS.HAND_CTLS[cp.hand].includes(cp.ctl)) cp.ctl = CPOS.HAND_CTLS[cp.hand][0];
      cp.status = '';
      redraw();
      return true;
    }
    if ((m = /^cp-ctl-(\w+)$/.exec(b))) {
      if (CPOS.HAND_CTLS[cp.hand].includes(m[1])) cp.ctl = m[1];
      cp.status = '';
      redraw();
      return true;
    }
    if ((m = /^cp-grp-([crs])$/.exec(b))) {
      cp.grp = m[1];
      redraw();
      return true;
    }
    if (b === 'cp-show') {
      cp.showAll = !cp.showAll;
      call('cpShowAll', cp.showAll);
      redraw();
      return true;
    }
    if (b === 'cp-reset' || b === 'cp-resetall') {
      const cur = { ...(call('cpValues') || {}) };
      const drop = b === 'cp-reset' ? new Set(CPOS.keysOf(cp.hand, cp.ctl)) : null;
      for (const k of Object.keys(cur))
        if (k.startsWith('cp.') && (!drop || drop.has(k))) delete cur[k];
      call('cpCommit', cur, null);
      cp.status = b === 'cp-reset' ? 'Reset' : 'All clue positions reset';
      redraw();
      return true;
    }
    if (b === 'cp-copy') {
      const text = CPOS.copyJson(CPOS.CP);
      call('cpLog', text);
      cp.status = text === '{}' ? 'Nothing changed (the log says so)' : 'Copied into the log';
      redraw();
      return true;
    }
    if (b.startsWith('t:')) {
      const res = tunePress(b, call('cpValues') || {});
      if (res.values && lastKeys.includes(res.changed)) {
        call('cpCommit', res.values, res.changed);
        redraw();
      }
      return true;
    }
    return false;
  };
  return cp;
}
