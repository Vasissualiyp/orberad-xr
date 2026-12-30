import { atHead, hUnits } from './menu.js';
import { createPanel } from '../ui/panel.js';
import * as T from '../ui/theme.js';
import { page as UIPage } from '../ui/ui.js';
import { iconBtn, tabs } from '../ui/widgets.js';
import { zW } from '../ui/zoom.js';

export const DEBUG_LINES = 11; // the old fixed window; the panel now shows as many log lines as fit (debugPage)

// ---- the Debug family: one tab bar (Log | Tuning | Sets n | Shots n) under every header, a two-press ring for what destroys something ----------
export const TAB_IDS = {
  log: 'log',
  tuning: 'tuning',
  sets: 'sets',
  shots: 'shots',
  tools: 'tools',
};

// `cur` = the panel's own tab; `ids` renames a tab's id where the panel kept an older one (Movesets / Screenshots: `other` is the sibling's tab);
// `counts` = {sets, shots}. -> one `cells` section
export function tabsSection(cur, counts = {}, ids = {}) {
  const items = [
    { key: 'log', label: 'Log' },
    { key: 'tuning', label: 'Tuning' },
    { key: 'sets', label: 'Sets' },
    { key: 'shots', label: 'Shots' },
    { key: 'tools', label: 'Tools' },
  ];
  return {
    cells: tabs('tab', items, cur, {
      ids: { ...TAB_IDS, ...ids },
      counts: Object.fromEntries(
        ['sets', 'shots'].filter((k) => counts[k] > 0).map((k) => [k, counts[k]]),
      ),
    }),
    h: 'compact',
    gap: 8,
  };
}

// a tab press (pure routing): the panel's own tab does nothing, another one opens (never closes) that panel through the host's `showTab`
export function tabGo(ctx, cur, name) {
  if (name === cur) return false;
  if (typeof ctx.showTab === 'function') {
    ctx.showTab(name);
    return true;
  }
  if (name === 'tuning' && typeof ctx.openTuning === 'function') {
    ctx.openTuning();
    return true;
  }
  if (name === 'sets' && typeof ctx.openMovesets === 'function') {
    ctx.openMovesets();
    return true;
  }
  return false;
}

// the two-press ring's state machine: the first press arms for `ms`, a second one for the same id inside the window fires.
// -> { arm: {id, until} | null, fire }
export function armStep(arm, id, now = Date.now(), ms = T.MOTION.arm) {
  if (arm && arm.id === id && now < arm.until) return { arm: null, fire: true };
  return { arm: { id, until: now + ms }, fire: false };
}

// the ring's owner: arm / disarm a button on its panel, and redraw when the window lapses
export function armKeeper(panel, redraw) {
  let arm = null,
    timer = null;
  const clear = () => {
    arm = null;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    try {
      panel.setArm && panel.setArm(null);
    } catch {
      /* gone */
    }
  };
  return {
    get: () => (arm && Date.now() < arm.until ? arm : null),
    // a press of `id` -> true when it fires (armed before), else arms it
    press(id) {
      const r = armStep(arm && Date.now() < arm.until ? arm : null, id);
      if (r.fire) {
        clear();
        return true;
      }
      clear();
      arm = r.arm;
      try {
        panel.setArm && panel.setArm(id, arm.until);
      } catch {
        /* no overlay */
      }
      timer = setTimeout(() => {
        clear();
        redraw();
      }, T.MOTION.arm + 30);
      return false;
    },
    clear,
    dispose: clear,
  };
}

// a log line's tone by its category (the word after the time)
const LOG_RE = /^\s*[\d.]+s\s+(\S+)\s/;

export function logTone(line) {
  const m = LOG_RE.exec(String(line));
  const k = m ? m[1] : '';
  return /err|crash|fail|lost/i.test(k)
    ? 'err'
    : /warn|slow/i.test(k) || /\b(frame gap|slow frame)\b/.test(String(line))
      ? 'warn'
      : /^prev$/.test(k)
        ? 'idle'
        : null;
}

// The live readouts at the top of the debug panel: build, frame times, draw calls, textures and paints, the inputs the headset reports.
export function readoutLines(info) {
  const i = info || {};
  const st = i.stats || {};
  const out = [];
  out.push(
    `build ${i.build || '?'} · ${i.mode || '?'}${i.lite ? ' · LITE' : ''}${i.reduced ? ' · reduced motion' : ''}`,
  );
  out.push(
    `frame p95 ${st.p95ms || 0} ms · work p95 ${st.workP95 || 0} ms · ${st.fpsAvg || 0} fps · ${st.drawCalls || 0} calls · ${st.triangles || 0} tris`,
  );
  if (i.fleet)
    out.push(
      `fleet ${i.fleet.agents} orbs · ${i.fleet.groups} spheres · ${i.fleet.projects} crystals · ${i.fleet.labels} labels`,
    );
  const pan = Array.isArray(i.panels) ? i.panels : [];
  out.push(
    'textures ' +
      (st.textures || 0) +
      ' · ' +
      (pan.length
        ? pan.map((p) => `${p.id.slice(0, 10)} ${p.px[0]}x${p.px[1]} ${p.paints}p`).join(' · ')
        : 'no panels'),
  );
  const inputs = Array.isArray(i.inputs) ? i.inputs : [];
  if (!inputs.length) out.push('inputs: none reported');
  for (const s of inputs.slice(0, 3)) {
    out.push(
      `${s.handedness || '-'} ${s.mode || '?'}${s.hand ? ' hand' : ''} ${s.buttons || 0}b ${s.axes || 0}a [${(s.profiles || []).join(',')}]` +
        (s.pressed && s.pressed.length ? ' pressed ' + s.pressed.join(',') : ''),
    );
  }
  return out;
}

// The Debug panel: tabs, the readouts card, the log card (as many lines as fit, tinted by category), then ONE row: the transport at the left
// (Record, Mark, Shot, Bare 10 s) and the log's own icons at the right. `s`: { info (readoutLines input), all (the log lines, oldest first),
// scroll, summary, rec {active, elapsed, count}, shot {left, count} } -> the page result plus `lines` (how many log lines fit) and `count`.
export const DEBUG_H = hUnits(1.0, 0.8);

export function debugPage(s = {}, measure) {
  const all = Array.isArray(s.all) ? s.all : [];
  const rec = s.rec || { active: false, elapsed: 0, count: 0 },
    shot = s.shot || { left: 0, count: 0 };
  const rep = s.report || {},
    repLine = reportLine(rep);
  const end = all.length - Math.max(0, Number(s.scroll) || 0);
  const readouts = readoutLines(s.info).map(String);
  // a zoomed-in panel (less width in units) turns Mark / Shot / Bare into icon buttons so the transport stays one row
  const narrow = zW() < 960,
    icons = true; // Mark and Bare are icon buttons (with a tip) so the transport and the log icons share one row
  const footer = [
    narrow && !rec.active
      ? iconBtn('record', 'record', { tip: 'Record' })
      : {
          id: 'record',
          label: rec.active
            ? (narrow ? '' : 'Stop ') + Math.floor(rec.elapsed / 1000) + ' s'
            : 'Record',
          sym: rec.active ? 'stop' : 'record',
          style: rec.active ? 'danger' : 'plain',
        },
    // Mark drops a text marker while recording
    icons
      ? iconBtn('mark', 'flag', { tip: 'Mark', disabled: !rec.active })
      : { id: 'mark', label: 'Mark', sym: 'flag', style: 'plain', disabled: !rec.active },
    // Shot counts down (Tuning > shot.delay), then takes a picture of the scene; again while counting = cancel
    narrow && !(shot.left > 0)
      ? iconBtn('shot', 'shot', { tip: 'Screenshot' })
      : {
          id: 'shot',
          label: shot.left > 0 ? (narrow ? '' : 'Shot ') + shot.left : 'Shot',
          sym: 'shot',
          style: shot.left > 0 ? 'danger' : 'plain',
        },
    // the AR frame-rate baseline: hides the scene for 10 s and logs the perf windows
    icons
      ? iconBtn('bare', 'eyeoff', { tip: 'Bare 10 s: hide the scene for 10 s' })
      : { id: 'bare', label: 'Bare 10 s', sym: 'eyeoff' },
    iconBtn('up', 'up', { tip: 'Older' }),
    iconBtn('down', 'down', { tip: 'Newer' }),
    iconBtn('clear', 'trash', { tip: 'Clear the log' }),
  ];
  const make = (n) =>
    UIPage({
      kind: 'debug',
      H: DEBUG_H,
      title: 'Debug',
      sub: s.summary || '',
      sym: 'debug',
      frame: 'plain',
      measure,
      chip: rec.active
        ? { text: 'REC ' + Math.floor(rec.elapsed / 1000) + ' s', colour: T.TONE.err.fg }
        : { text: all.length + ' lines', colour: '#8f98ab' },
      headerButtons: [reportBtn(), iconBtn('close', 'close', { tip: 'Close' })],
      sections: [
        tabsSection('log', { sets: rec.count, shots: shot.count }),
        // Send report, as on the 2D /xr page (the probe report with the log, the attached movesets and shots), and how the last one went
        {
          cells: [
            {
              id: 'report-row',
              label: rep.busy ? 'Sending…' : 'Send report',
              sym: 'send',
              style: 'primary',
              w: 300,
              ...(rep.busy ? { busy: true } : {}),
            },
            {
              id: 'report-state',
              label: repLine.text,
              widget: 'value',
              style: 'plain',
              static: true,
              data: true,
            },
          ],
          h: 'std',
          gap: 8,
        },
        {
          card: { sections: [{ text: readouts, role: 'mono', maxLines: 1, data: true, gap: 0 }] },
          gap: 8,
        },
        {
          card: {
            sections: all.slice(Math.max(0, end - n), Math.max(0, end)).map((l, i) => ({
              text: l,
              role: 'mono',
              maxLines: 1,
              data: true,
              gap: i ? 0 : 8,
              colour: logTone(l) ? T.toneOf(logTone(l)).fg : undefined,
            })),
          },
        },
      ],
      footer: { buttons: footer, h: 'std' },
    });
  const lh = T.font('debug', 'mono').line;
  const probe = make(0);
  let n = Math.max(1, Math.floor((probe.limit - probe.used) / lh));
  while (n > 1 && make(n).overflow) n--;
  const res = make(n);
  return { ...res, lines: n, count: all.length };
}

export const debugSpec = (s, measure) => debugPage(s, measure).spec;

// the Debug panel is ONE panel (`xr-debug`) whose tabs are pages of it: a tab press swaps the page in place (the old page is detached:
// no second window, no stale panel), Close closes the whole panel. The Log page is the host's own; Tuning / Sets / Shots come from `ctx.debugView(tab,
// host)` (ctl/ makes them with createTuning / createMovesets in hosted mode). Every page's header has Send report (`report`, the 2D page's probe
// report with the log, the attached movesets and shots), the Log page also a labelled Send report row with the last result.
export const DEBUG_TABS = ['log', 'tuning', 'sets', 'shots', 'tools'];

export const DEBUG_KIND = {
  log: 'debug',
  tuning: 'tuning',
  sets: 'movesets',
  shots: 'shots',
  tools: 'debug',
};

// the old panel ids of the tabs: a press addressed to one goes to the Debug panel while that tab is shown (ctl/ pressPanel)
export const DEBUG_ALIAS = { 'xr-tuning': 'tuning', 'xr-movesets': 'sets', 'xr-shots': 'shots' };

export const reportBtn = () => iconBtn('report', 'send', { tip: 'Send report' });

// the report's state line: {busy, ok, at, text} -> {text, tone}
export function reportLine(r) {
  const x = r || {};
  if (x.busy) return { text: 'Sending the report…', tone: 'info' };
  if (x.ok === true) return { text: 'Report sent' + (x.text ? ' · ' + x.text : ''), tone: 'ok' };
  if (x.ok === false) return { text: 'Report failed: ' + (x.text || 'error'), tone: 'err' };
  return { text: 'Log, movesets and shots that are attached go to the server', tone: 'idle' };
}

// what a press on the Debug panel does on tab `cur` (pure): {act: 'report' | 'close' | 'show', tab} | {act: 'stay'} (its own tab) | {act: 'page'}
// (the page's own button); `other` is the Sets / Shots page's id for its sibling's tab
const LOG_ACTS = ['record', 'mark', 'shot', 'bare', 'up', 'down', 'clear'];

export function debugPress(cur, button) {
  const b = String(button == null ? '' : button);
  if (b === 'report' || b === 'report-row') return { act: 'report' };
  if (b === 'close') return { act: 'close' };
  if (LOG_ACTS.includes(b)) return { act: 'log' }; // the Log page's transport and scroll (no other page has these ids)
  const want =
    b === 'other'
      ? cur === 'sets'
        ? 'shots'
        : cur === 'shots'
          ? 'sets'
          : null
      : DEBUG_TABS.includes(b)
        ? b
        : null;
  if (want) return want === cur ? { act: 'stay' } : { act: 'show', tab: want };
  return { act: 'page' };
}

export function createDebug(ctx, log, { summary = () => '', info = () => ({}), tab = 'log' } = {}) {
  const THREE = ctx.scene && ctx.scene.THREE;
  const id = 'xr-debug';
  const panel = createPanel({ id, w: 1.0, h: 0.8, kind: 'debug', THREE });
  const head = ctx.head();
  const dbg = {
    id,
    panel,
    place: atHead(head, -28, 1.25, -0.05),
    closed: false,
    kind: 'debug',
    scroll: 0,
    lines: DEBUG_LINES,
    tab: 'log',
    view: null,
    switches: 0,
  };
  panel.setPlace(dbg.place);
  if (typeof ctx.scene.addPanel === 'function') ctx.scene.addPanel(panel);
  const unsub = log.on(() => {
    if (!dbg.scroll && dbg.tab === 'log') dbg.draw();
  });
  const report = () => (typeof ctx.reportState === 'function' ? ctx.reportState() : null);
  const renderLog = () => {
    const all = log.tail(400);
    const res = debugPage(
      {
        info: info(),
        all,
        scroll: dbg.scroll,
        summary: summary(),
        report: report(),
        rec: typeof ctx.recState === 'function' ? ctx.recState() : null,
        shot: typeof ctx.shotState === 'function' ? ctx.shotState() : null,
      },
      panel.measureFn,
    );
    dbg.lines = res.lines;
    panel.draw(res.spec);
  };
  // the page drawn now; a hosted view's own draw() comes back here, so the zoom wrapper ctl/ puts on dbg.draw covers every page
  dbg.draw = () => {
    if (dbg.closed) return;
    if (typeof panel.setKind === 'function') panel.setKind(DEBUG_KIND[dbg.tab] || 'debug');
    if (dbg.tab !== 'log' && dbg.view && !dbg.view.closed && typeof dbg.view.render === 'function')
      dbg.view.render();
    else renderLog();
  };
  dbg.show = (name) => {
    if (dbg.closed || !DEBUG_TABS.includes(name)) return false;
    if (name === dbg.tab && (name === 'log' || (dbg.view && !dbg.view.closed))) {
      dbg.draw();
      return false;
    }
    const old = dbg.view;
    dbg.view = null;
    if (old && typeof old.detach === 'function') {
      try {
        old.detach();
      } catch {
        /* gone */
      }
    }
    try {
      if (typeof panel.setArm === 'function') panel.setArm(null);
    } catch {
      /* no overlay */
    }
    if (name !== 'log') {
      const v = typeof ctx.debugView === 'function' ? ctx.debugView(name, dbg) : null;
      if (!v) {
        dbg.tab = 'log';
        dbg.draw();
        return false;
      }
      dbg.view = v;
    }
    dbg.tab = name;
    dbg.switches++;
    dbg.draw();
    return true;
  };
  // what a hosted view forwards for the bars (Tuning's sliders: the slider drag asks the registered object)
  dbg.sliderAt = (button) =>
    dbg.tab !== 'log' && dbg.view && typeof dbg.view.sliderAt === 'function'
      ? dbg.view.sliderAt(button)
      : null;
  dbg.slide = (button, x, phase) =>
    dbg.tab !== 'log' && dbg.view && typeof dbg.view.slide === 'function'
      ? dbg.view.slide(button, x, phase)
      : false;
  dbg.spec = () => panel._spec;
  const pressLog = (button) => {
    const step = Math.max(1, dbg.lines - 3);
    if (button === 'up')
      dbg.scroll = Math.min(Math.max(0, log.tail(400).length - dbg.lines), dbg.scroll + step);
    else if (button === 'down') dbg.scroll = Math.max(0, dbg.scroll - step);
    else if (button === 'clear') {
      log.clear();
      dbg.scroll = 0;
    } else if (button === 'record') {
      if (typeof ctx.recToggle === 'function') ctx.recToggle();
    } else if (button === 'mark') {
      if (typeof ctx.recMark === 'function') ctx.recMark();
    } else if (button === 'shot') {
      if (typeof ctx.shotToggle === 'function') ctx.shotToggle();
    } else if (button === 'bare') {
      if (typeof ctx.bare10 === 'function') ctx.bare10();
      return;
    }
    dbg.draw();
  };
  // Back on the Debug panel returns a tab to the Log page, or closes the panel from Log
  dbg.back = () => {
    if (dbg.closed) return false;
    if (dbg.tab !== 'log') {
      dbg.show('log');
      return true;
    }
    dbg.close();
    if (typeof ctx.debugClosed === 'function') ctx.debugClosed();
    return true;
  };
  dbg.press = (button) => {
    if (dbg.closed) return;
    const b = String(button || ''),
      r = debugPress(dbg.tab, b);
    if (r.act === 'report') {
      if (typeof ctx.sendReport === 'function') ctx.sendReport();
      return;
    }
    if (r.act === 'close') {
      dbg.close();
      if (typeof ctx.debugClosed === 'function') ctx.debugClosed();
      return;
    }
    if (r.act === 'show') {
      dbg.show(r.tab);
      return;
    }
    if (r.act === 'stay') return;
    if (r.act === 'log' || dbg.tab === 'log') {
      pressLog(b);
      return;
    }
    if (dbg.view && typeof dbg.view.press === 'function') dbg.view.press(b);
  };
  dbg.setPlace = (pl) => {
    dbg.place = pl;
    panel.setPlace(pl);
  };
  dbg.close = () => {
    if (dbg.closed) return;
    const v = dbg.view;
    dbg.view = null;
    if (v && typeof v.detach === 'function') {
      try {
        v.detach();
      } catch {
        /* gone */
      }
    }
    dbg.closed = true;
    unsub();
    if (typeof ctx.unregisterPanel === 'function') ctx.unregisterPanel(id);
    if (typeof ctx.scene.removePanel === 'function') ctx.scene.removePanel(id);
    try {
      panel.dispose();
    } catch {
      /* gone */
    }
  };
  if (typeof ctx.registerPanel === 'function') ctx.registerPanel(dbg, 'debug');
  if (tab !== 'log' && DEBUG_TABS.includes(tab)) dbg.show(tab);
  else dbg.draw();
  return dbg;
}
