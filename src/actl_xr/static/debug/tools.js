import { ACTIONS } from '../input/buttons.js';
import { noHapticsSummary } from '../input/hapdiag.js';
import { METHODS } from '../input/haptic.js';
import { LOGICAL, shortLogical, teachPrompt as teachPromptFor } from '../input/logical.js';
import { actionContext, actionsAt, runAction } from '../kinds/actions.js';
import { DEBUG_H, reportBtn, tabsSection } from '../menu/debug.js';
import { page } from '../ui/ui.js';
import { iconBtn, segmented } from '../ui/widgets.js';

const ACTION_LABEL = {
  back: 'Back',
  talk: 'Talk',
  recentre: 'Recentre',
  lockFace: 'Face',
  lockUpright: 'Upright',
};

const srcText = (s) => (s && s.b != null ? String(s.b) : 'dpad-' + (s && s.dpad));

// learned = {right: {back: [{b: 6, short: true}]}} -> "Back = R6" for the first / all learned actions
function learnedText(learned) {
  const out = [];
  for (const hand of ['right', 'left']) {
    const h = learned && learned[hand];
    if (!h || typeof h !== 'object') continue;
    for (const act of ACTIONS) {
      const arr = Array.isArray(h[act]) ? h[act] : [];
      for (const src of arr) {
        if (!src) continue;
        out.push(
          (ACTION_LABEL[act] || act) + ' = ' + (hand === 'right' ? 'R' : 'L') + srcText(src),
        );
        break; // the first source of each action is the learned one shown
      }
    }
  }
  return out.join(' · ');
}

function chosenHow(line, hand) {
  const rl = hand === 'left' ? 'L' : 'R';
  const re = new RegExp('(?:^|\\|)\\s*' + rl + '\\s+(\\w+)\\s+(?:ok|\\()');
  const m = re.exec(String(line || ''));
  return m ? m[1] : null;
}

// s: { hapticLine, buttonsLog, learn {armed, learned, note}, probes: [{id, label, heading?, choice?: {label, options: [[value, text]]},
//      value, busy, line}], actions: [{id, label, sym?}] (xr.actions where 'tools') } -> ui page result
export function toolsPage(s = {}, measure) {
  const hapticLine = String(s.hapticLine != null ? s.hapticLine : 'no haptics yet');
  // the whole message stays readable (one wrapped mono row per line, long lines wrap to 3) and a plain verdict goes on top
  const hapSummary = noHapticsSummary(hapticLine);
  // ONE wrapped details row (the lines joined), so the page keeps the Log page's height; the verdict (all none) replaces 1 of its 4 lines
  const hapDetail = hapticLine.split('\n').filter(Boolean).join(' | ') || 'no haptics yet';
  const hapRows = [{ text: hapDetail, role: 'mono', maxLines: hapSummary ? 3 : 4, data: true }];
  const logLines = (Array.isArray(s.buttonsLog) ? s.buttonsLog : []).slice(-6).map(String);
  const learn =
    s.learn && typeof s.learn === 'object'
      ? s.learn
      : s.learnState && typeof s.learnState === 'object'
        ? s.learnState
        : {};
  const armed = learn.armed || s.armed || null;
  const learned = learn.learned || s.learned || {};
  const note = String(learn.note != null ? learn.note : s.learnNote != null ? s.learnNote : '');
  const cap = s.capture && typeof s.capture === 'object' ? s.capture : {};
  const teach = s.teach && typeof s.teach === 'object' ? s.teach : {};
  const teachActive = !!teach.active;
  const teachLogical =
    teach.logical && LOGICAL.includes(teach.logical)
      ? teach.logical
      : teachActive
        ? LOGICAL[Math.max(0, Math.min(LOGICAL.length - 1, Number(teach.i) || 0))]
        : null;
  const teachText = String(teach.prompt || (teachLogical ? teachPromptFor(teachLogical) : ''));
  const learnStatus = teachActive
    ? teachText || 'Press the highlighted button (or Skip)'
    : armed
      ? 'Press a button…'
      : note ||
        learnedText(learned) ||
        (teach.note ? String(teach.note) : 'No learned buttons yet');

  const learnBtn = (id, act, label) => {
    const on = armed === act;
    return { id, label, style: on ? 'sel' : 'plain' };
  };
  const diagramLabel = (l) =>
    l === 'R.STICK' || l === 'L.STICK'
      ? 'Stick'
      : l === 'L.UP'
        ? '▲'
        : l === 'L.DOWN'
          ? '▼'
          : l === 'L.LEFT'
            ? '◀'
            : l === 'L.RIGHT'
              ? '▶'
              : l === 'L.X'
                ? 'LX'
                : l === 'L.Y'
                  ? 'LY'
                  : shortLogical(l);
  const diagramCell = (l) => ({
    id: 'ctl-' + l,
    label: diagramLabel(l),
    style: teachLogical === l ? 'sel' : 'plain',
    disabled: true,
  });
  const diagram = teachActive
    ? [
        {
          h: 'compact',
          gap: 4,
          cellGap: 6,
          cells: ['R.A', 'R.B', 'R.X', 'R.Y', 'R.STICK', 'L.X'].map(diagramCell),
        },
        {
          h: 'compact',
          gap: 4,
          cellGap: 6,
          cells: ['L.UP', 'L.DOWN', 'L.LEFT', 'L.RIGHT', 'L.STICK', 'L.Y'].map(diagramCell),
        },
      ]
    : [];

  const sections = [
    tabsSection('tools'),
    ...(teachActive
      ? []
      : [
          {
            gap: 4,
            card: {
              heading: 'Haptics',
              sections: [
                ...(hapSummary
                  ? [{ text: hapSummary, role: 'meta', maxLines: 3, data: true }]
                  : []),
                ...hapRows,
                {
                  h: 'compact',
                  gap: 4,
                  buttons: [
                    { id: 'hap-test-left', label: 'Test left', sym: 'hand' },
                    { id: 'hap-test-right', label: 'Test right', sym: 'hand' },
                    { id: 'hap-test-all', label: 'Try all' },
                    { id: 'cp-open', label: 'Clue positions…', sym: 'tune' }, // the lazy debug/cluepanel.js sub-page
                  ],
                },
              ],
            },
          },
        ]),
    {
      gap: 4,
      card: {
        heading: cap.on ? 'Buttons · capturing' : 'Buttons',
        sections: [
          ...(logLines.length
            ? logLines.map((l, i) => ({
                text: l,
                role: 'mono',
                maxLines: 1,
                data: true,
                gap: i ? 0 : 8,
              }))
            : []),
          ...(teachActive || armed || note || learnedText(learned) || teach.note
            ? [{ text: learnStatus, role: 'meta', maxLines: 2, data: true }]
            : []),
          ...diagram,
          ...(Array.isArray(teach.aliases) ? teach.aliases : [])
            .slice(0, 2)
            .map((t) => ({ text: String(t), role: 'meta', maxLines: 1, data: true })),
          ...(teachActive
            ? [
                {
                  h: 'compact',
                  gap: 4,
                  buttons: [
                    { id: 'bt-teach', label: 'Teaching…', sym: 'keyboard', style: 'sel' },
                    // Teach never refuses; every step can be skipped, stepped back or marked as not existing
                    { id: 'bt-back', label: 'Back', disabled: !teach.canBack },
                    { id: 'bt-skip', label: 'Skip' },
                    { id: 'bt-none', label: 'Not on it' },
                    ...(Array.isArray(teach.also) && teach.also.length
                      ? [
                          {
                            id: 'bt-reassign',
                            label: 'Take from ' + teach.also.join(','),
                            style: 'danger',
                          },
                        ]
                      : []),
                    { id: 'bt-reset', label: 'Reset all', sym: 'refresh' },
                  ],
                },
              ]
            : [
                {
                  h: 'compact',
                  gap: 4,
                  cellGap: 6,
                  cells: [
                    { id: 'bt-teach', label: 'Teach', style: 'plain' },
                    { id: 'bt-skip', label: 'Skip', disabled: true },
                    learnBtn('bt-learn-back', 'back', 'Back'),
                    learnBtn('bt-learn-talk', 'talk', 'Talk'),
                    learnBtn('bt-learn-recentre', 'recentre', 'Rec'),
                    { id: 'bt-reset', label: 'Reset all' },
                  ],
                },
              ]),
        ],
      },
    },
    ...(teachActive ? [] : Array.isArray(s.probes) ? s.probes : []).map((p) => {
      const opts = p.choice && Array.isArray(p.choice.options) ? p.choice.options : [];
      return {
        gap: 4,
        card: {
          heading: p.heading || p.label,
          sections: [
            ...(opts.length
              ? [
                  {
                    cells: segmented(
                      'pr-' + p.id + '-choice',
                      opts.map(([k, t]) => ({ key: k, label: t })),
                      p.value,
                    ),
                    h: 'compact',
                  },
                ]
              : []),
            ...(p.line ? [{ text: String(p.line), role: 'meta', maxLines: 2, data: true }] : []),
            {
              h: 'compact',
              gap: 4,
              buttons: [
                {
                  id: 'pr-' + p.id,
                  label: p.busy ? 'Probing…' : p.label,
                  sym: p.sym || 'search',
                  busy: !!p.busy,
                  disabled: !!p.busy,
                },
              ],
            },
          ],
        },
      };
    }),
    // the buttons of other plugins
    ...(!teachActive && s.actions && s.actions.length
      ? [
          {
            gap: 4,
            card: {
              sections: [
                {
                  h: 'compact',
                  gap: 4,
                  buttons: s.actions.map((a) => ({
                    id: 'act-' + a.id,
                    label: a.label,
                    sym: a.sym,
                  })),
                },
              ],
            },
          },
        ]
      : []),
  ];
  const r = page({
    kind: 'debug',
    H: DEBUG_H,
    title: 'Tools',
    sub: '',
    sym: 'debug',
    frame: 'plain',
    measure,
    // Capture buttons (log only) in the header (the cards fill the page): every press only logged for 30 s, a
    // Stop panel in front, Send report carries the lines; red while capturing (a press stops it from the 2D preview / mouse)
    headerButtons: [
      cap.on
        ? iconBtn('bt-capture', 'stop', { tip: 'Stop capture', style: 'danger' })
        : iconBtn('bt-capture', 'debug', { tip: 'Capture buttons (log only)' }),
      reportBtn(),
      iconBtn('close', 'close', { tip: 'Close' }),
    ],
    sections,
  });
  return r;
}

export const toolsSpec = (s, measure) => toolsPage(s, measure).spec;

// The hosted Tools controller (like createTuning(ctx, {host})): ctx = { hapticLine, hapticTest, buttonsLog, learn, learnState,
// resetButtons, probes() -> [{id, label, heading?, sym?, choice?}], runProbe(id, value) -> Promise<summary text>, report }.
export function createTools(ctx = {}, host = null) {
  const panel = host ? host.panel : null;
  const tl = { id: host ? host.id : 'xr-tools', panel, closed: false, hosted: !!host };
  let lastSpec = null;
  const pr = new Map(); // probe id -> {value, busy, line}
  let allTimers = [];
  let cp = null; // the Clue positions sub-page (lazy), replaces the Tools page while it is open
  const redraw = () => {
    if (tl.closed) return;
    if (host && typeof host.draw === 'function') host.draw();
    else tl.render();
  };
  const call = (name, ...args) =>
    typeof ctx[name] === 'function' ? ctx[name](...args) : undefined;
  const probeList = () => {
    const l = call('probes');
    return Array.isArray(l) ? l.filter((p) => p && typeof p.id === 'string') : [];
  };
  function probeState(p) {
    if (!pr.has(p.id)) {
      const opts = p.choice && Array.isArray(p.choice.options) ? p.choice.options : [];
      pr.set(p.id, {
        value:
          p.choice && p.choice.default != null ? p.choice.default : opts[0] ? opts[0][0] : null,
        busy: false,
        line: '',
      });
    }
    return pr.get(p.id);
  }
  const state = () => ({
    hapticLine:
      String(call('hapticLine') || '') +
      (call('hapticWhy') ? '\n' + String(call('hapticWhy')) : ''), // + why (sources / the verbose test)
    buttonsLog: Array.isArray(call('buttonsLog')) ? call('buttonsLog') : [],
    learn: (() => {
      const v = call('learnState');
      return v && typeof v === 'object' ? v : {};
    })(),
    probes: probeList().map((p) => ({ ...p, ...probeState(p) })),
    actions: actionsAt('tools', actionContext(ctx)),
    capture: (() => {
      const v = call('captureState');
      return v && typeof v === 'object' ? v : {};
    })(),
    teach: (() => {
      const v = call('teachState');
      return v && typeof v === 'object' ? v : {};
    })(),
  });
  tl.render = () => {
    if (tl.closed) return null;
    const measure = panel
      ? panel.measureFn
      : typeof ctx.measure === 'function'
        ? ctx.measure
        : undefined;
    const r = cp ? { spec: cp.spec(measure) } : toolsPage(state(), measure);
    lastSpec = r.spec;
    if (panel && typeof panel.draw === 'function') panel.draw(lastSpec);
    return lastSpec;
  };
  tl.draw = () => {
    if (tl.closed) return;
    if (host && typeof host.draw === 'function') host.draw();
    else tl.render();
  };
  tl.spec = () => lastSpec;
  tl.sliderAt = (button) => (cp ? cp.sliderAt(button) : null);
  tl.slide = (button, x, phase) => (cp ? cp.slide(button, x, phase) : false);
  tl.state = () => ({
    probes: Object.fromEntries([...pr].map(([k, v]) => [k, { ...v }])),
    closed: tl.closed,
  });
  tl.press = (button) => {
    if (tl.closed) return false;
    const b = String(button || '');
    if (b === 'cp-open' && !cp) {
      import('./cluepanel.js')
        .then((m) => {
          if (tl.closed || cp) return;
          cp = m.createCluePanel(ctx, redraw);
          cp.start();
          redraw();
        })
        .catch(() => {});
      return true;
    }
    if (cp && b === 'cp-back') {
      cp.dispose();
      cp = null;
      redraw();
      return true;
    }
    if (cp && cp.press(b)) return true;
    if (b.startsWith('act-')) return runAction('tools', b.slice(4), actionContext(ctx));
    for (const p of probeList()) {
      const ps = probeState(p);
      const opts =
        p.choice && Array.isArray(p.choice.options) ? p.choice.options.map((o) => o[0]) : [];
      const cid = 'pr-' + p.id + '-choice';
      if (b === cid && opts.length) {
        ps.value = opts[(opts.indexOf(ps.value) + 1) % opts.length];
        redraw();
        return true;
      }
      if (b.startsWith(cid + '-')) {
        const v = b.slice(cid.length + 1);
        if (opts.includes(v)) {
          ps.value = v;
          redraw();
          return true;
        }
        return false;
      }
      if (b === 'pr-' + p.id) {
        if (ps.busy) return true;
        ps.busy = true;
        redraw();
        const finish = (sum) => {
          ps.busy = false;
          ps.line = String(sum == null ? '' : sum);
          redraw();
        };
        const fail = (err) => {
          ps.busy = false;
          ps.line = String((err && err.message) || err || 'error');
          redraw();
        };
        try {
          const r = call('runProbe', p.id, ps.value);
          if (r && typeof r.then === 'function') r.then(finish, fail);
          else finish(r);
        } catch (err) {
          fail(err);
        }
        return true;
      }
    }
    if (b === 'bt-learn-back' || b === 'bt-learn-talk' || b === 'bt-learn-recentre') {
      const act = b.slice('bt-learn-'.length);
      const st = call('learnState') || {};
      call('learn', st.armed === act ? null : act);
      redraw();
      return true;
    }
    if (b === 'bt-teach') {
      const st = call('teachState') || {};
      if (st.active) call('teachCancel');
      else call('teachStart');
      redraw();
      return true;
    }
    if (b === 'bt-skip') {
      const st = call('teachState') || {};
      if (st.active) call('teachSkip');
      redraw();
      return true;
    }
    if (b === 'bt-back' || b === 'bt-none' || b === 'bt-reassign') {
      const st = call('teachState') || {};
      if (st.active)
        call(b === 'bt-back' ? 'teachBack' : b === 'bt-none' ? 'teachNone' : 'teachReassign');
      redraw();
      return true;
    }
    if (b === 'bt-reset') {
      call('resetButtons');
      redraw();
      return true;
    }
    if (b === 'bt-capture') {
      call('captureToggle');
      redraw();
      return true;
    }
    if (b === 'hap-test-left' || b === 'hap-test-right') {
      const hand = b === 'hap-test-right' ? 'right' : 'left';
      const how = chosenHow(call('hapticLine'), hand);
      call('hapticTest', hand, how || undefined); // one pulse; its exact outcome and timing go to the log
      return true;
    }
    if (b === 'hap-test-all') {
      call('hapticDiag', 'right'); // every method on a fresh source, the right hand then the left, outcome per call in the log and the card
      for (const t of allTimers) clearTimeout(t);
      allTimers = [];
      const jobs = [];
      for (const how of METHODS) for (const hand of ['left', 'right']) jobs.push([hand, how]);
      jobs.forEach(([hand, how], i) => {
        if (i === 0) {
          call('hapticTest', hand, how);
          return;
        }
        const t = setTimeout(() => {
          if (!tl.closed) call('hapticTest', hand, how);
        }, i * 700);
        allTimers.push(t);
      });
      return true;
    }
    if (b === 'report') {
      call('report');
      return true;
    }
    return false;
  };
  tl.detach = () => {
    if (cp) {
      cp.dispose();
      cp = null;
    }
    tl.closed = true;
    for (const t of allTimers) clearTimeout(t);
    allTimers = [];
  };
  return tl;
}
