import { armKeeper, reportBtn, tabGo, tabsSection } from './debug.js';
import { atHead, hUnits } from './menu.js';
import {
  KEYS,
  PAGES,
  TUNE,
  clampOne,
  clean,
  copyText,
  segValue,
  stepValue,
  valueOf,
} from '../tuning/tune.js';
import { createPanel } from '../ui/panel.js';
import * as T from '../ui/theme.js';
import { page as UIPage } from '../ui/ui.js';
import { armBtn, chip as UIChip, iconBtn, sliderBtn, sliderValue } from '../ui/widgets.js';

// the Tuning panel (Debug > Tuning): one page of sliders per topic (tune.PAGES). every slider is a draggable bar
// (`t:KEY:bar`: detent ticks when its step count is small, a mark at the default, the value in the text line) with a fine - / + at its ends and a
// reset icon; the header pages through the topics (prev / next) and Topics opens the grid of all of them. A topic with more sliders than the panel
// holds is split into sub-screens (the same prev / next step through them, then on to the next topic). Bottom: Topics, Reset all (two-press ring),
// Copy settings (the JSON of what differs from the defaults goes into the debug log, to be pasted back as new defaults). Every change calls
// `onChange(values)`; the controller applies, saves (per device, /api/x/xr/tuning) and redraws.
const SEGS = 10; // the old ten-segment bar: `t:KEY:seg:J` still sets that tenth of the range (retired, still dispatching)

export const TUNE_H = hUnits(1.0, 0.8);

const tuneFooter = (n, armed) => [
  { id: 'topics', label: 'Topics', sym: 'grid' },
  armed
    ? { ...armBtn({ id: 'resetAll', sym: 'refresh' }, 'Reset?'), id: 'resetAll', sym: 'refresh' }
    : { id: 'resetAll', label: 'Reset all', sym: 'refresh', style: n ? 'danger' : 'ghost' },
  { id: 'copy', label: 'Copy settings', sym: 'copy' },
];

const fracOf = (r, v) =>
  r.max > r.min ? Math.max(0, Math.min(1, (v - r.min) / (r.max - r.min))) : 0;

// the number of steps of a key's range (the bar's detents)
export const stepsOf = (k) => {
  const r = TUNE[k];
  return Math.max(1, Math.round((r.max - r.min) / r.step));
};

export const DETENT_MAX = 24; // more steps than this: no ticks, no detent haptic (the bar is continuous to the eye)

// a value snapped to its key's step grid and clamped (the bar gives any number between min and max)
export function snapTune(k, v) {
  const r = TUNE[k];
  if (!r || !Number.isFinite(Number(v))) return null;
  return clampOne(k, r.min + Math.round((Number(v) - r.min) / r.step) * r.step);
}

const valueText = (k, v) => String(Number(v.toFixed(4)));

const sliderLabelOf = (s) =>
  `${s.label}  ·  ${s.value}` + (s.changed ? `  (default ${s.def})` : '');

// the sections of one slider: its text line and the bar row (- bar + reset)
export const sliderSections = (k, values, worst) => {
  const r = TUNE[k],
    v = worst ? r.max : valueOf(values, k);
  const changed = worst ? true : Math.abs(v - r.def) > 1e-12;
  const steps = stepsOf(k);
  return [
    {
      text: sliderLabelOf({ label: r.label, value: valueText(k, v), def: r.def, changed }),
      role: changed ? 'heading' : 'meta',
      maxLines: 2,
      colour: changed ? T.C.text : T.C.textDim,
      gap: 8,
    },
    {
      cells: [
        iconBtn(`t:${k}:dec`, 'minus', { tip: 'Less' }),
        sliderBtn(`t:${k}:bar`, '', fracOf(r, v), {
          steps: steps <= DETENT_MAX ? steps : undefined,
          def: fracOf(r, r.def),
          ux: true,
        }),
        iconBtn(`t:${k}:inc`, 'plus', { tip: 'More' }),
        iconBtn(`t:${k}:reset`, 'refresh', { tip: 'Default', disabled: !changed }),
      ],
      h: 'compact',
      gap: 4,
    },
  ];
};

const tuneBody = (keys, values, worst) => [
  { card: { sections: keys.flatMap((k) => sliderSections(k, values, worst)) } },
];

const tuneDef = (secs, extra = {}) => ({
  kind: 'tuning',
  H: TUNE_H,
  frame: 'plain',
  sym: 'tune',
  sections: secs,
  footer: { buttons: tuneFooter(0), h: 'std' },
  ...extra,
});

const tuneHeader = [
  reportBtn(),
  iconBtn('prev', 'back', { tip: 'Previous' }),
  iconBtn('next', 'next', { tip: 'Next' }),
  iconBtn('close', 'close', { tip: 'Close' }),
];

// the sub-screens of a topic: slider keys in greedy chunks that fit (worst case: every value changed, so a screen never re-flows while a slider moves)
export function tuneSubs(pageName, measure) {
  const keys = KEYS.filter((k) => TUNE[k].page === pageName);
  const out = [];
  let cur = [];
  for (const k of keys) {
    const next = [...cur, k];
    if (
      cur.length &&
      UIPage(
        tuneDef([tabsSection('tuning'), ...tuneBody(next, {}, true)], {
          measure,
          headerButtons: tuneHeader,
        }),
      ).overflow
    ) {
      out.push(cur);
      cur = [k];
    } else cur = next;
  }
  if (cur.length) out.push(cur);
  if (out.length > 1) {
    // even screens (5 + 3 -> 4 + 4), not a full one and an orphan: only when every one of them still fits
    const per = Math.ceil(keys.length / out.length),
      even = [];
    for (let i = 0; i < keys.length; i += per) even.push(keys.slice(i, i + per));
    if (
      even.every(
        (c) =>
          !UIPage(
            tuneDef([tabsSection('tuning'), ...tuneBody(c, {}, true)], {
              measure,
              headerButtons: tuneHeader,
            }),
          ).overflow,
      )
    )
      return even;
  }
  return out.length ? out : [[]];
}

// how many sliders of each topic differ from their default
export const changedIn = (pageName, values) =>
  KEYS.filter(
    (k) => TUNE[k].page === pageName && Math.abs(valueOf(values, k) - TUNE[k].def) > 1e-12,
  ).length;

// the topic grid: every topic as a chip (a dot where something changed), the current one selected; `topic-N` opens topic N
export function topicsPage(values, cur, counts, measure) {
  const pages = PAGES;
  return UIPage({
    kind: 'tuning',
    H: TUNE_H,
    frame: 'plain',
    sym: 'grid',
    title: 'Tuning · Topics',
    sub: pages.length + ' topics',
    measure,
    headerButtons: [
      reportBtn(),
      iconBtn('topics', 'back', { tip: 'Back to the sliders' }),
      iconBtn('close', 'close', { tip: 'Close' }),
    ],
    sections: [
      tabsSection('tuning', counts),
      {
        chips: pages.map((p, i) =>
          UIChip(`topic-${i}`, p, { on: i === cur, dot: changedIn(p, values) ? T.C.warn : null }),
        ),
      },
    ],
  });
}

// the sub line of a topic ("3 / 21 · ..."): `sub` and `subs` as in tuneSpec; `armed` = the Reset all button's ring is on; `counts` = {sets, shots}
export function tuneSpec(pageName, values, sub = 0, measure, armed = false, counts = {}) {
  const pages = PAGES;
  const subs = tuneSubs(pageName, measure);
  const si = Math.max(0, Math.min(subs.length - 1, Number(sub) || 0));
  const keys = subs[si];
  const n = Object.keys(values || {}).length;
  const pi = Math.max(0, pages.indexOf(pageName));
  const notes =
    (pageName === 'Sharpness' || pageName === 'Quality' ? ' · more px and scale = more GPU' : '') +
    (pageName === 'Space' ? ' · applies at the next session' : '');
  const res = UIPage({
    ...tuneDef([tabsSection('tuning', counts), ...tuneBody(keys, values || {}, false)], {
      measure,
      headerButtons: tuneHeader,
    }),
    title:
      'Tuning · ' + pageName + (subs.length > 1 ? ' (' + (si + 1) + '/' + subs.length + ')' : ''),
    sub: pi + 1 + ' / ' + pages.length + notes,
    chip: n
      ? { text: n + ' changed', colour: T.TONE.warn.fg }
      : { text: 'defaults', colour: '#8f98ab' },
    footer: { buttons: tuneFooter(n, armed), h: 'std' },
  });
  return { ...res, keys, subs: subs.length, sub: si };
}

// what a button press does to the values (pure): -> {values, changed} or {nav: 'prev'|'next'|'copy'|'close'|'resetAll'|...}
export function tunePress(button, values) {
  const m = /^t:(.+):(dec|inc|reset|seg:(\d+)|set:(-?[0-9.]+(?:e-?\d+)?))$/.exec(
    String(button || ''),
  );
  if (!m) return { nav: button };
  const k = m[1];
  if (!TUNE[k]) return { nav: null };
  const next = { ...values };
  if (m[2] === 'reset') delete next[k];
  else if (m[2] === 'dec' || m[2] === 'inc')
    next[k] = stepValue(k, valueOf(values, k), m[2] === 'inc' ? 1 : -1);
  else if (m[4] != null) next[k] = snapTune(k, Number(m[4]));
  else next[k] = segValue(k, Number(m[3]), SEGS);
  return { values: clean(next), changed: k };
}

// `host`: the Debug panel: the page draws into its panel and is detached (never disposes the panel) when another tab is shown
export function createTuning(
  ctx,
  { values = {}, onChange = () => {}, onCopy = () => {}, host = null } = {},
) {
  const THREE = ctx.scene && ctx.scene.THREE;
  const id = host ? host.id : 'xr-tuning';
  const panel = host ? host.panel : createPanel({ id, w: 1.0, h: 0.8, kind: 'tuning', THREE });
  const tn = {
    id,
    panel,
    place: host ? host.place : atHead(ctx.head(), 28, 1.2, -0.05),
    closed: false,
    kind: 'tuning',
    page: 0,
    sub: 0,
    topics: false,
    values: clean(values),
    hosted: !!host,
  };
  if (!host) {
    panel.setPlace(tn.place);
    if (typeof ctx.scene.addPanel === 'function') ctx.scene.addPanel(panel);
  }
  const ring = armKeeper(panel, () => tn.draw());
  let lastSpec = null,
    preview = null,
    drawAt = 0,
    keys = [];
  const counts = () => ({
    sets: typeof ctx.recState === 'function' ? (ctx.recState() || {}).count : 0,
    shots: typeof ctx.shotState === 'function' ? (ctx.shotState() || {}).count : 0,
  });
  tn.render = () => {
    if (tn.closed) return;
    const vals = preview ? { ...tn.values, [preview.key]: preview.value } : tn.values;
    if (tn.topics) {
      lastSpec = topicsPage(tn.values, tn.page, counts(), panel.measureFn).spec;
      panel.draw(lastSpec);
      return;
    }
    const t = tuneSpec(PAGES[tn.page], vals, tn.sub, panel.measureFn, !!ring.get(), counts());
    tn.sub = t.sub;
    keys = t.keys;
    lastSpec = t.spec;
    panel.draw(t.spec);
  };
  tn.draw = () => {
    if (tn.closed) return;
    if (host) host.draw();
    else tn.render();
  };
  tn.spec = () => lastSpec;
  tn.setValues = (v) => {
    tn.values = clean(v);
    tn.draw();
  };
  const subsOf = (p) => tuneSubs(PAGES[p], panel.measureFn).length;
  // a bar takes the trigger as a drag (ui/slide.js); the preview is shown, only the release is applied (one onChange)
  const barKey = (button) => {
    const m = /^t:(.+):bar$/.exec(String(button || ''));
    return m && TUNE[m[1]] && keys.includes(m[1]) && !tn.topics ? m[1] : null;
  };
  const barDef = (button) =>
    lastSpec && lastSpec.buttons
      ? lastSpec.buttons.find((b) => b.id === button && !b.disabled)
      : null;
  tn.sliderAt = (button) => {
    const k = barKey(button),
      d = k && barDef(button);
    if (!d) return null;
    const n = stepsOf(k);
    return n <= DETENT_MAX ? { steps: n, valueAt: (x) => sliderValue(d, false, x) } : button;
  };
  tn.slide = (button, x, phase) => {
    const k = barKey(button),
      d = k && barDef(button);
    if (!d) return false;
    if (phase === 'abort') {
      preview = null;
      tn.draw();
      return true;
    }
    const r = TUNE[k],
      v = snapTune(k, r.min + sliderValue(d, false, x) * (r.max - r.min));
    if (phase === 'end') {
      preview = null;
      const res = tunePress(`t:${k}:set:${v}`, tn.values);
      if (res.values) {
        tn.values = res.values;
        onChange(tn.values, res.changed);
      }
      tn.draw();
      return true;
    }
    preview = { key: k, value: v };
    const now = Date.now();
    if (phase === 'start' || now - drawAt >= 60) {
      drawAt = now;
      tn.draw();
    }
    return true;
  };
  tn.press = (button) => {
    if (tn.closed) return;
    const r = tunePress(button, tn.values);
    const np = PAGES.length;
    let m;
    if (r.nav !== 'resetAll') ring.clear();
    if (r.nav === 'topics') {
      tn.topics = !tn.topics;
    } else if (tn.topics && r.nav === 'close') {
      tn.close();
      return;
    } else if (tn.topics && (m = /^topic-(\d+)$/.exec(String(r.nav)))) {
      tn.page = Math.min(np - 1, Number(m[1]));
      tn.sub = 0;
      tn.topics = false;
    } else if (r.nav === 'prev') {
      if (tn.sub > 0) tn.sub--;
      else {
        tn.page = (tn.page + np - 1) % np;
        tn.sub = subsOf(tn.page) - 1;
      }
    } else if (r.nav === 'next') {
      if (tn.sub < subsOf(tn.page) - 1) tn.sub++;
      else {
        tn.page = (tn.page + 1) % np;
        tn.sub = 0;
      }
    } else if (r.nav === 'close') {
      tn.close();
      return;
    } else if (r.nav === 'copy') {
      onCopy(copyText(tn.values));
      return;
    } else if (r.nav === 'resetAll') {
      // two presses: the first arms the ring, the second inside its 3 s resets; with nothing changed there is nothing to lose
      if (Object.keys(tn.values).length && !ring.press('resetAll')) {
        tn.draw();
        return;
      }
      tn.values = {};
      onChange(tn.values, null);
    } else if (r.nav === 'log' || r.nav === 'sets' || r.nav === 'shots') {
      tabGo(ctx, 'tuning', r.nav);
      return;
    } else if (r.nav === 'tuning') return;
    else if (r.values) {
      tn.values = r.values;
      onChange(tn.values, r.changed);
    }
    tn.draw();
  };
  tn.setPlace = (pl) => {
    tn.place = pl;
    if (host) host.setPlace(pl);
    else panel.setPlace(pl);
  };
  // hosted: another tab is shown (the panel stays the Debug panel's)
  tn.detach = () => {
    if (tn.closed) return;
    tn.closed = true;
    ring.dispose();
  };
  tn.close = () => {
    if (tn.closed) return;
    if (host) {
      tn.detach();
      host.close();
      if (typeof ctx.debugClosed === 'function') ctx.debugClosed();
      return;
    }
    tn.closed = true;
    ring.dispose();
    if (typeof ctx.unregisterPanel === 'function') ctx.unregisterPanel(id);
    if (typeof ctx.scene.removePanel === 'function') ctx.scene.removePanel(id);
    try {
      panel.dispose();
    } catch {
      /* gone */
    }
  };
  if (!host) {
    if (typeof ctx.registerPanel === 'function') ctx.registerPanel(tn, 'tuning');
    tn.draw();
  }
  return tn;
}
