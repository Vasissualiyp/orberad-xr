import { SIDE_PRESETS } from '../fleet/space.js';
import { rasterPx } from '../kernel/dims.js';
import { actionContext, actionsAt, menuPages, openMenuPage, runAction } from '../kinds/actions.js';
import { facing, place as logicPlace } from '../math/geom.js';
import { fit } from '../ui/audit.js';
import { createPanel } from '../ui/panel.js';
import * as T from '../ui/theme.js';
import { page as UIPage } from '../ui/ui.js';
import {
  helpRows,
  iconBtn,
  navRow,
  segmented,
  sliderBtn,
  sliderValue,
  tile,
} from '../ui/widgets.js';
import { zW } from '../ui/zoom.js';

export function atHead(head, yawDeg, dist, dy) {
  const yaw = (Number(head.yaw) || 0) + (yawDeg * Math.PI) / 180;
  const p = [
    head.pos[0] - Math.sin(yaw) * dist,
    head.pos[1] + dy,
    head.pos[2] - Math.cos(yaw) * dist,
  ];
  return logicPlace(p, facing(p, head.pos));
}

// Where the menu opens: in a headset straight ahead and a little low and left (it is the first thing a session shows, so Exit is never
// hidden behind the user); in the desktop preview off to the side, out of the fleet's way.
const menuSpot = (mode) =>
  mode === 'preview' ? { yaw: 88, dist: 1.0, dy: -0.3 } : { yaw: 14, dist: 0.95, dy: -0.22 };

// The menu is resized with both grips like a chat: 0.3-1.6 m wide, aspect kept, the width saved per device.
export const MENU_W = { base: 0.8, min: 0.3, max: 1.6 };

export const MENU_H = 0.78;

// ---- shared layout helpers ---------------------------------------------------------------------------
export const hUnits = (w, h) => Math.round((T.LW * h) / w);

// the largest n in [min, cap] for which make(n) (a ui page result) does not overflow
export function fitCount(cap, make, min = 1) {
  let n = cap;
  while (n > min && make(n).overflow) n--;
  return n;
}

// a spec case of FIT_CASES: `build(measure)` makes the spec with the real glyph measure; layout + audit report the problems
export function fitCase(id, kind, w, h, build) {
  return {
    id,
    kind,
    w,
    h,
    check: (measure) => {
      const H = hUnits(w, h),
        spec = build(measure);
      return fit(spec, { H, kind, measure, ux: true });
    },
  };
}

// ---- the menu page -------------------------------------------------------------------------------------------------------------
// the help lines follow the targeting mode
export function menuHelp(aim, wh = 'left') {
  return [
    aim !== 'ray'
      ? 'Point: a sphere or agent glows · Trigger: open / turn a sphere'
      : 'Trigger: open / press · hold: grab · on a sphere: turn it',
    aim === 'alyx'
      ? 'Grip: lock (it stays) · let go: move = push · flick up = it flies to your hand'
      : aim === 'gravity'
        ? 'Grip: lock and carry it · flick to you: pull · let go moving: it flies on and stays'
        : 'Grip: grab at any distance · stick: push / pull',
    'Click a stick: this menu · hold both 1.2 s: menu + Exit back · hold one: recenter',
    'Both grips on any panel: resize it',
    aim !== 'ray'
      ? 'A / X hold: talk · Exit on your ' + wh + ' wrist'
      : 'Grip + flick to you: pull into reach · flick away: home · Exit on your ' + wh + ' wrist',
  ];
}

// the same five lines as the rows of the `?` help card: [controller glyph] action (ui widgets helpRows)
export function menuHelpRows(aim, wh = 'left') {
  const l = menuHelp(aim, wh);
  return helpRows([
    { glyph: 'btn-trigger', text: l[0] },
    { glyph: 'btn-grip', text: l[1] },
    { glyph: 'btn-stickclick', text: l[2] },
    { glyph: 'btn-grip', text: l[3] },
    { glyph: 'btn-ax', text: l[4] },
  ]);
}

export const MENU_AIMS = ['ray', 'gravity', 'alyx'];

export const GLASS_STEPS = 10;

// "Room  ·  Sample · aligned  ›" (rooms/prompt.js roomState's label) -> the nav row's title / sub / pill
export function roomRow(room) {
  const label = String((room && room.label) || '');
  const rest = label.replace(/^Room\s*·\s*/, '').replace(/\s*›\s*$/, '');
  const m = /^(.*?)(?:\s*·\s*)?(not calibrated|not aligned|aligned)$/.exec(rest);
  const state = m ? m[2] : /no room/.test(rest) ? 'no room' : '';
  const name = m ? m[1] : state === 'no room' ? '' : rest;
  const tone = state === 'aligned' ? 'ok' : state ? 'warn' : 'idle';
  return {
    title: 'Room',
    sub: name || (state === 'no room' ? 'tap to set one up' : ''),
    pill: state ? { text: state, tone } : null,
    name,
  };
}

// a label at the left of a segmented track (one row, the track continuous): `cells` of one `cells` section
const rowLabel = (id, text) => ({
  id,
  label: text,
  widget: 'value',
  style: 'plain',
  static: true,
  disabled: true,
  w: 140,
});

const SIDES = [
  ['here', 'Here'],
  ['front', 'Front'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['behind', 'Behind'],
  ['up', 'Up'],
];

// s: { mode, aim, wrist, motion (reduced), side (preset key | null), glass (percent), debugOn, room {label, accent} | null, notice, lite, ro, help,
//      pages [{id, label, sym?}] (xr.menu_pages), actions [{id, label, sym?}] (xr.actions where 'menu') }
export function menuPage(s = {}, measure) {
  const aim = MENU_AIMS.includes(s.aim) ? s.aim : 'ray',
    wh = s.wrist === 'right' ? 'right' : 'left';
  const sub =
    (s.mode === 'ar' ? 'AR · passthrough' : s.mode === 'vr' ? 'VR' : 'preview') +
    (s.ro ? ' · read-only' : '') +
    (s.lite ? ' · lite' : '');
  const glass = Number.isFinite(Number(s.glass))
    ? Math.max(0, Math.min(100, Math.round(Number(s.glass))))
    : 70;
  const kind = 'menu';
  if (s.help) {
    return UIPage({
      kind,
      H: hUnits(MENU_W.base, MENU_H),
      title: 'Controls',
      sub: { ray: 'Ray aim', gravity: 'Gravity aim', alyx: 'Alyx aim' }[aim],
      sym: 'help',
      frame: 'plain',
      headerButtons: [
        iconBtn('help-back', 'back', { tip: 'Back' }),
        iconBtn('hide', 'close', { tip: 'Hide menu' }),
      ],
      sections: [{ help: menuHelpRows(aim, wh) }],
      footer: {
        buttons: [{ id: 'help-done', label: 'Back', sym: 'back', style: 'plain' }],
        h: 'std',
      },
      measure,
    });
  }
  const cols = Math.max(1, Math.min(4, Math.floor((zW() - 2 * T.PAD + T.GAP) / 200)));
  const sections = [];
  if (s.notice)
    sections.push({
      card: {
        sections: [
          {
            text: String(s.notice),
            role: 'meta',
            maxLines: 2,
            colour: T.TONE.warn.fg,
            weight: 650,
            data: true,
          },
        ],
      },
    });
  sections.push({
    cells: [
      tile('recenter', 'recenter', 'Recenter'),
      tile('bring', 'bring', 'Bring to me'),
      // `motion` toggles the reduced-motion preference: the tile is "on" while motion plays
      tile('motion', 'motion', 'Motion', { on: !s.motion }),
      tile('debug', 'debug', 'Debug', { on: !!s.debugOn }),
    ],
    cols,
  });
  // the agent side: where the hemisphere of agents is ("Here" is an action: it never shows as selected)
  sections.push({
    cells: [
      rowLabel('lab-side', 'Agents'),
      ...segmented(
        'side',
        SIDES.map(([key, label]) => ({ key, label })),
        s.side,
        { ids: { here: 'side-here' } },
      ),
    ],
    cellGap: 0,
    h: 'std',
  });
  // targeting, per device
  sections.push({
    cells: [
      rowLabel('lab-aim', 'Aim'),
      ...segmented(
        'aim',
        [
          { key: 'ray', label: 'Ray', sym: 'ray' },
          { key: 'gravity', label: 'Gravity', sym: 'gravity' },
          { key: 'alyx', label: 'Alyx', sym: 'alyx' },
        ],
        aim,
      ),
    ],
    cellGap: 0,
    h: 'std',
  });
  sections.push({
    cells: [
      sliderBtn('glass-bar', 'Glass', glass / 100, {
        steps: GLASS_STEPS,
        def: 0.7,
        valueText: glass + ' %',
        ux: true,
        tip: 'Camera dimming',
      }),
    ],
    h: 'std',
  });
  // the wrist that carries the Exit pill, per device; it never moves to the other hand by itself
  sections.push({
    cells: [
      rowLabel('lab-wrist', 'Exit on'),
      ...segmented(
        'wrist',
        [
          { key: 'left', label: 'Left', sym: 'wrist' },
          { key: 'right', label: 'Right', sym: 'wrist' },
        ],
        wh,
      ),
    ],
    cellGap: 0,
    h: 'std',
  });
  // the room's state, amber while there is no room or it is not aligned
  if (s.room) {
    const r = roomRow(s.room);
    sections.push({
      cells: [
        navRow('page-room', { sym: 'room', title: r.title, sub: r.sub, pill: r.pill, data: true }),
      ],
      h: 'big',
    });
  }
  // what other plugins add: a row per menu page, and their buttons as the last row
  for (const p of s.pages || [])
    sections.push({
      cells: [navRow('mpage-' + p.id, { sym: p.sym || 'grid', title: p.label, data: true })],
      h: 'big',
    });
  if (s.actions && s.actions.length)
    sections.push({
      cells: s.actions.map((a) => tile('act-' + a.id, a.sym || 'tune', a.label)),
      cols,
    });
  return UIPage({
    kind,
    H: hUnits(MENU_W.base, MENU_H),
    title: 'orberad headset',
    sub,
    sym: 'tune',
    frame: 'plain',
    chip: s.lite ? { text: 'lite', colour: T.TONE.warn.fg } : null,
    headerButtons: [
      iconBtn('help', 'help', { tip: 'Controls' }),
      iconBtn('hide', 'close', { tip: 'Hide menu' }),
    ],
    sections,
    footer: {
      buttons: [
        { id: 'exit', label: 'Exit headset mode', sym: 'exit', style: 'danger', full: true },
      ],
      h: 'big',
    },
    measure,
  });
}

export const menuSpec = (s, measure) => menuPage(s, measure).spec;

export function createMenu(ctx, { mode = 'preview', actions = {}, build = '', width = null } = {}) {
  const THREE = ctx.scene && ctx.scene.THREE;
  const id = 'xr-menu';
  // 0.78 m high at the base width (was 0.7): the Room row sits between the Aim row and Exit, which stays last
  const panel = createPanel({ id, w: MENU_W.base, h: MENU_H, kind: 'menu', THREE });
  const head = ctx.head();
  const spot = menuSpot(mode);
  const menu = {
    id,
    panel,
    place: atHead(head, spot.yaw, spot.dist, spot.dy),
    closed: false,
    hidden: false,
    kind: 'menu',
  };
  panel.setPlace(menu.place);
  if (typeof ctx.scene.addPanel === 'function') ctx.scene.addPanel(panel);

  let lastSpec = null,
    preview = null,
    drawAt = 0,
    helpOpen = false,
    hosted = null; // {id, spec(measure), press(b), hide()}: a plugin's page drawn in this panel
  const actx = () => actionContext(ctx, mode);
  const leaveHosted = () => {
    const h = hosted;
    hosted = null;
    try {
      if (h && typeof h.hide === 'function') h.hide();
    } catch {
      /* no answer */
    }
  };
  menu.draw = () => {
    if (menu.closed) return;
    const aim = typeof ctx.aim === 'function' ? ctx.aim() : 'ray';
    const wh = typeof ctx.wristHand === 'function' ? ctx.wristHand() : 'left';
    const side = typeof ctx.side === 'function' ? ctx.side() : null;
    const preset = side
      ? Object.keys(SIDE_PRESETS).find(
          (k) =>
            Math.abs(SIDE_PRESETS[k].yaw - side.yaw) < 0.02 &&
            Math.abs(SIDE_PRESETS[k].pitch - side.pitch) < 0.02,
        )
      : 'front';
    // the menu's raster width is a Tuning slider; never re-rasterised while two hands resize it
    if (typeof panel.setPx === 'function' && !menu.rasterHold) panel.setPx(rasterPx('menu'), false);
    if (hosted) {
      try {
        lastSpec = hosted.spec(panel.measureFn);
        panel.draw(lastSpec);
        return;
      } catch {
        leaveHosted(); // a page that cannot be drawn: back to the menu, its buttons work again
      }
    }
    // a Glass bar being dragged shows its preview (nothing is set until the release)
    const glass =
      preview != null ? preview : typeof ctx.glass === 'function' ? ctx.glass() * 100 : 70;
    lastSpec = menuSpec(
      {
        mode,
        aim,
        wrist: wh,
        motion: !!(ctx.reducedMotion && ctx.reducedMotion()),
        side: preset,
        glass,
        debugOn: !!(ctx.debugOn && ctx.debugOn()),
        room: typeof ctx.menuRoom === 'function' ? ctx.menuRoom() : null,
        notice: ctx.notice ? ctx.notice() : null,
        lite: !!(ctx.lite && ctx.lite()),
        ro: !!ctx.ro,
        help: helpOpen,
        pages: menuPages(),
        actions: actionsAt('menu', actx()),
      },
      panel.measureFn,
    );
    panel.draw(lastSpec);
  };
  menu.spec = () => lastSpec;
  // an exclusive choice that the host only cycles (Aim, Exit wrist): press the cycle until it shows `want` (at most n - 1 presses), unless the
  // host has a direct setter (`aimSet` / `wristSet`)
  const choose = (direct, cycle, now, want, n) => {
    if (typeof actions[direct] === 'function') return actions[direct](want);
    if (typeof actions[cycle] !== 'function') return undefined;
    for (let i = 0; i < n - 1 && now() !== want; i++) actions[cycle]();
    return undefined;
  };
  menu.press = (button) => {
    if (menu.closed) return;
    if (button === 'hide') {
      menu.hide();
      return;
    }
    if (hosted) {
      if (button === 'close') leaveHosted();
      else
        try {
          hosted.press(button);
        } catch {
          /* no answer */
        }
      menu.draw();
      return;
    }
    if (button.startsWith('mpage-')) {
      hosted = openMenuPage(button.slice(6));
      menu.draw();
      return;
    }
    if (button.startsWith('act-')) {
      runAction('menu', button.slice(4), actx());
      return;
    }
    if (button === 'help' || button === 'help-back' || button === 'help-done') {
      helpOpen = button === 'help' ? !helpOpen : false;
      menu.draw();
      return;
    }
    if (button.startsWith('side-')) {
      const fn = actions.side;
      if (typeof fn === 'function') return fn(button.slice(5));
      return;
    }
    let m;
    if ((m = /^aim-(ray|gravity|alyx)$/.exec(button)))
      return choose(
        'aimSet',
        'aim',
        () => (typeof ctx.aim === 'function' ? ctx.aim() : 'ray'),
        m[1],
        MENU_AIMS.length,
      );
    if ((m = /^wrist-(left|right)$/.exec(button)))
      return choose(
        'wristSet',
        'wrist',
        () => (typeof ctx.wristHand === 'function' ? ctx.wristHand() : 'left'),
        m[1],
        2,
      );
    if (button === 'glass-bar') return undefined; // a bar is dragged (slide); a bare press has no position
    const fn = actions[button];
    if (typeof fn === 'function') return fn();
  };
  // the Glass bar takes the trigger as a drag (the slider drag): the preview follows the ray, the release is ONE setter call
  const barDef = () =>
    lastSpec && lastSpec.buttons
      ? lastSpec.buttons.find((b) => b.id === 'glass-bar' && !b.disabled)
      : null;
  menu.sliderAt = (button) => {
    const d = button === 'glass-bar' ? barDef() : null;
    return d ? { steps: GLASS_STEPS, valueAt: (x) => sliderValue(d, true, x) } : null;
  };
  menu.slide = (button, x, phase) => {
    const d = button === 'glass-bar' ? barDef() : null;
    if (!d) return false;
    if (phase === 'abort') {
      preview = null;
      menu.draw();
      return true;
    }
    const f = sliderValue(d, true, x, GLASS_STEPS),
      pct = Math.round(f * 100);
    if (phase === 'end') {
      preview = null;
      if (typeof actions.glassSet === 'function') actions.glassSet(pct);
      else if (typeof actions.glass === 'function') {
        // no direct setter: cycle the preset (+10 %, wrapping) until it matches
        for (
          let i = 0;
          i < GLASS_STEPS + 1 && Math.round((ctx.glass ? ctx.glass() : 0) * 100) !== pct;
          i++
        )
          actions.glass();
      }
      menu.draw();
      return true;
    }
    preview = pct;
    const now = Date.now();
    if (phase === 'start' || now - drawAt >= 60) {
      drawAt = now;
      menu.draw();
    }
    return true;
  };
  // Hidden = out of the scene (not pickable); `show` brings it back in front of the head (both stick clicks, the wrist pill's menu).
  menu.hide = () => {
    if (menu.closed || menu.hidden) return;
    menu.hidden = true;
    leaveHosted();
    if (typeof ctx.scene.removePanel === 'function') ctx.scene.removePanel(id);
  };
  menu.show = () => {
    if (menu.closed) return;
    const h = ctx.head();
    menu.setPlace(atHead(h, mode === 'preview' ? spot.yaw : 0, spot.dist, spot.dy));
    if (menu.hidden) {
      menu.hidden = false;
      if (typeof ctx.scene.addPanel === 'function') ctx.scene.addPanel(panel);
    }
    menu.draw();
  };
  menu.toggle = () => {
    if (menu.hidden) menu.show();
    else menu.hide();
  };
  menu.setPlace = (pl) => {
    menu.place = pl;
    panel.setPlace(pl);
  };
  menu.aspect = MENU_H / MENU_W.base;
  menu.width = () => MENU_W.base * (panel.scale || 1);
  menu.setWidth = (w) => {
    const v = Math.max(MENU_W.min, Math.min(MENU_W.max, Number(w) || MENU_W.base));
    if (typeof panel.setSize === 'function') panel.setSize(v);
    return v;
  };
  if (Number.isFinite(Number(width)) && Number(width) > 0) menu.setWidth(Number(width));
  menu.close = () => {
    if (menu.closed) return;
    menu.closed = true;
    leaveHosted();
    if (typeof ctx.unregisterPanel === 'function') ctx.unregisterPanel(id);
    if (typeof ctx.scene.removePanel === 'function') ctx.scene.removePanel(id);
    try {
      panel.dispose();
    } catch {
      /* gone */
    }
  };
  menu.reset = () => {
    const h = ctx.head();
    menu.setPlace(atHead(h, spot.yaw, spot.dist, spot.dy));
  };
  if (typeof ctx.registerPanel === 'function') ctx.registerPanel(menu, 'menu');
  menu.draw();
  return menu;
}
