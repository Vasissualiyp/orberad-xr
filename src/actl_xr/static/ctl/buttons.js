import { controllerRay } from './aim.js';
import { capStopNow } from './capture.js';
import { toast } from './chats.js';
import * as xrclues from './clues.js';
import { redrawTools } from './debug.js';
import { feed } from './fx.js';
import { hapSrcTick } from './hold.js';
import { backAction, frameError, guard } from './keys.js';
import { recenterNow } from './view.js';
import { BTN } from '../input/buttons.js';
import * as cluepos from '../input/cluepos.js';
import {
  LOGICAL,
  MODE_TABLES,
  aliasLines,
  assignPhys,
  parseSlot,
  physKey,
  physMap,
  resolve,
  shortLogical,
  teachPrompt,
} from '../input/logical.js';
import { modeItem } from '../kinds/modes.js';

export function savePhysMap(ctl, dropLegacy = false) {
  if (!ctl.prefs || typeof ctl.prefs.set !== 'function') return;
  try {
    ctl.prefs.set(
      dropLegacy ? { btnPhys: ctl.taught, btnMap: undefined } : { btnPhys: ctl.taught },
    );
  } catch {
    /* no storage */
  }
}

// logical teach walkthrough
export function teachState(ctl) {
  const i = ctl.teach ? ctl.teach.i : 0;
  const logical = ctl.teach ? LOGICAL[i] : null;
  // the current mode table's aliases (two logicals on one physical button; only the first is live)
  let aliases = [];
  try {
    const mi = activeModeInfo(ctl);
    if (mi && mi.mode && mi.table) aliases = aliasLines(tableResolve(ctl, mi).aliases);
  } catch {
    aliases = [];
  }
  return {
    active: !!ctl.teach,
    i,
    logical,
    total: LOGICAL.length,
    prompt: logical ? teachPrompt(logical) : '',
    note: ctl.teach ? ctl.teach.note || '' : '',
    taught: { ...ctl.taught },
    aliases,
    canBack: !!ctl.teach && ctl.teach.i > 0,
    also:
      ctl.teach && ctl.teach.last && ctl.teach.last.also.length
        ? ctl.teach.last.also.map(shortLogical)
        : [],
  };
}

export function teachStart(ctl) {
  if (ctl.capSt.on) capStopNow(ctl, 'teach'); // never capture and teach at once
  ctl.teach = { i: 0, note: '' };
  ctl.btnArmed = null;
  ctl.btns.learn(null);
  ctl.btnNote = '';
  ctl.dlog.add('buttons', 'teach buttons started');
  redrawTools(ctl);
}

export function teachCancel(ctl) {
  if (!ctl.teach) return;
  ctl.teach = null;
  ctl.dlog.add('buttons', 'teach buttons cancelled');
  redrawTools(ctl);
}

function teachDone(ctl, msg) {
  ctl.teach = null;
  ctl.btnNote = msg;
  ctl.dlog.add('buttons', msg.toLowerCase());
  cluesDirty(ctl);
  redrawTools(ctl);
}

// Skip keeps whatever this button had; "does not exist" marks it as not on this controller; Back steps to the previous button
function teachAdvance(ctl) {
  ctl.teach.note = '';
  ctl.teach.i++;
  if (ctl.teach.i >= LOGICAL.length) teachDone(ctl, 'Buttons taught');
  else redrawTools(ctl);
}

export function teachSkip(ctl) {
  if (!ctl.teach) return;
  ctl.dlog.add('buttons', 'teach skip ' + LOGICAL[ctl.teach.i]);
  ctl.teach.last = null;
  teachAdvance(ctl);
}

export function teachNone(ctl) {
  if (!ctl.teach) return;
  const logical = LOGICAL[ctl.teach.i];
  ctl.taught[logical] = null;
  ctl.phys = physMap(ctl.taught);
  savePhysMap(ctl, true);
  ctl.dlog.add('buttons', 'teach: ' + logical + ' does not exist');
  cluesDirty(ctl);
  ctl.teach.last = null;
  teachAdvance(ctl);
}

export function teachBack(ctl) {
  if (!ctl.teach || ctl.teach.i <= 0) return;
  ctl.teach.i--;
  ctl.teach.note = '';
  ctl.teach.last = null;
  ctl.dlog.add('buttons', 'teach back to ' + LOGICAL[ctl.teach.i]);
  redrawTools(ctl);
}

// take the last taught source away from the buttons it was shared with (they become "not on this controller")
export function teachReassign(ctl) {
  if (!ctl.teach || !ctl.teach.last || !ctl.teach.last.also.length) return;
  const { logical, hand, src } = ctl.teach.last;
  const r = assignPhys(ctl.taught, logical, hand, src, { reassign: true });
  if (!r.ok) return;
  ctl.taught = r.taught;
  ctl.phys = physMap(ctl.taught);
  savePhysMap(ctl, true);
  ctl.dlog.add('buttons', 'teach reassign ' + logical + ' from ' + ctl.teach.last.also.join(','));
  ctl.teach.last = null;
  ctl.teach.note = '';
  cluesDirty(ctl);
  redrawTools(ctl);
}

// a press edge while teaching: capture it for the prompted logical button
function teachEdge(ctl, hand, src) {
  if (!ctl.teach) return false;
  const logical = LOGICAL[ctl.teach.i];
  if (!logical) return false;
  if (src.b === 0 || src.b === 1) return false; // trigger and grip are pointer buttons, never taught
  const r = assignPhys(ctl.taught, logical, hand, src);
  if (!r.ok) {
    // only a malformed source (never an "already assigned")
    ctl.teach.note = r.why;
    ctl.dlog.add('buttons', 'teach: ' + r.why);
    redrawTools(ctl);
    return true;
  }
  ctl.taught = r.taught;
  ctl.phys = physMap(ctl.taught);
  savePhysMap(ctl, true);
  const sid = src.b != null ? String(src.b) : 'dpad-' + src.dpad;
  const msg = logical + ' = ' + (hand === 'right' ? 'R' : 'L') + sid;
  ctl.dlog.add('buttons', 'learned ' + msg);
  toast(
    ctl,
    'Learned: ' +
      msg +
      (r.also.length ? ' · also pressed: ' + r.also.map(shortLogical).join(', ') : ''),
  );
  if (r.also.length)
    ctl.dlog.add(
      'buttons',
      'teach alias ' + logical + ' shares ' + msg + ' with ' + r.also.join(','),
    );
  ctl.teach.last = { logical, hand, src, also: r.also };
  ctl.teach.note = r.also.length
    ? 'also pressed: ' + r.also.map(shortLogical).join(', ') + ' (kept both)'
    : '';
  ctl.teach.i++;
  cluesDirty(ctl);
  if (ctl.teach.i >= LOGICAL.length) {
    ctl.teach.last = null;
    teachDone(ctl, 'Buttons taught');
  } else redrawTools(ctl);
  return true;
}

export function activeModeInfo(ctl) {
  let iso = 'none',
    md = 'none';
  try {
    iso =
      ctl.rooms && typeof ctl.rooms.isoMode === 'function'
        ? ctl.rooms.isoMode()
        : ctl.rooms && typeof ctl.rooms.mode === 'function'
          ? ctl.rooms.mode()
          : 'none';
  } catch {
    iso = 'none';
  }
  try {
    md = ctl.rooms && typeof ctl.rooms.mode === 'function' ? ctl.rooms.mode() : 'none';
  } catch {
    md = 'none';
  }
  const it = iso !== 'none' && iso !== 'align' ? modeItem(iso) : null;
  if (it)
    return {
      name: iso,
      table: it.buttons || null,
      labels: it.labels || null,
      words: it.words || null,
      mode: true,
    };
  if (iso === 'align') return { name: 'room', table: MODE_TABLES.room, mode: true };
  const mi = md !== 'none' ? modeItem(md) : null;
  if (mi && mi.buttons)
    return {
      name: md,
      table: mi.buttons,
      labels: mi.labels || null,
      words: mi.words || null,
      mode: true,
    };
  if (ctl.rooms && ctl.rooms.menu && !ctl.rooms.menu.hidden && ctl.rooms.menu.page)
    return { name: 'room', table: MODE_TABLES.room, mode: true };
  return { name: null, table: null, mode: false };
}

export function tableHasAction(ctl, table, action) {
  if (!table || typeof table !== 'object') return false;
  return Object.keys(table).some((k) => table[k] === action);
}

export function tableMenuBound(ctl, table, hand) {
  if (!table || typeof table !== 'object') return false;
  const prefix = (hand === 'right' ? 'R' : 'L') + '.STICK:press';
  return table[prefix] === 'menu';
}

function tableResolve(ctl, modeInfo) {
  const sig =
    (modeInfo && modeInfo.name ? modeInfo.name : '') +
    '|' +
    JSON.stringify(ctl.taught) +
    '|' +
    (ctl.dpadSeen ? '1' : '0');
  if (ctl.resolveCache.sig !== sig) {
    ctl.resolveCache = {
      sig,
      res: resolve(modeInfo && modeInfo.table ? modeInfo.table : {}, ctl.phys, {
        dpadSeen: ctl.dpadSeen,
      }),
    };
    for (const line of aliasLines(ctl.resolveCache.res.aliases))
      ctl.dlog.add('buttons', 'alias (' + (modeInfo && modeInfo.name) + '): ' + line);
  }
  return ctl.resolveCache.res;
}

export function cluesDirty(ctl) {
  ctl.lastClueSig = '';
}

function clueProfile(ctl) {
  for (const c of ctl.xrControllers) {
    const src = c && c.inputSource;
    const profs = src && Array.isArray(src.profiles) ? src.profiles : [];
    if (profs.includes('oculus-touch')) return 'oculus-touch';
  }
  return 'generic';
}

function syncClues(ctl) {
  if (!ctl.scene || !ctl.scene.THREE || !(ctl.scene.scene || ctl.scene.world)) return;
  const info = activeModeInfo(ctl);
  let list = [],
    sig = 'off';
  if (
    info.mode &&
    info.name !== 'room' &&
    (info.labels || (ctl.rooms && typeof ctl.rooms.labels === 'function'))
  ) {
    let bindings = null,
      labels = null;
    try {
      if (ctl.rooms && typeof ctl.rooms.bindings === 'function') bindings = ctl.rooms.bindings();
    } catch {
      bindings = null;
    }
    try {
      if (ctl.rooms && typeof ctl.rooms.labels === 'function') labels = ctl.rooms.labels();
    } catch {
      labels = null;
    }
    if (!labels) {
      if (!bindings) {
        bindings = info.table;
        labels = info.labels;
      } // the mode item's labels (the layer gives none)
      else {
        bindings = null;
        labels = null;
      } // the layer has no labels: no clues
    }
    if (!bindings) bindings = info.table;
    if (bindings && labels) list = xrclues.cluesFor(bindings, ctl.phys, labels);
    sig = JSON.stringify(list) + '|' + JSON.stringify(ctl.phys) + '|' + info.name;
  } else if (info.mode) {
    sig = 'mode:' + info.name;
  }
  if (ctl.cpShowAll) {
    list = cluepos.allClues(list);
    sig += '|all';
  }
  if (sig === ctl.lastClueSig) return;
  ctl.lastClueSig = sig;
  if (!ctl.cluesLayer) {
    try {
      ctl.cluesLayer = xrclues.createClues({
        THREE: ctl.scene.THREE,
        parent: ctl.scene.scene,
        profile: clueProfile(ctl),
      });
    } catch {
      ctl.cluesLayer = null;
    }
  }
  if (ctl.cluesLayer) {
    try {
      if (typeof ctl.cluesLayer.setProfile === 'function')
        ctl.cluesLayer.setProfile(clueProfile(ctl));
    } catch {
      /* ignore */
    }
    try {
      if (typeof ctl.cluesLayer.setForce === 'function') ctl.cluesLayer.setForce(ctl.cpShowAll);
    } catch {
      /* ignore */
    }
    try {
      ctl.cluesLayer.set(list);
    } catch {
      /* ignore */
    }
  }
  ctl.cluesList = list;
}

export function cluesTick(ctl) {
  try {
    hapSrcTick(ctl);
  } catch {
    /* diagnostics never break a frame */
  }
  syncClues(ctl);
  if (!ctl.cluesLayer) return;
  const grips = { left: null, right: null };
  for (let i = 0; i < ctl.xrControllers.length; i++) {
    const c = ctl.xrControllers[i];
    if (!c || (c.hand !== 'left' && c.hand !== 'right')) continue;
    let gp = null;
    try {
      if (typeof ctl.scene.gripPose === 'function')
        gp = ctl.scene.gripPose(i, c.inputSource || null);
    } catch {
      gp = null;
    }
    if (!gp || !Array.isArray(gp.pos)) {
      // no grip pose this session (a pure hand, or a target-ray-only source): fall back to the controller's target-ray pose
      try {
        const r = controllerRay(ctl, c);
        if (r && Array.isArray(r.origin)) gp = { pos: r.origin, rot: r.rot || [0, 0, 0, 1] };
      } catch {
        gp = null;
      }
    }
    if (gp && Array.isArray(gp.pos))
      grips[c.hand] = {
        pos: gp.pos.slice(0, 3),
        rot: Array.isArray(gp.rot) ? gp.rot.slice(0, 4) : [0, 0, 0, 1],
      };
  }
  let head = null;
  try {
    head = ctl.scene.head ? ctl.scene.head() : null;
  } catch {
    head = null;
  }
  try {
    ctl.cluesLayer.frame({ grips, head: head || { pos: [0, 1.6, 0], yaw: 0 } });
  } catch {
    /* ignore */
  }
}

function physSources(ctl, hand, smp) {
  const out = new Map();
  if (!smp) return out;
  const dpad = smp.dpad || null;
  for (const idx of smp.down || []) {
    const i = Number(idx);
    if (!Number.isInteger(i) || i < 0 || i > 31) continue;
    if (i >= 12 && i <= 15 && dpad) continue;
    const src = { b: i };
    out.set(physKey(hand, src), { hand, src });
  }
  if (dpad) {
    const src = { dpad };
    out.set(physKey(hand, src), { hand, src });
  }
  return out;
}

function logModeEdge(ctl, hand, src, down, ms, rec, modeName) {
  const handL = hand === 'right' ? 'R' : 'L';
  const srcTxt = src.b != null ? String(src.b) : 'dpad-' + src.dpad;
  const edge = down ? 'down' : 'up ' + Math.round(ms) + ' ms';
  const hit = rec && rec.slot ? ' -> ' + rec.slot + ' ' + rec.action : ' -> unbound';
  const line = 'btn ' + handL + ' ' + srcTxt + ' ' + edge + hit + ' (' + modeName + ')';
  ctl.dlog.add('buttons', line);
  ctl.btnEdges.push(line);
  if (ctl.btnEdges.length > 40) ctl.btnEdges.shift();
}

function dispatchModeAction(ctl, action, hand, phase) {
  let took = false;
  try {
    if (ctl.rooms && typeof ctl.rooms.button === 'function')
      took = !!ctl.rooms.button(action, hand, phase);
  } catch (err) {
    frameError(ctl, 'room button', err);
  }
  if (took) return true;
  if (action === 'back') {
    if (phase === 'press') return backAction(ctl, hand);
    return false;
  }
  if (action === 'recentre') {
    if (phase === 'hold') {
      guard(ctl, 'pad recenter', () => recenterNow(ctl, false));
      return true;
    }
    return false;
  }
  if (action === 'talk') {
    if (phase === 'hold') {
      guard(ctl, 'pad talk', () => feed(ctl, { t: 'ptt', hand, down: true, held: true }));
      return true;
    } // held: BTN.longMs already waited
    if (phase === 'release') {
      guard(ctl, 'pad talk', () => feed(ctl, { t: 'ptt', hand, down: false }));
      return true;
    }
    return false;
  }
  // 'menu' is the one-stick click gesture (both stick combos stay); other layer actions are the layer's to take
  return false;
}

export function processPhysicalEdges(ctl, ctrl, smp, now, modeInfo) {
  const hand = ctrl && ctrl.hand;
  if (hand !== 'left' && hand !== 'right') return;
  if (hand === 'left' && smp && smp.dpad && !ctl.dpadSeen) ctl.dpadSeen = true;
  const cur = physSources(ctl, hand, smp);
  const st = ctl.physDown[hand];
  const modeOn = !!(modeInfo && modeInfo.mode && modeInfo.table);
  const res = modeOn ? tableResolve(ctl, modeInfo) : null;
  for (const [key, p] of cur) {
    if (st.has(key)) continue;
    const rec = {
      src: p.src,
      hand,
      at: now,
      holdFired: false,
      suppress: false,
      slot: null,
      action: null,
      gesture: null,
    };
    st.set(key, rec);
    if (ctl.teach) {
      rec.suppress = true;
      teachEdge(ctl, hand, p.src);
      continue;
    }
    if (!res) continue;
    const hit = res.byPhys.get(key);
    // one physical button may carry press, hold and grip (grip held at the press = the combo). The combo fires
    // at once; with a hold bound, the press waits for a SHORT release and the hold fires at BTN.longMs; a press alone fires at once.
    const gs = hit
      ? hit.gestures || {
          [(parseSlot(hit.slot) || { gesture: 'press' }).gesture]: {
            slot: hit.slot,
            action: hit.action,
          },
        }
      : null;
    const gripDown = !!(
      smp &&
      smp.down &&
      (smp.down.has ? smp.down.has(1) : [...smp.down].includes(1))
    );
    if (gs && gripDown && gs.grip) {
      rec.slot = gs.grip.slot;
      rec.action = gs.grip.action;
      rec.gesture = 'grip';
    } else if (gs && (gs.press || gs.hold)) {
      const first = gs.press || gs.hold;
      rec.slot = first.slot;
      rec.action = first.action;
      rec.gesture = gs.press ? 'press' : 'hold';
      rec.press = gs.press || null;
      rec.hold = gs.hold || null;
    }
    logModeEdge(ctl, hand, p.src, true, 0, rec, modeInfo.name);
    // a grip combo bound to a held action (snapOff) is held for as long as the button is down: hold now, release at the up edge
    if (rec.slot && rec.gesture === 'grip')
      dispatchModeAction(
        ctl,
        rec.action,
        hand,
        ctl.HELD_ACTIONS.has(rec.action) ? 'hold' : 'press',
      );
    else if (rec.slot && rec.press && !rec.hold)
      dispatchModeAction(ctl, rec.press.action, hand, 'press');
  }
  for (const [key, rec] of [...st]) {
    if (!cur.has(key)) {
      st.delete(key);
      if (rec.suppress || ctl.teach || !res) continue;
      if (rec.gesture === 'grip' && ctl.HELD_ACTIONS.has(rec.action))
        dispatchModeAction(ctl, rec.action, hand, 'release');
      else if (rec.hold && rec.holdFired) dispatchModeAction(ctl, rec.hold.action, hand, 'release');
      else if (rec.press && rec.hold && !rec.holdFired) {
        // a short tap of a button with a hold: the press now (logged as that slot)
        rec.slot = rec.press.slot;
        rec.action = rec.press.action;
        rec.gesture = 'press';
        dispatchModeAction(ctl, rec.press.action, hand, 'press');
      }
      logModeEdge(ctl, hand, rec.src, false, Math.max(0, now - rec.at), rec, modeInfo.name);
      continue;
    }
    if (rec.suppress || ctl.teach || !res || !rec.hold || rec.holdFired) continue;
    if (now - rec.at >= BTN.longMs) {
      rec.holdFired = true;
      rec.slot = rec.hold.slot;
      rec.action = rec.hold.action;
      rec.gesture = 'hold';
      dispatchModeAction(ctl, rec.hold.action, hand, 'hold');
    }
  }
}
