import { nearTick, tipTick } from './aim.js';
import { cluesTick } from './buttons.js';
import { drawToasts, micFeed, toast, updateToastPos } from './chats.js';
import { exitNow, setReduced, toggleDebug } from './debug.js';
import { isoTick, panelFacingTick, panelTweenTick, scrollGrabTick } from './facing.js';
import { alyxTick, arrowTick, fadeTick, gravTick } from './gravity.js';
import { foldTick, legacyGrab, settleTick, springTick } from './hold.js';
import { frameError, guard } from './keys.js';
import { swimTick } from './near.js';
import { pollXR } from './pad.js';
import { panelGrabTick, restoreUiPlaces } from './panelgrab.js';
import { pinchTick } from './pinch.js';
import { recTick, shotTick } from './record.js';
import { roomPromptTick } from './roomwire.js';
import {
  agentsHere,
  flushSave,
  redrawNow,
  resyncLayout,
  setAim,
  setGlass,
  setSide,
} from './save.js';
import { panelResizeTick } from './size.js';
import { isLive, refreshSources, sessionSources, wristTick } from './sources.js';
import {
  applyView,
  crowdTick,
  headState,
  recenterNow,
  setWristHand,
  syncChatCards,
} from './view.js';
import * as xrspace from '../fleet/space.js';
import * as xrstore from '../fleet/store.js';
import * as xrready from '../grab/ready.js';
import { bound } from '../kernel/bound.js';
import { describeAll, noInputNotice } from '../kernel/diag.js';
import { RASTER_LITE } from '../kernel/dims.js';
import { recenterHome } from '../math/geom.js';
import { exitSpec } from '../menu/fit.js';
import { createMenu } from '../menu/menu.js';
import { createPanel } from '../ui/panel.js';

export function startMenu(ctl) {
  ctl.menu = createMenu(ctl.ctx, {
    mode: ctl.mode,
    build: ctl.build,
    width: Number(ctl.pref0.menuW) || null,
    actions: {
      recenter: () => recenterNow(ctl, false),
      bring: () => recenterNow(ctl, true),
      debug: () => toggleDebug(ctl),
      motion: () => setReduced(ctl, !ctl.reduced),
      side: (key) =>
        key === 'here'
          ? agentsHere(ctl)
          : xrspace.SIDE_PRESETS[key]
            ? setSide(ctl, xrspace.SIDE_PRESETS[key], key)
            : null,
      glass: () => setGlass(ctl, ctl.glass >= 0.95 ? 0 : ctl.glass + 0.1),
      aim: () => setAim(ctl, ctl.AIMS[(ctl.AIMS.indexOf(ctl.aim) + 1) % ctl.AIMS.length]),
      wrist: () => setWristHand(ctl, ctl.wristHand === 'left' ? 'right' : 'left'),
      // the direct setters of the segmented Aim / Exit-wrist rows and the Glass bar (the cycling ids above stay)
      glassSet: (pct) => setGlass(ctl, Number(pct) / 100),
      aimSet: (v) => setAim(ctl, v),
      wristSet: (v) => setWristHand(ctl, v),
      exit: () => exitNow(ctl, 'menu'),
    },
  });
}

export function startWrist(ctl) {
  if (ctl.wristPill || typeof ctl.scene.setWrist !== 'function') return;
  const panel = createPanel({
    id: 'xr-exit',
    w: 0.14,
    h: 0.05,
    kind: 'exit',
    THREE: ctl.scene.THREE,
  });
  ctl.wristPill = {
    id: 'xr-exit',
    panel,
    kind: 'exit',
    closed: false,
    draw() {
      panel.draw(exitSpec());
    },
    press(button) {
      if (button === 'exit') exitNow(ctl, 'wrist');
    },
    close() {
      if (this.closed) return;
      this.closed = true;
      ctl.extraPanels.delete('xr-exit');
      try {
        ctl.scene.setWrist(null);
      } catch {
        /* gone */
      }
      try {
        panel.dispose();
      } catch {
        /* gone */
      }
    },
  };
  ctl.wristPill.draw();
  ctl.scene.setWrist(panel);
  try {
    if (typeof ctl.scene.setWristHand === 'function') ctl.scene.setWristHand(ctl.wristHand);
  } catch {
    /* ignore */
  }
  ctl.extraPanels.set('xr-exit', { kind: 'exit', obj: ctl.wristPill });
}

function checkNotice(ctl, now) {
  if (ctl.mode === 'preview') return;
  const live = ctl.xrControllers.filter((c) => isLive(ctl, c.obj)).length;
  const n = noInputNotice({
    ms: now - ctl.startedAt,
    sources: describeAll(sessionSources(ctl)),
    live,
  });
  if (n !== ctl.inputNotice) {
    ctl.inputNotice = n;
    ctl.dlog.add('notice', n || 'inputs present');
    if (ctl.menu) ctl.menu.draw();
    if (n) toast(ctl, 'No controllers or hands detected');
  }
}

function readyTick(ctl, now) {
  if (ctl.aim !== 'alyx') {
    if (ctl.readyTr.start != null || ctl.readyTr.ready) ctl.readyTr = xrready.createTracker();
    ctl.readyLast = null;
    return;
  }
  const sorted = ctl.frameDts.slice().sort((a, b) => a - b);
  const hands = ctl.xrControllers.map((c) => {
    const sm = ctl.samples[c.hand] || [];
    return {
      hand: c.hand,
      live: isLive(ctl, c.obj),
      bound: !!c.inputSource && (c.hand === 'left' || c.hand === 'right'),
      n: sm.length,
      spanMs: sm.length > 1 ? sm[sm.length - 1].t - sm[0].t : 0,
    };
  });
  const res = xrready.readiness({
    aim: ctl.aim,
    modelGroups: ctl.model ? ctl.model.groups.length : 0,
    hands,
    frameMsMedian: sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0,
  });
  const r = xrready.track(ctl.readyTr, res, now);
  ctl.readyTr = r.st;
  ctl.readyLast = { res, tracker: ctl.readyTr };
  if (r.line) ctl.dlog.add('flick', r.line);
}

function grabPathTick(ctl, now) {
  if (ctl.lastGrabPath !== null && now - ctl.lastPathAt < 1000) return;
  ctl.lastPathAt = now;
  const path = legacyGrab(ctl) ? 'older-grab' : 'rigid';
  if (path === ctl.lastGrabPath) return;
  ctl.lastGrabPath = path;
  ctl.dlog.add(
    'near',
    path === 'rigid' ? 'grab path rigid' : 'grab path older-grab (grab.legacy 1)',
  );
}

export function frameLoop(ctl) {
  let lastT = 0;
  const cb = (t, xrFrame) => {
    const now = Date.now();
    const raw = lastT ? (now - lastT) / 1000 : 0.016;
    const dt = lastT ? Math.min(0.1, Math.max(0, raw)) : 0.016;
    lastT = now;
    ctl.frames++;
    if (ctl.zoomWins.length)
      guard(ctl, 'zoom perf', () => {
        let ft = null;
        try {
          ft = typeof ctl.scene.frameTimes === 'function' ? ctl.scene.frameTimes() : null;
        } catch {
          ft = null;
        }
        const last = ft && ft.length ? Number(ft[ft.length - 1]) || 0 : 0;
        const tnow = Date.now();
        for (const g of ctl.zoomWins) {
          if (g.done && tnow > g.until + 1) continue;
          if (last > g.worst) g.worst = last;
        }
      });
    if (raw < 1) {
      ctl.frameDts.push(raw * 1000);
      if (ctl.frameDts.length > 30) ctl.frameDts.shift();
    }
    if (raw > 0.05 && now - ctl.lastSlow > 2000) {
      ctl.lastSlow = now;
      ctl.dlog.add('frame', 'slow frame ' + Math.round(raw * 1000) + ' ms');
    }
    if (!ctl.viewSet && ctl.frames >= 8)
      guard(ctl, 'initial view', () => {
        // the first poses of a session can be placeholders: settle, then put the whole space where the user stands and looks
        ctl.view = recenterHome(headState(ctl).pos, headState(ctl).yaw);
        ctl.viewSet = true;
        applyView(ctl);
        if (ctl.menu) ctl.menu.reset();
        restoreUiPlaces(ctl); // an aligned room puts the menu back where it was left
        ctl.dlog.add(
          'view',
          'initial yaw ' +
            ctl.view.yaw.toFixed(2) +
            ' at ' +
            ctl.view.pos[0].toFixed(2) +
            ',' +
            ctl.view.pos[2].toFixed(2),
        );
        redrawNow(ctl);
      });
    if (xrFrame && ctl.xrSession && (ctl.frames <= 300 || ctl.frames % 30 === 0)) {
      // why a tip may be missing: sources seen per frame, profiles, whether grip/ray spaces answered with a pose
      try {
        ctl.srcStats.sample(
          ctl.xrSession,
          xrFrame,
          ctl.scene.renderer && ctl.scene.renderer.xr && ctl.scene.renderer.xr.getReferenceSpace
            ? ctl.scene.renderer.xr.getReferenceSpace()
            : null,
        );
        if (ctl.frames === 2 || ctl.frames === 60 || ctl.frames === 300)
          ctl.dlog.add('inputs', 'frame ' + ctl.frames + ' ' + ctl.srcStats.line());
      } catch {
        /* diagnostics only */
      }
    }
    if (ctl.rooms)
      guard(ctl, 'room frame', () =>
        ctl.rooms.frame(typeof t === 'number' && Number.isFinite(t) ? t : now, xrFrame || null),
      );
    try {
      isoTick(ctl);
    } catch (err) {
      frameError(ctl, 'iso', err);
    }
    guard(ctl, 'clues', bound(ctl, cluesTick));
    guard(ctl, 'watchdog', () =>
      ctl.watchdog.frame(globalThis.performance ? performance.now() : now),
    );
    // a missing or emulated viewer pose (the walk out of the play space) is logged by the visibility watch
    if (ctl.vis && xrFrame && typeof xrFrame.getViewerPose === 'function')
      guard(ctl, 'vis', () => {
        const rs =
          ctl.scene.renderer && ctl.scene.renderer.xr && ctl.scene.renderer.xr.getReferenceSpace
            ? ctl.scene.renderer.xr.getReferenceSpace()
            : null;
        if (rs) ctl.vis.frame(xrFrame.getViewerPose(rs));
      });
    if (ctl.xrControllers.length) {
      try {
        wristTick(ctl);
      } catch (err) {
        frameError(ctl, 'wrist', err);
      }
      try {
        roomPromptTick(ctl);
      } catch (err) {
        frameError(ctl, 'room prompt', err);
      }
      try {
        grabPathTick(ctl, now);
      } catch (err) {
        frameError(ctl, 'grab path', err);
      }
      try {
        tipTick(ctl);
      } catch (err) {
        frameError(ctl, 'tip', err);
      }
      try {
        nearTick(ctl, now);
      } catch (err) {
        frameError(ctl, 'near', err);
      }
      try {
        swimTick(ctl, now, dt);
      } catch (err) {
        frameError(ctl, 'swim', err);
      } // the input pass (and the stick) runs whatever the near pass does
      // each part in its own guard (an unguarded throw here used to end the frame callback: no pinch, grip resize, gravity,
      // refreshSources('tick'), pressed-button roll or toast for the rest of that frame)
      guard(ctl, 'poll', () => pollXR(ctl, dt, now));
      guard(ctl, 'pinch', bound(ctl, pinchTick));
      guard(ctl, 'panel resize', () => panelResizeTick(ctl, now));
      guard(ctl, 'gravity', () => gravTick(ctl, dt, now));
      guard(ctl, 'alyx', bound(ctl, alyxTick));
      guard(ctl, 'arrow', bound(ctl, arrowTick));
    }
    try {
      foldTick(ctl, now);
    } catch (err) {
      frameError(ctl, 'fold', err);
    }
    try {
      springTick(ctl, now, dt);
    } catch (err) {
      frameError(ctl, 'spring', err);
    }
    guard(ctl, 'crowd', () => crowdTick(ctl, now));
    guard(ctl, 'ready', () => readyTick(ctl, now));
    guard(ctl, 'recorder', () => recTick(ctl, now));
    guard(ctl, 'shot', () => shotTick(ctl, now));
    guard(ctl, 'panel grab', bound(ctl, panelGrabTick));
    guard(ctl, 'haptics', () =>
      ctl.hx.frame(
        ctl.xrControllers,
        ['left', 'right'].filter(
          (hd) =>
            ctl.nearGrabs[hd] ||
            ctl.gravHolds[hd] ||
            ctl.alyxHolds[hd] ||
            ctl.bodyDrags[hd] ||
            (ctl.inputSt && ctl.inputSt.drag && ctl.inputSt.drag[hd]),
        ),
      ),
    );
    guard(ctl, 'settle', bound(ctl, settleTick));
    guard(ctl, 'panel tween', () => panelTweenTick(ctl, now));
    if (++ctl.fadeFrame % 5 === 0) guard(ctl, 'fade', bound(ctl, fadeTick));
    guard(ctl, 'panel facing', () => panelFacingTick(ctl, dt));
    guard(ctl, 'scroll grab', bound(ctl, scrollGrabTick));
    for (const c of ctl.openChats.values())
      if (!c.closed) guard(ctl, 'chat scroll', () => c.tickScroll(dt, now));
    if (ctl.xrControllers.length && now < ctl.bindLogUntil && now - ctl.bindLogAt >= 1000)
      guard(ctl, 'bind', () => refreshSources(ctl, 'startup'));
    if (now - ctl.lastTick >= 5000) {
      ctl.lastTick = now;
      if (ctl.xrControllers.length) guard(ctl, 'bind', () => refreshSources(ctl, 'tick'));
      let st = {};
      try {
        st = typeof ctl.scene.stats === 'function' ? ctl.scene.stats() : {};
      } catch {
        /* none */
      }
      ctl.dlog.add(
        'frame',
        'fps ' +
          (st.fpsAvg || 0) +
          ' p95 ' +
          (st.p95ms || 0) +
          ' ms, ' +
          (st.drawCalls || 0) +
          ' calls',
      );
    }
    if (ctl.xrControllers.length && ctl.frames % 30 === 0)
      guard(ctl, 'notice', () => checkNotice(ctl, now));
    if (ctl.debugPanel && !ctl.debugPanel.closed && now - ctl.lastDebug >= 1000) {
      ctl.lastDebug = now;
      guard(ctl, 'debug panel', () => ctl.debugPanel.draw());
    }
    if (now - ctl.lastPressRoll >= 1000) {
      ctl.lastPressRoll = now;
      for (const c of ctl.xrControllers) {
        c.pressedLast = [...(c.pressedNow || [])].sort((a, b) => a - b);
        c.pressedNow = new Set();
      }
    }
    if (ctl.toasts.length)
      guard(ctl, 'toasts', () => {
        while (ctl.toasts.length && ctl.toasts[0].until <= now) ctl.toasts.shift();
        if (!ctl.toasts.length) drawToasts(ctl);
        else if (ctl.toastPanel) updateToastPos(ctl, false);
      });
  };
  try {
    if (typeof ctl.scene.setErrorHook === 'function')
      ctl.scene.setErrorHook((e) => ctl.dlog.add('error', 'frame: ' + ((e && e.message) || e)));
    if (typeof ctl.scene.frame === 'function') ctl.scene.frame(cb);
    else if (ctl.hasDom) {
      const tick = () => {
        if (!ctl.disposedCtl) {
          cb();
          requestAnimationFrame(tick);
        }
      };
      requestAnimationFrame(tick);
    }
  } catch {
    /* no frame hook */
  }
}

export function onUnload(ctl) {
  if (ctl.unloaded) return;
  ctl.unloaded = true;
  if (ctl.saveTimer) {
    clearTimeout(ctl.saveTimer);
    ctl.saveTimer = null;
  }
  flushSave(ctl);
  if (ctl.streamHandle) {
    try {
      ctl.streamHandle.close();
    } catch {
      /* ignore */
    }
  }
}

// The session is over (or the page goes): stop everything this space started. Saved chats stay in the layout.
export function dispose(ctl) {
  RASTER_LITE.on = false; // auto-lite lasts one session
  if (ctl.disposedCtl) return;
  ctl.disposedCtl = true;
  onUnload(ctl);
  try {
    if (ctl.cluesLayer) ctl.cluesLayer.dispose();
  } catch {
    /* ignore */
  }
  ctl.cluesLayer = null;
  ctl.cluesList = [];
  if (ctl.rooms) {
    try {
      ctl.rooms.dispose();
    } catch {
      /* ignore */
    }
    ctl.rooms = null;
  }
  if (ctl.redrawTimer) {
    clearTimeout(ctl.redrawTimer);
    ctl.redrawTimer = null;
  }
  for (const t of ctl.relaxTimers) clearTimeout(t);
  ctl.relaxTimers.clear();
  try {
    micFeed(ctl, { t: 'end' });
  } catch {
    /* idle */
  }
  try {
    ctl.ptt.cancel();
  } catch {
    /* idle */
  }
  for (const fn of ctl.cleanups.splice(0)) {
    try {
      fn();
    } catch {
      /* already gone */
    }
  }
  for (const chat of [...ctl.openChats.values()]) {
    try {
      chat.release();
    } catch {
      /* ignore */
    }
  }
  ctl.openChats.clear();
  for (const ex of [...ctl.extraPanels.values()]) {
    try {
      if (ex.obj && typeof ex.obj.close === 'function') ex.obj.close();
    } catch {
      /* ignore */
    }
  }
  ctl.extraPanels.clear();
  if (ctl.toastPanel) {
    try {
      ctl.scene.removePanel(ctl.toastPanel.id);
    } catch {
      /* ignore */
    }
    ctl.toastPanel = null;
  }
  if (ctl.wristPill) {
    try {
      ctl.wristPill.close();
    } catch {
      /* gone */
    }
    ctl.wristPill = null;
  }
  ctl.dlog.add('ctl', 'disposed');
}

// the runtime showed the session again after a 'hidden' / 'visible-blurred' spell (Room View, the system menu): nothing
// was torn down; fetch what changed meanwhile (layout, fleet, open chats) and draw at once
export function resume(ctl, info) {
  const ms = info && Number.isFinite(info.ms) ? info.ms : 0;
  ctl.dlog.add(
    'vis',
    'resume after ' + (ms / 1000).toFixed(1) + ' s ' + ((info && info.from) || '?') + ': re-sync',
  );
  resyncLayout(ctl);
  try {
    ctl.api
      .fleet()
      .then((f) => {
        xrstore.loadFleet(ctl.store, f);
        syncChatCards(ctl);
        redrawNow(ctl);
      })
      .catch(() => {});
  } catch {
    /* ignore */
  }
  for (const c of ctl.openChats.values()) {
    if (!c.closed) {
      try {
        c.refresh();
      } catch {
        /* ignore */
      }
    }
  }
  redrawNow(ctl);
}
