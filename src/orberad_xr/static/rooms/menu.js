import { kindEntries } from '../kinds/kinds.js';
import { isBandAction, modeLocks, runBandAction } from '../kinds/modes.js';
import { noRoomSpec, objectsPageSpec, testPageSpec } from './menuobjects.js';
import { handPageSpec, presetsPageSpec } from './menupoints.js';
import { DEFAULT_ID, LABELS, PAGES, atHead, roomHelpSpec, roomPageSpec } from './menuroom.js';
import { pointsPageSpec } from './menuwiz.js';
import { createPageStack } from '../ui/pagestack.js';
import { createPanel } from '../ui/panel.js';
import * as T from '../ui/theme.js';

export function createRoomMenu(ctx, roomCtl) {
  const scene = ctx && ctx.scene;
  const THREE = scene && scene.THREE;
  const id = 'xr-room';
  const panel = createPanel({ id, w: 0.8, h: 0.82, THREE, kind: 'room' });
  let page = 'room';
  const stack = createPageStack('room'); // one panel per menu entry, sub pages (and a kind's hosted page) are pages of it
  let hosted = null; // {id, spec(), press(b), hide()}: a kind's page drawn in this panel
  let visible = false;
  let added = false;
  let place = null;
  // the list pages: a list that holds more than fits is paged with the pager's own prev / next buttons
  const pg = { objects: 0, test: 0, points: null, presets: 0 };
  let lastSel = null;

  const ro = () =>
    !!(
      (ctx && ctx.ro) ||
      (roomCtl && typeof roomCtl.isReadOnly === 'function' && roomCtl.isReadOnly())
    );
  const roomOf = () => (roomCtl && typeof roomCtl.room === 'function' ? roomCtl.room() : null);
  const statusOf = () =>
    roomCtl && typeof roomCtl.status === 'function'
      ? roomCtl.status()
      : { code: 'unaligned', colour: '#8b93a3', text: '○ not aligned' };
  const wizOf = () =>
    roomCtl && typeof roomCtl.wizardInfo === 'function'
      ? roomCtl.wizardInfo()
      : { active: false, mode: null, labels: LABELS, label: 0 };
  const measure = (t, s, wt, f) => panel.measureFn(t, s, wt, f);
  // the debug entries of the pages come and go with the Debug switch
  const offDebug = T.debugUi.subscribe(() => {
    if (visible) menu.draw();
  });

  function add() {
    if (added) return;
    added = true;
    try {
      if (scene && typeof scene.addPanel === 'function') scene.addPanel(panel);
    } catch {
      /* no scene */
    }
    try {
      if (ctx && typeof ctx.registerPanel === 'function') ctx.registerPanel(menu, 'room');
    } catch {
      /* optional */
    }
  }
  function remove() {
    if (!added) return;
    added = false;
    try {
      if (scene && typeof scene.removePanel === 'function') scene.removePanel(id);
    } catch {
      /* gone */
    }
    try {
      if (ctx && typeof ctx.unregisterPanel === 'function') ctx.unregisterPanel(id);
    } catch {
      /* optional */
    }
  }
  function placePanel() {
    const head = ctx && typeof ctx.head === 'function' ? ctx.head() : { pos: [0, 1.6, 0], yaw: 0 };
    const spot =
      ctx && ctx.mode === 'preview'
        ? { yaw: 24, dist: 1.05, dy: -0.18 }
        : { yaw: 0, dist: 1.0, dy: -0.18 };
    place = atHead(head, spot.yaw, spot.dist, spot.dy);
    try {
      panel.setPlace(place);
    } catch {
      /* ignore */
    }
  }

  let resetConfirm = false;
  function leaveHosted() {
    const h = hosted;
    hosted = null;
    if (h && typeof h.hide === 'function') {
      try {
        h.hide();
      } catch {
        /* ignore */
      }
    }
  }
  function roomSpec() {
    const room = roomOf() || {};
    const st = statusOf() || {};
    const lock = ro();
    const w = wizOf() || {};
    const pin =
      roomCtl && typeof roomCtl.pin === 'function'
        ? roomCtl.pin()
        : {
            chats: !!(room.pin && room.pin.chats),
            groups: !!(room.pin && room.pin.groups),
            ui: false,
          };
    const hasPlaces = !!(roomCtl && typeof roomCtl.hasPlaces === 'function' && roomCtl.hasPlaces());
    const modeOn = roomCtl && typeof roomCtl.mode === 'function' ? roomCtl.mode() : null;
    const lk = modeLocks(modeOn);
    return roomPageSpec({
      room,
      st,
      w,
      pin,
      hasPlaces,
      resetConfirm,
      lock,
      measure,
      modeOn,
      modeLock: !!lk,
      modeNote: lk || '',
      kinds: kindEntries().map((e) => ({
        ...e,
        active: !!e.mode && !!modeOn && modeOn === e.mode,
      })),
    });
  }
  const pointsSpec = () => {
    const info =
      roomCtl && typeof roomCtl.pointsInfo === 'function' ? roomCtl.pointsInfo() : { points: [] };
    if (info.sel !== lastSel) {
      lastSel = info.sel;
      pg.points = null;
    } // a newly selected point brings its page
    const spec = pointsPageSpec({ info, lock: ro(), pageNo: pg.points, measure });
    pg.points = spec.pageInfo.page;
    return spec;
  };
  function presetsSpec() {
    const spec = presetsPageSpec({
      room: roomOf() || {},
      st: statusOf(),
      lock: ro(),
      measure,
      pageNo: pg.presets,
      info:
        roomCtl && typeof roomCtl.presetsInfo === 'function'
          ? roomCtl.presetsInfo()
          : { list: [], sel: DEFAULT_ID, active: DEFAULT_ID },
    });
    pg.presets = spec.pageInfo.page;
    return spec;
  }
  const handSpec = () =>
    handPageSpec({
      room: roomOf() || {},
      st: statusOf(),
      measure,
      info:
        roomCtl && typeof roomCtl.hand === 'function'
          ? roomCtl.hand()
          : { moved: 0, cm: 0, deg: 0 },
    });
  const debugShown = () =>
    !(roomCtl && typeof roomCtl.debugShown === 'function') || roomCtl.debugShown() !== false;
  function objectsSpec() {
    const spec = objectsPageSpec({
      room: roomOf() || {},
      st: statusOf(),
      lock: ro(),
      measure,
      pageNo: pg.objects,
      debugShown: debugShown(),
      placing: roomCtl && typeof roomCtl.placing === 'function' ? roomCtl.placing() : null,
      tip: roomCtl && typeof roomCtl.tipMode === 'function' ? roomCtl.tipMode() : false,
      snap: roomCtl && typeof roomCtl.snapMode === 'function' ? roomCtl.snapMode() : true,
    });
    pg.objects = spec.pageInfo.page;
    return spec;
  }
  function testSpec() {
    const spec = testPageSpec({
      room: roomOf() || {},
      lock: ro(),
      measure,
      pageNo: pg.test,
      w: wizOf() || {},
      debugShown: debugShown(),
      di:
        roomCtl && typeof roomCtl.driftInfo === 'function'
          ? roomCtl.driftInfo()
          : { rows: [], restart: null },
    });
    pg.test = spec.pageInfo.page;
    return spec;
  }
  const PAGER = {
    'obj-prev': ['objects', -1],
    'obj-next': ['objects', 1],
    'test-prev': ['test', -1],
    'test-next': ['test', 1],
    'pt-prev': ['points', -1],
    'pt-next': ['points', 1],
    'preset-pt-prev': ['presets', -1],
    'preset-pt-next': ['presets', 1],
  };

  const menu = {
    id,
    panel,
    kind: 'room',
    closed: false,
    get hidden() {
      return !visible;
    },
    get page() {
      return page;
    },
    get place() {
      return place;
    },
    // a drop and the controller's spawnClear move the stored place with the panel (near targets read it)
    setPlace(p) {
      if (!p || !Array.isArray(p.pos)) return false;
      place = p;
      try {
        panel.setPlace(p);
      } catch {
        /* ignore */
      }
      return true;
    },
    open(name) {
      leaveHosted();
      if (PAGES.includes(name)) page = name;
      stack.reset('room');
      if (page !== 'room') stack.push(page);
      visible = true;
      menu.closed = false;
      resetConfirm = false;
      pg.objects = 0;
      pg.test = 0;
      pg.points = null;
      pg.presets = 0;
      placePanel();
      add();
      menu.draw();
      return page;
    },
    // a kind's own page is a page of THIS panel: the panel opens on the Room page first when it is not open, so Back lands there
    openHosted(h) {
      if (!h || typeof h.spec !== 'function') return false;
      if (!visible) menu.open('room');
      if (hosted === h) {
        menu.draw();
        return true;
      }
      leaveHosted();
      hosted = h;
      page = 'hosted:' + String(h.id || 'page');
      stack.push(page);
      menu.draw();
      return true;
    },
    // Back = pop to the parent page of the same panel; at the root the panel closes
    back() {
      if (!visible) return false;
      const was = stack.top();
      const parent = stack.back();
      if (parent === false) {
        menu.close();
        return true;
      }
      if (was.startsWith('hosted:')) leaveHosted();
      page = parent;
      resetConfirm = false;
      menu.draw();
      return true;
    },
    stack: () => stack.list(),
    hostedId: () => (hosted ? String(hosted.id || '') : null),
    close() {
      leaveHosted();
      visible = false;
      resetConfirm = false;
      stack.reset('room');
      page = 'room';
      remove();
    },
    press(button) {
      if (!visible) return false;
      const b = String(button || '');
      const specButtons =
        panel._spec && Array.isArray(panel._spec.buttons) ? panel._spec.buttons : [];
      const def = specButtons.find((x) => x && x.id === b);
      if (def && def.disabled) return false;
      if (hosted) {
        if (b === 'close' || b === 'page-room') return menu.back();
        if (isBandAction(b)) return runBandAction(roomCtl.mode(), b);
        let ok = false;
        try {
          ok = !!hosted.press(b);
        } catch {
          ok = false;
        }
        if (hosted) menu.draw();
        return ok;
      }
      if (b === 'close') return menu.back();
      if (PAGER[b]) {
        const [k, d] = PAGER[b];
        pg[k] = Math.max(0, (pg[k] == null ? 0 : pg[k]) + d);
        menu.draw();
        return true;
      }
      if (b.startsWith('page-')) {
        const name = b.slice(5);
        if (PAGES.includes(name)) {
          page = name;
          stack.push(name);
          resetConfirm = false;
          pg.objects = 0;
          pg.test = 0;
          pg.points = null;
          pg.presets = 0;
          menu.draw();
          return true;
        }
        if (name === 'room' || name === 'objects' || name === 'test') return true;
      }
      // Reset places toggles a confirm row (state in the menu, not saved); each reset-* calls roomCtl.resetPlaces
      if (b === 'help') {
        page = 'help';
        stack.push('help');
        resetConfirm = false;
        menu.draw();
        return true;
      }
      if (b === 'room-reset') {
        resetConfirm = !resetConfirm;
        menu.draw();
        return true;
      }
      if (b.startsWith('reset-')) {
        const which =
          {
            'reset-menu': 'menu',
            'reset-chats': 'chats',
            'reset-groups': 'groups',
            'reset-all': 'all',
          }[b] || null;
        if (b === 'reset-cancel') {
          resetConfirm = false;
          menu.draw();
          return true;
        }
        if (which) {
          resetConfirm = false;
          try {
            if (roomCtl && typeof roomCtl.resetPlaces === 'function') roomCtl.resetPlaces(which);
          } catch {
            /* ignore */
          }
          menu.draw();
          return true;
        }
        return false;
      }
      let res = false;
      try {
        res = roomCtl && typeof roomCtl.pressMenu === 'function' ? roomCtl.pressMenu(b) : false;
      } catch {
        res = false;
      }
      if (res && typeof res === 'object' && PAGES.includes(res.page)) {
        page = res.page;
        stack.push(page);
      }
      menu.draw();
      return !!res;
    },
    draw() {
      if (!visible) return;
      let spec;
      if (hosted) {
        try {
          panel.draw(hosted.spec(measure));
        } catch {
          /* canvas not available */
        }
        return;
      }
      if (page === 'objects') spec = objectsSpec();
      else if (page === 'test') spec = testSpec();
      else if (page === 'hand') spec = handSpec();
      else if (page === 'points') spec = pointsSpec();
      else if (page === 'presets') spec = presetsSpec();
      else if (page === 'help')
        spec = roomHelpSpec({ room: roomOf() || {}, st: statusOf(), measure });
      else {
        if (wizOf().active) resetConfirm = false;
        spec = roomSpec();
      }
      try {
        panel.draw(spec);
      } catch {
        /* canvas not available */
      }
    },
    dispose() {
      leaveHosted();
      visible = false;
      offDebug();
      remove();
      try {
        panel.dispose();
      } catch {
        /* gone */
      }
      menu.closed = true;
    },
  };
  return menu;
}

// the Room page of a session with no room (the main menu's Room button always exists). New room starts empty and
// unaligned; Quick test room makes (or reuses) "Test room"; a debug shape makes the Test room when needed and places the shape in
// front of the user at once, so the persistence test is one tap away. Only draws and dispatches: `act(button)` does the work.
export function createNoRoomMenu(ctx, act) {
  const scene = ctx && ctx.scene;
  const THREE = scene && scene.THREE;
  const id = 'xr-noroom';
  const panel = createPanel({ id, w: 0.8, h: 0.55, THREE, kind: 'noroom' });
  let visible = false,
    busy = false,
    note = '';
  const can = () => !(ctx && ctx.ro) && !!(ctx && ctx.supported);
  const spec = () =>
    noRoomSpec({
      travel: !!(ctx && ctx.travel),
      supported: !!(ctx && ctx.supported),
      busy,
      note,
      lock: !can() || busy,
      measure: (t, s, w, f) => panel.measureFn(t, s, w, f),
    });
  const offDebug = T.debugUi.subscribe(() => {
    if (visible) nr.draw();
  });
  const nr = {
    id,
    panel,
    kind: 'room',
    closed: false,
    get hidden() {
      return !visible;
    },
    open() {
      const head =
        ctx && typeof ctx.head === 'function' ? ctx.head() : { pos: [0, 1.6, 0], yaw: 0 };
      const spot =
        ctx && ctx.mode === 'preview'
          ? { yaw: 24, dist: 1.05, dy: -0.18 }
          : { yaw: 0, dist: 1.0, dy: -0.18 };
      nr.place = atHead(head, spot.yaw, spot.dist, spot.dy);
      try {
        panel.setPlace(nr.place);
      } catch {
        /* ignore */
      }
      if (!visible) {
        visible = true;
        try {
          if (scene && typeof scene.addPanel === 'function') scene.addPanel(panel);
        } catch {
          /* no scene */
        }
        try {
          if (ctx && typeof ctx.registerPanel === 'function') ctx.registerPanel(nr, 'room');
        } catch {
          /* optional */
        }
      }
      nr.draw();
    },
    close() {
      if (!visible) return;
      visible = false;
      try {
        if (scene && typeof scene.removePanel === 'function') scene.removePanel(id);
      } catch {
        /* gone */
      }
      try {
        if (ctx && typeof ctx.unregisterPanel === 'function') ctx.unregisterPanel(id);
      } catch {
        /* optional */
      }
    },
    setBusy(v, text = '') {
      busy = !!v;
      note = text;
      nr.draw();
    },
    press(button) {
      if (!visible) return false;
      const b = String(button || '');
      if (b === 'close') {
        nr.close();
        return true;
      }
      const def = (
        panel._spec && Array.isArray(panel._spec.buttons) ? panel._spec.buttons : []
      ).find((x) => x && x.id === b);
      if (def && def.disabled) return false;
      if (typeof act === 'function') act(b);
      return true;
    },
    draw() {
      if (visible) {
        try {
          panel.draw(spec());
        } catch {
          /* canvas not available */
        }
      }
    },
    dispose() {
      offDebug();
      nr.close();
      try {
        panel.dispose();
      } catch {
        /* gone */
      }
      nr.closed = true;
    },
  };
  return nr;
}
