import { toast } from './chats.js';
import { redrawTools } from './debug.js';
import { feed } from './fx.js';
import { guard } from './keys.js';
import { localHead } from './view.js';
import { facing, place as logicPlace } from '../math/geom.js';
import * as btncap from '../ui/btncap.js';
import { createPanel } from '../ui/panel.js';

export function capLog(ctl, lines) {
  for (const l of lines || []) {
    ctl.dlog.add('buttons', l);
    ctl.btnEdges.push(l);
    if (ctl.btnEdges.length > 40) ctl.btnEdges.shift();
  }
}

function capPlace(ctl) {
  const h = localHead(ctl);
  const yaw = Number(h.yaw) || 0;
  const p = [h.pos[0] - Math.sin(yaw) * 0.7, h.pos[1] - 0.22, h.pos[2] - Math.cos(yaw) * 0.7];
  return logicPlace(p, facing(p, h.pos));
}

export function capDraw(ctl, force = false) {
  if (!ctl.capPanel || ctl.capPanel.closed) return;
  const now = Date.now();
  const sig =
    btncap.capText(ctl.capSt, now) +
    '|' +
    (ctl.capSt.lines.length ? ctl.capSt.lines[ctl.capSt.lines.length - 1] : '');
  if (!force && sig === ctl.capDrawn) return;
  ctl.capDrawn = sig;
  try {
    ctl.capPanel.panel.draw(btncap.capSpec(ctl.capSt, now, ctl.capPanel.panel.measureFn));
  } catch {
    /* canvas not available */
  }
}

function capShow(ctl) {
  if (ctl.capPanel || !ctl.scene || !ctl.scene.THREE) return;
  try {
    const panel = createPanel({
      id: btncap.CAP_PANEL.id,
      w: btncap.CAP_PANEL.w,
      h: btncap.CAP_PANEL.h,
      kind: 'room-prompt',
      THREE: ctl.scene.THREE,
    });
    const place = capPlace(ctl);
    panel.setPlace(place);
    const obj = { id: btncap.CAP_PANEL.id, panel, place, kind: 'room-prompt', closed: false };
    obj.close = () => {
      if (obj.closed) return;
      obj.closed = true;
      ctl.extraPanels.delete(obj.id);
      try {
        ctl.scene.removePanel(obj.id);
      } catch {
        /* gone */
      }
      try {
        panel.dispose();
      } catch {
        /* gone */
      }
      ctl.capPanel = null;
    };
    obj.setPlace = (pl) => {
      obj.place = pl;
      panel.setPlace(pl);
    };
    obj.press = (b) => {
      if (b === 'cap-stop') capStopNow(ctl, 'stop button');
    };
    if (typeof ctl.scene.addPanel === 'function') ctl.scene.addPanel(panel);
    ctl.ctx.registerPanel(obj, 'room-prompt');
    ctl.capPanel = obj;
    capDraw(ctl, true);
  } catch (err) {
    ctl.dlog.add('error', 'capture panel: ' + ((err && err.message) || err));
  }
}

export function capStartNow(ctl) {
  if (ctl.capSt.on) return false;
  if (ctl.teach) {
    ctl.teach = null;
    ctl.dlog.add('buttons', 'teach buttons cancelled (capture started)');
  } // Teach binds, Capture only observes: never both
  ctl.capSt = btncap.capStart(Date.now());
  capLog(ctl, ctl.capSt.lines.slice(-1));
  for (const c of ctl.xrControllers) {
    if (c.pttPressed) {
      c.pttPressed = false;
      guard(ctl, 'capture ptt', () => feed(ctl, { t: 'ptt', hand: c.hand, down: false }));
    }
    c.recenterAt = 0;
    c.stickClick = false;
    c.stickMoving = false;
  }
  capShow(ctl);
  toast(ctl, 'Capturing buttons for ' + Math.round(btncap.CAP.ms / 1000) + ' s: log only');
  redrawTools(ctl);
  return true;
}

export function capStopNow(ctl, why) {
  if (!ctl.capSt.on) return false;
  const r = btncap.capStop(ctl.capSt, why, Date.now());
  ctl.capSt = r.st;
  capLog(ctl, r.lines);
  // a button still held when the capture ends must not fire its Back / recentre on the release
  for (const c of ctl.xrControllers) {
    c.lockSwallow = true;
    c.recenterSent = true;
  }
  if (ctl.capPanel) ctl.capPanel.close();
  toast(ctl, 'Capture stopped (' + why + '): Debug > Send report includes it');
  redrawTools(ctl);
  return true;
}

export function capPad(ctl, ctrl, smp, now) {
  const r = btncap.capStep(ctl.capSt, ctrl.hand, smp.down, smp.dpad, now);
  ctl.capSt = r.st;
  capLog(ctl, r.lines);
  // nothing else sees this read: no menu gesture, no ptt, no recentre / Back, no stick
  ctrl.padDown = {
    at: ctl.pollFrame,
    a: false,
    b: false,
    trig: false,
    grip: false,
    stick: false,
    defl: 0,
  };
  ctrl.recenterAt = 0;
  ctrl.recenterSent = true;
  ctrl.stickClick = false;
  ctrl.stickMoving = false;
  ctrl.zoomClick = !!smp.down.has(3);
  if (r.lines.length) capDraw(ctl);
}

export function capTickNow(ctl) {
  if (!ctl.capSt.on) return;
  const r = btncap.capTick(ctl.capSt, Date.now());
  if (r.stopped) {
    ctl.capSt = r.st;
    capStopNowAfter(ctl, r);
    return;
  }
  capDraw(ctl);
}

function capStopNowAfter(ctl, r) {
  capLog(ctl, r.lines);
  for (const c of ctl.xrControllers) {
    c.lockSwallow = true;
    c.recenterSent = true;
  }
  if (ctl.capPanel) ctl.capPanel.close();
  toast(ctl, 'Capture stopped (timer): Debug > Send report includes it');
  redrawTools(ctl);
}
