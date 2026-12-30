import { kindEntry } from '../kinds/kinds.js';
import { RESTARTS } from './ctl.js';
import { currentFingerprint } from './ctlanchors.js';
import { leaveModeNow, modeItem, setMode, toolStarts } from './ctlmodes.js';
import { sendTest, togglePin, unpinAll } from './ctlpins.js';
import { drawMenu, pressPoints, pressPresets } from './ctlpoints.js';
import { applyOp, deviceId, log, nowMs, setBase, toast } from './ctlsave.js';
import { setLayerGhost, syncMarkers, toggleDebug, updateLayer } from './ctlviews.js';
import { approxAnswer, cancelTools, startWizard, wizSend } from './ctlwiz.js';
import { effectivePin } from './layout.js';
import { ROOM } from './room.js';

export function pressMenu(rc, button) {
  const b = String(button || '');
  if (!b) return false;
  if (b === 'page-points') return { page: 'points' };
  if (b === 'wiz-approx-yes' || b === 'wiz-approx-no') {
    if (rc.ro) return false;
    approxAnswer(rc, b === 'wiz-approx-yes');
    return true;
  }
  if (b === 'wiz-approx-accept') {
    if (rc.ro || !rc.wizState.approx || rc.wizState.approx.phase !== 'on') return false;
    log(rc, 'room', 'approx accept predicted points');
    wizSend(rc, { t: 'approx-accept', now: nowMs(rc) });
    drawMenu(rc);
    return true;
  }
  if (b === 'wiz-approx-confirm') {
    if (rc.ro || !rc.wizState.approx || rc.wizState.approx.phase !== 'on') return false;
    log(
      rc,
      'room',
      'approx confirm point ' +
        ((rc.wizState.approx.cur == null ? -1 : rc.wizState.approx.cur) + 1),
    );
    wizSend(rc, { t: 'approx-confirm-cur', now: nowMs(rc) });
    drawMenu(rc);
    return true;
  }
  if (b === 'wiz-preset') return { page: 'presets' };
  if (b.startsWith('preset-')) return pressPresets(rc, b);
  if (b === 'wiz-far') {
    rc.wizState.far.on = !rc.wizState.far.on;
    drawMenu(rc);
    return true;
  }
  if (b.startsWith('pt-')) {
    if (rc.ro && !b.startsWith('pt-sel-') && b !== 'pt-back' && !b.startsWith('pt-goto'))
      return false;
    return pressPoints(rc, b);
  }
  const bb =
    b === 'undo' || b === 'done' || b === 'accept' || b === 'redo' || b === 'cancel'
      ? 'wiz-' + b
      : b;
  if (bb === 'wiz-undo') {
    if (rc.ro) return false;
    if (rc.wizMarkers.size) {
      const keys = [...rc.wizMarkers.keys()].sort((a, c) => a - c);
      const k = keys[keys.length - 1];
      rc.wizMarkers.delete(k);
      delete rc.wizState.sessPts[k];
      rc.wizState.count = rc.wizMarkers.size;
    }
    wizSend(rc, { t: 'undo', now: nowMs(rc) });
    rc.lastMarkersSig = '';
    syncMarkers(rc, true);
    drawMenu(rc);
    return true;
  }
  if (bb === 'wiz-done') {
    if (rc.ro) return false;
    wizSend(rc, { t: 'done', now: nowMs(rc) });
    drawMenu(rc);
    return true;
  }
  if (bb === 'wiz-accept') {
    if (rc.ro) return false;
    rc.wizState.acceptArmed = true;
    wizSend(rc, {
      t: 'accept',
      now: nowMs(rc),
      device: deviceId(rc),
      fingerprint: currentFingerprint(rc),
    });
    drawMenu(rc);
    return true;
  }
  if (bb === 'wiz-redo') {
    if (rc.ro) return false;
    rc.wizMarkers.clear();
    rc.wizGhosts.clear();
    rc.wizState.sessPts = [];
    rc.wizState.result = null;
    rc.wizState.checkDone = false;
    rc.wizState.acceptArmed = false;
    rc.wizState.count = 0;
    wizSend(rc, { t: 'redo', now: nowMs(rc) });
    rc.lastMarkersSig = '';
    syncMarkers(rc, true);
    drawMenu(rc);
    return true;
  }
  if (bb === 'wiz-cancel') {
    wizSend(rc, { t: 'cancel', now: nowMs(rc) });
    cancelTools(rc);
    return true;
  }
  if (b.startsWith('wiz-label-')) {
    if (rc.ro) return false;
    const i = Number(b.slice(10));
    if (Number.isInteger(i) && i >= 0 && i < rc.wizState.labels.length) {
      // a chip selects the NEXT point's type (one shot); pressing the highlighted chip again clears it
      rc.wizState.nextType = rc.wizState.nextType === i ? null : i;
      rc.wizState.labelIndex = rc.wizState.nextType == null ? 0 : rc.wizState.nextType;
      const text = rc.wizState.nextType == null ? '' : rc.wizState.labels[i];
      wizSend(rc, { t: 'label', text, now: nowMs(rc) });
      drawMenu(rc);
      return true;
    }
    return false;
  }
  // align-by-hand page, manual offset, ext kind entries.
  if (b === 'room-hand') {
    toolStarts(rc);
    if (!rc.handCtl || !rc.handCtl.start()) return false;
    if (rc.menu) rc.menu.open('hand');
    return true;
  }
  if (b === 'hand-done') {
    const ok = rc.handCtl ? rc.handCtl.done() : false;
    if (ok && rc.menu) rc.menu.open('room');
    return ok;
  }
  if (b === 'hand-cancel') {
    const ok = rc.handCtl ? rc.handCtl.cancel() : false;
    if (ok && rc.menu) rc.menu.open('room');
    return ok;
  }
  if (b === 'hand-reset') return rc.handCtl ? rc.handCtl.reset() : false;
  if (b === 'room-manual-clear') {
    if (rc.ro) return false;
    applyOp(rc, { op: 'manual', manual: null });
    if (rc.baseT) setBase(rc, rc.baseT); // a hand-aligned session without a base frame keeps its frame
    updateLayer(rc, true);
    drawMenu(rc);
    return true;
  }
  if (b === 'room-mode-leave') {
    leaveModeNow(rc, (modeItem(rc, rc.modeSt.mode) || {}).keepMenu ? 'room-toggle' : 'room-leave');
    drawMenu(rc);
    return true;
  } // a keepMenu mode keeps the Room panel open, like its own button
  if (b.startsWith('kind-')) {
    const k = b.slice(5);
    if (!kindEntry(k) || !rc.kindsHost) return false;
    // a kind with a `mode` toggles it; the menu gets out of the way
    if (kindEntry(k).mode) {
      const km = kindEntry(k).mode;
      const mi = modeItem(rc, km) || {};
      // a mode with `keepMenu` toggles with the Room panel kept open (its own page still opens by its rule)
      if (mi.keepMenu) {
        if (rc.modeSt.mode === km) leaveModeNow(rc, 'room-toggle');
        else {
          setMode(rc, km);
          if (rc.menu && !rc.menu.hidden) log(rc, 'room', 'mode ' + km + ' on (room panel kept)');
        }
        drawMenu(rc);
        return true;
      }
      // a mode with `reopenPage`, pressed while it is on and the Room panel is shown: its page comes back
      if (mi.reopenPage && rc.modeSt.mode === km && rc.menu && !rc.menu.hidden) {
        Promise.resolve(rc.kindsHost.open(k))
          .then((ok) => {
            if (!ok) log(rc, 'room', k + ' page open failed: no page');
          })
          .catch(() => {
            /* ignore */
          });
        if (rc.menu) rc.menu.close();
        return true;
      }
      // Back left the kind's hosted page but not its mode; the button opens that page again instead of toggling the mode off
      if (
        rc.modeSt.mode === km &&
        rc.menu &&
        !rc.menu.hidden &&
        !(typeof rc.menu.hostedId === 'function' && rc.menu.hostedId() === k)
      ) {
        rc.kindsHost
          .hosted(k)
          .then((hp) => {
            if (hp && rc.menu && rc.menu.openHosted(hp)) return;
            setMode(rc, km);
            if (rc.menu) rc.menu.close();
          })
          .catch(() => {
            setMode(rc, km);
            if (rc.menu) rc.menu.close();
          });
        return true;
      }
      if (rc.menu) rc.menu.close(); // before the mode: a loaded layer hosts its page synchronously on entry
      setMode(rc, km);
      return true;
    }
    // a kind page that does not open is logged and said (it used to fail silently)
    const failed = (why) => {
      log(rc, 'room', k + ' page open failed: ' + why);
      toast(rc, 'The ' + k + ' page could not open');
    };
    // a kind with a hosted page shows it INSIDE the Room panel; the Room panel stays (Back returns to its Room page)
    rc.kindsHost
      .hosted(k)
      .then((hp) => {
        if (hp && rc.menu && rc.menu.openHosted(hp)) return null;
        if (rc.menu) rc.menu.close();
        return rc.kindsHost.open(k).then((ok) => {
          if (!ok) failed('no page');
        });
      })
      .catch((err) => failed((err && err.message) || String(err)));
    return true;
  }
  if (b.startsWith('hint-')) return false;
  if (b === 'room-align') {
    if (rc.ro) return false;
    if (rc.room.calib && Array.isArray(rc.room.calib.points) && rc.room.calib.points.length >= 2)
      startWizard(rc, 'align', {});
    else startWizard(rc, 'create', {});
    return true;
  }
  if (b === 'room-check') {
    if (rc.ro) return false;
    if (!rc.room.calib || !Array.isArray(rc.room.calib.points) || !rc.room.calib.points[0]) {
      toast(rc, 'Calibrate the room first');
      return true;
    }
    if (!rc.roomT) {
      toast(rc, 'Align the room first');
      return true;
    }
    startWizard(rc, 'check', { manualCheck: true });
    return true;
  }
  if (b === 'room-recal') {
    if (rc.ro) return false;
    startWizard(rc, 'create', {});
    return true;
  }
  if (b === 'room-pin-chats') {
    togglePin(rc, { chats: !effectivePin(rc.room.pin).chats });
    return true;
  }
  if (b === 'room-pin-groups') {
    togglePin(rc, { groups: !effectivePin(rc.room.pin).groups });
    return true;
  }
  if (b === 'room-pin-ui') {
    togglePin(rc, { ui: !effectivePin(rc.room.pin).ui });
    return true;
  }
  if (b === 'room-unpin') {
    unpinAll(rc);
    return true;
  }
  if (b === 'obj-tip') {
    rc.tipMode = !rc.tipMode;
    drawMenu(rc);
    return true;
  }
  if (b === 'obj-debug') {
    toggleDebug(rc);
    return true;
  }
  if (b === 'obj-snap') {
    rc.snapMode = !rc.snapMode;
    drawMenu(rc);
    return true;
  }
  if (b === 'obj-clear') {
    if (rc.ro) return false;
    applyOp(rc, { op: 'obj-clear' });
    return true;
  }
  if (b.startsWith('obj-ref-') || b.startsWith('obj-reference-') || b.startsWith('obj-this-ref-')) {
    if (rc.ro) return false;
    const id = b.startsWith('obj-ref-')
      ? b.slice(8)
      : b.startsWith('obj-reference-')
        ? b.slice(14)
        : b.slice(13);
    const o = (rc.room.objects || []).find((x) => x.id === id);
    if (o) applyOp(rc, { op: 'obj-ref', id, ref: !o.ref });
    return true;
  }
  if (b.startsWith('obj-del-')) {
    if (rc.ro) return false;
    const id = b.slice(8);
    if (rc.placingKind) {
      rc.placingKind = null;
      rc.placingGhostPos = null;
      setLayerGhost(rc, null);
    }
    applyOp(rc, { op: 'obj-remove', id });
    return true;
  }
  if (b.startsWith('obj-')) {
    if (rc.ro) return false;
    const kind = b.slice(4);
    if (Array.isArray(ROOM.kinds) && ROOM.kinds.includes(kind)) {
      rc.placingKind = rc.placingKind === kind ? null : kind;
      rc.placingGhostPos = null;
      rc.activityAt = nowMs(rc);
      if (rc.placingKind && !rc.roomT)
        toast(rc, "Room not aligned: objects are saved in this session's frame");
      if (!rc.placingKind) setLayerGhost(rc, null);
      drawMenu(rc);
      return true;
    }
    return false;
  }
  if (b.startsWith('test-restart-')) {
    const kind = b.slice('test-restart-'.length);
    if (RESTARTS.includes(kind)) {
      rc.restartChoice = kind;
      drawMenu(rc);
      return true;
    }
    return false;
  }
  if (b.startsWith('test-remark-')) {
    if (rc.ro) return false;
    const id = b.slice('test-remark-'.length);
    const o = (rc.room.objects || []).find((x) => x.id === id);
    if (!o) return false;
    if (!o.ref) {
      toast(rc, 'Mark it as a reference first');
      return true;
    }
    // unaligned: the object was saved in the session frame, so a re-mark measures the raw drift of local-floor
    // across the restart; aligned rooms measure the drift after alignment as before
    if (!rc.roomT) toast(rc, 'Room not aligned: drift is measured in the session frame');
    startWizard(rc, 'remark', { id });
    return true;
  }
  if (b === 'test-send') {
    sendTest(rc);
    return true;
  }
  return false;
}
