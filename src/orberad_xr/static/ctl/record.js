import { startPtt, stopPtt, toast } from './chats.js';
import { panelsHook, showDebugTab } from './debug.js';
import { headState } from './view.js';
import * as xrrec from '../input/rec.js';
import { stickAxes } from '../input/rules.js';
import { RASTER } from '../kernel/dims.js';
import { SHOTS_CFG, createMovesets } from '../menu/movesets.js';
import * as xrshot from '../scene/shot.js';
import { valueOf } from '../tuning/tune.js';

function recSnap(ctl) {
  const hands = {};
  ctl.xrControllers.forEach((c, i) => {
    if (c.hand !== 'left' && c.hand !== 'right') return;
    let all = null;
    try {
      if (typeof ctl.scene.gripPoses === 'function')
        all = ctl.scene.gripPoses(i, c.inputSource || null);
    } catch {
      all = null;
    }
    if (!all) {
      try {
        const gp = ctl.scene.gripPose ? ctl.scene.gripPose(i, c.inputSource || null) : null;
        all = gp ? { grip: gp } : {};
      } catch {
        all = {};
      }
    }
    const src = all.grip ? 'grip' : all.hand ? 'hand' : all.ray ? 'ray' : null;
    if (!src) return;
    const pad = c.inputSource && c.inputSource.gamepad;
    const sa = pad ? stickAxes(pad.axes || []) : null;
    hands[c.hand] = {
      src,
      pos: all[src].pos,
      rot: all[src].rot,
      buttons:
        pad && pad.buttons
          ? Array.from(pad.buttons, (b) => ({
              pressed: !!(b && b.pressed),
              value: b ? b.value : 0,
            }))
          : [],
      stick: sa && sa.i >= 0 ? { x: sa.x, y: sa.y } : null,
    };
  });
  return { head: headState(ctl), hands };
}

// a free-text marker at this moment: the browser's prompt on a desktop, else "mark N" (the Debug panel has no keyboard)
export function recMark(ctl, text) {
  if (!ctl.rec.active) {
    toast(ctl, 'Not recording');
    return;
  }
  let t = text;
  if (t == null && !ctl.voiceOn && ctl.hasDom && typeof window.prompt === 'function') {
    try {
      t = window.prompt('Marker text', '');
    } catch {
      t = null;
    }
  }
  const got = ctl.rec.mark(Date.now(), t || 'mark ' + (ctl.rec.marks + 1));
  if (got) {
    ctl.dlog.add('rec', 'marker "' + got + '" at ' + (ctl.rec.elapsed / 1000).toFixed(1) + ' s');
    toast(ctl, 'Marked: ' + got);
  }
  recRedraw(ctl);
}

export function recRedraw(ctl) {
  if (ctl.debugPanel && !ctl.debugPanel.closed) ctl.debugPanel.draw();
  if (ctl.movesetsPanel && !ctl.movesetsPanel.closed) ctl.movesetsPanel.draw();
}

export function recToggle(ctl) {
  if (ctl.rec.active) {
    recStop(ctl, 'button');
    return;
  }
  const hands = {};
  for (const c of ctl.xrControllers)
    if (c.hand === 'left' || c.hand === 'right')
      hands[c.hand] = ((c.inputSource && c.inputSource.profiles) || [])
        .slice(0, 2)
        .join('/')
        .slice(0, 60);
  ctl.rec.start(Date.now(), {
    aim: ctl.aim,
    mode: String(ctl.mode || ''),
    build: String(ctl.build || '').slice(0, 16),
    hands,
  });
  ctl.recNote = '';
  ctl.dlog.add('rec', 'recording started');
  toast(ctl, 'Recording movements…');
  recRedraw(ctl);
}

function recStop(ctl, why) {
  const out = ctl.rec.stop();
  if (!out) {
    ctl.dlog.add('rec', 'stopped (' + why + '): too short, nothing kept');
    toast(ctl, 'Too short: nothing saved');
    recRedraw(ctl);
    return;
  }
  const m = xrrec.add(ctl.recStore, out, Date.now());
  ctl.recNote =
    'Saved as "' +
    m.name +
    '"' +
    (out.capped ? ' (cut: ' + out.capped + ' cap)' : '') +
    '. Name it by voice, or keep the number.';
  ctl.dlog.add(
    'rec',
    'stopped (' +
      why +
      '): "' +
      m.name +
      '" ' +
      (out.dur / 1000).toFixed(1) +
      ' s, ' +
      out.n +
      ' rows' +
      (out.capped ? ', cut by the ' + out.capped + ' cap' : ''),
  );
  toast(ctl, 'Saved "' + m.name + '"');
  openMovesets(ctl, true);
  recRedraw(ctl);
}

export function recTick(ctl, now) {
  if (!ctl.rec.active || !ctl.rec.due(now)) return;
  if (!ctl.rec.sample(now, recSnap(ctl))) recStop(ctl, ctl.rec.capped || 'cap');
}

function recName(ctl, id) {
  if (ctl.ptt.held && ctl.pttHeldRef === ctl.REC_NAME_REF) {
    stopPtt(ctl);
    return;
  } // the second press ends the recording; the transcript names it
  const m = ctl.recStore.sets.find((x) => x.id === id);
  if (!m) return;
  if (ctl.voiceOn) {
    ctl.recNameId = id;
    startPtt(ctl, ctl.REC_NAME_REF);
    recRedraw(ctl);
    return;
  }
  if (ctl.hasDom && typeof window.prompt === 'function') {
    let v = null;
    try {
      v = window.prompt('Moveset name', m.name);
    } catch {
      v = null;
    }
    if (v != null && xrrec.rename(ctl.recStore, id, v))
      ctl.dlog.add('rec', 'named "' + m.name + '"');
    recRedraw(ctl);
    return;
  }
  toast(ctl, 'Voice is off: the name stays "' + m.name + '"');
}

export function recNamed(ctl, text) {
  const id = ctl.recNameId;
  ctl.recNameId = null;
  const t = xrrec.cleanName(text);
  if (id && t && xrrec.rename(ctl.recStore, id, t)) {
    const m = ctl.recStore.sets.find((x) => x.id === id);
    ctl.recNote = 'Named "' + (m && m.name) + '"';
    ctl.dlog.add('rec', ctl.recNote.toLowerCase());
  } else toast(ctl, 'Nothing heard: the name stays');
  recRedraw(ctl);
}

// Sets, Shots and Tuning are tabs of the one Debug panel (showDebugTab); these make the page when the panel asks for it
export function openMovesets(ctl) {
  showDebugTab(ctl, 'sets');
}

export function movesetsView(ctl, host) {
  return createMovesets(
    ctl.ctx,
    {
      sets: () => ctl.recStore.sets,
      naming: () => (ctl.ptt.held && ctl.pttHeldRef === ctl.REC_NAME_REF ? ctl.recNameId : null),
      note: () => ctl.recNote,
      name: (id) => recName(ctl, id),
      attach: (id) => {
        const m = ctl.recStore.sets.find((x) => x.id === id);
        if (m) xrrec.setAttach(ctl.recStore, id, !m.attach);
      },
      discard: (id) => {
        if (xrrec.discard(ctl.recStore, id)) ctl.dlog.add('rec', 'discarded a moveset');
      },
      closed: () => {
        if (ctl.movesetsPanel && ctl.movesetsPanel.closed) ctl.movesetsPanel = null;
      },
      other: () => ({
        label: 'Screenshots ' + ctl.shotStore.sets.length,
        open: () => openShots(ctl, true),
      }),
    },
    undefined,
    host,
  );
}

export function shotRedraw(ctl) {
  if (ctl.debugPanel && !ctl.debugPanel.closed) ctl.debugPanel.draw();
  if (ctl.shotsPanel && !ctl.shotsPanel.closed) ctl.shotsPanel.draw();
  if (ctl.movesetsPanel && !ctl.movesetsPanel.closed) ctl.movesetsPanel.draw();
}

export function shotToggle(ctl) {
  if (ctl.shotBusy) {
    toast(ctl, 'Taking the picture…');
    return;
  }
  if (ctl.shotAt) {
    ctl.shotAt = 0;
    ctl.shotLeft = 0;
    toast(ctl, 'Screenshot cancelled');
    shotRedraw(ctl);
    return;
  }
  const d = Math.round(Number(valueOf(ctl.tuning.values, 'shot.delay')));
  ctl.shotAt = Date.now() + Math.max(0, d) * 1000;
  ctl.shotLeft = Math.max(1, d);
  ctl.dlog.add('shot', 'countdown ' + d + ' s');
  if (d > 0) toast(ctl, 'Screenshot in ' + d + ' s (log panels hide for it)');
  shotRedraw(ctl);
}

export function shotTick(ctl, now) {
  if (!ctl.shotAt || ctl.shotBusy) return;
  const left = Math.ceil((ctl.shotAt - now) / 1000);
  if (left > 0) {
    if (left !== ctl.shotLeft) {
      ctl.shotLeft = left;
      if (left <= 3) toast(ctl, String(left));
      shotRedraw(ctl);
    }
    return;
  }
  ctl.shotAt = 0;
  ctl.shotLeft = 0;
  shotTake(ctl);
}

function shotMeta(ctl, cap, enc) {
  let st = {};
  try {
    st = typeof ctl.scene.stats === 'function' ? ctl.scene.stats() : {};
  } catch {
    /* none */
  }
  const pl = panelsHook(ctl)
    .map((x) => ({ id: String(x.id).slice(0, 40), kind: x.kind, hidden: !!x.hidden }))
    .slice(0, 24);
  const h = headState(ctl);
  return {
    ts: Date.now(),
    aim: ctl.aim,
    mode: String(ctl.mode || ''),
    build: String(ctl.build || '').slice(0, 16),
    eye: cap.eye,
    head: {
      pos: h.pos.map((v) => Math.round(v * 1000) / 1000),
      yaw: Math.round(h.yaw * 1000) / 1000,
    },
    w: enc.w,
    h: enc.h,
    q: enc.quality,
    bytes: enc.bytes,
    ms: Math.round(cap.ms * 10) / 10,
    renderScale: RASTER.fbScale,
    lite: typeof ctl.scene.isLite === 'function' ? !!ctl.scene.isLite() : false,
    fps: st.fpsAvg || 0,
    p95: st.p95ms || 0,
    delay: Number(valueOf(ctl.tuning.values, 'shot.delay')),
    panels: pl,
    hidden: cap.hidden || [],
    passthrough: false,
    rec: !!ctl.rec.active,
    calls: st.drawCalls || 0,
  };
}

async function shotTake(ctl) {
  ctl.shotBusy = true;
  shotRedraw(ctl);
  try {
    const size = Math.round(Number(valueOf(ctl.tuning.values, 'shot.size')));
    const cap = await ctl.scene.capture({ size, hide: xrshot.HIDE_IDS });
    ctl.dlog.add(
      'shot',
      'captured ' +
        cap.w +
        'x' +
        cap.h +
        ' (' +
        cap.eye +
        ') in ' +
        cap.ms.toFixed(1) +
        ' ms (render ' +
        Math.round(cap.timing.render) +
        ', read ' +
        Math.round(cap.timing.read) +
        ')',
    );
    const enc = await xrshot.encodeJpeg(
      xrshot.compose(cap.raw, cap.w, cap.h),
      cap.w,
      cap.h,
      Number(valueOf(ctl.tuning.values, 'shot.quality')),
    );
    if (!enc || !enc.b64) throw new Error('encode failed');
    const m = xrshot.add(ctl.shotStore, { ...enc, meta: shotMeta(ctl, cap, enc) }, Date.now());
    ctl.shotInfo = { id: m.id, name: m.name, w: enc.w, h: enc.h, bytes: enc.bytes, ms: cap.ms };
    ctl.shotNote =
      'Saved "' +
      m.name +
      '" (' +
      Math.round(enc.bytes / 1024) +
      ' KB). Passthrough is not in it. Name it by voice, or keep the number.';
    ctl.dlog.add(
      'shot',
      '"' +
        m.name +
        '" ' +
        enc.w +
        'x' +
        enc.h +
        ' q' +
        enc.quality +
        ' ' +
        Math.round(enc.bytes / 1024) +
        ' KB' +
        (enc.tooBig ? ' (over the cap)' : ''),
    );
    toast(ctl, 'Saved "' + m.name + '"');
    openShots(ctl, true);
  } catch (e) {
    ctl.dlog.add('error', 'shot: ' + ((e && e.message) || e));
    toast(ctl, 'Screenshot failed: ' + ((e && e.message) || 'error'));
  } finally {
    ctl.shotBusy = false;
    shotRedraw(ctl);
  }
}

function shotName(ctl, id) {
  if (ctl.ptt.held && ctl.pttHeldRef === ctl.SHOT_NAME_REF) {
    stopPtt(ctl);
    return;
  }
  const m = ctl.shotStore.sets.find((x) => x.id === id);
  if (!m) return;
  if (ctl.voiceOn) {
    ctl.shotNameId = id;
    startPtt(ctl, ctl.SHOT_NAME_REF);
    shotRedraw(ctl);
    return;
  }
  if (ctl.hasDom && typeof window.prompt === 'function') {
    let v = null;
    try {
      v = window.prompt('Screenshot name', m.name);
    } catch {
      v = null;
    }
    if (v != null && xrshot.rename(ctl.shotStore, id, v))
      ctl.dlog.add('shot', 'named "' + m.name + '"');
    shotRedraw(ctl);
    return;
  }
  toast(ctl, 'Voice is off: the name stays "' + m.name + '"');
}

export function shotNamed(ctl, text) {
  const id = ctl.shotNameId;
  ctl.shotNameId = null;
  const t = xrshot.cleanName(text);
  if (id && t && xrshot.rename(ctl.shotStore, id, t)) {
    const m = ctl.shotStore.sets.find((x) => x.id === id);
    ctl.shotNote = 'Named "' + (m && m.name) + '"';
    ctl.dlog.add('shot', ctl.shotNote.toLowerCase());
  } else toast(ctl, 'Nothing heard: the name stays');
  shotRedraw(ctl);
}

function openShots(ctl) {
  showDebugTab(ctl, 'shots');
}

export function shotsView(ctl, host) {
  return createMovesets(
    ctl.ctx,
    {
      sets: () => ctl.shotStore.sets,
      naming: () => (ctl.ptt.held && ctl.pttHeldRef === ctl.SHOT_NAME_REF ? ctl.shotNameId : null),
      note: () => ctl.shotNote,
      name: (id) => shotName(ctl, id),
      attach: (id) => {
        const m = ctl.shotStore.sets.find((x) => x.id === id);
        if (m) xrshot.setAttach(ctl.shotStore, id, !m.attach);
      },
      discard: (id) => {
        if (xrshot.discard(ctl.shotStore, id)) ctl.dlog.add('shot', 'discarded a screenshot');
      },
      closed: () => {
        if (ctl.shotsPanel && ctl.shotsPanel.closed) ctl.shotsPanel = null;
      },
      other: () => ({
        label: 'Movesets ' + ctl.recStore.sets.length,
        open: () => openMovesets(ctl, true),
      }),
    },
    SHOTS_CFG,
    host,
  );
}
