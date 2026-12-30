import { buildOf, createLog, load } from '../kernel/diag.js';
import { RASTER_LITE } from '../kernel/dims.js';
import * as net from '../kernel/net.js';
import { enter, renderDiag } from './hello.js';
import { apiGet, apiPost, mkBtn, probeCaps, renderButtons, renderProbe } from './probe.js';
import { pageListeners, reportCrash } from './session.js';
import { renderRooms } from '../rooms/pick.js';
import { audit } from '../ui/audit.js';
import { setHostTrim } from '../ui/text.js';
import * as theme from '../ui/theme.js';
import { layout, page } from '../ui/ui.js';

export const xrlogicRasterLite = () => RASTER_LITE.on;

export const S = {
  session: null,
  caps: null,
  csrf: '',
  table: null,
  scene: null,
  ctl: null,
  mode: null,
  hello: false,
  xrSession: null,
  xrInfo: null,
  refreshInputs: null,
  lastExtra: { mode: null, blend: null },
  ready: false,
  helloState: null,
  cleanup: null,
  layoutData: null,
  roomSelected: false,
  log: createLog(),
  entering: false,
  startedAt: 0,
  userEnded: false,
  endedBy: null,
  endHandled: true,
  sess: null,
  tick: null,
  errors: 0,
  lastErr: '',
  hiddenTimer: null,
  listeners: [],
  probes: {},
  probeChoice: {},
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The build that runs: shown in the start page footer, the menu and the debug panel, and sent in the probe note.
export const BUILD = buildOf(import.meta.url);

const PREFS_KEY = 'xr-prefs';

// Per-device settings of the space (reduced motion), kept in this browser only.
export const prefs = {
  get() {
    try {
      const v = JSON.parse(window.localStorage.getItem(PREFS_KEY) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  },
  set(patch) {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs.get(), ...patch }));
    } catch {
      /* no storage */
    }
  },
};

export const store = () => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

// the crash mirror must outlive the tab (a crashed browser loses sessionStorage): localStorage
export const crashStore = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export function setMsg(t, cls = '') {
  const el = typeof document !== 'undefined' && document.getElementById('xr-msg');
  if (!el) return;
  el.textContent = String(t ?? '');
  el.className = cls;
}

export const CLOSED_MSG = 'Session closed';

export function clear(el) {
  while (el && el.firstChild) el.removeChild(el.firstChild);
}

export function yn(v) {
  return v ? 'yes' : 'no';
}

function renderRoomsBlock(data) {
  const el = document.getElementById('xr-rooms');
  if (!el) return;
  const ro = !!(
    data &&
    (data.ro || (S.session && (S.session.read_only || (S.session.xr && S.session.xr.ro))))
  );
  const device = String((S.session && S.session.device) || '').slice(0, 8);
  renderRooms(el, data || {}, {
    ro,
    device,
    onSelect: async (id) => {
      try {
        await apiPost('/api/x/xr/room', { id });
        setMsg(
          id === 'travel'
            ? 'Travelling: no room'
            : id == null
              ? 'No room selected'
              : 'Room selected',
        );
        await loadLayouts();
      } catch (e) {
        setMsg(e.message);
      }
    },
    onCreate: async (name) => {
      try {
        await apiPost('/api/x/xr/rooms', { name });
        setMsg('Room created: ' + name);
        await loadLayouts();
      } catch (e) {
        setMsg(e.message);
      }
    },
    onRename: async (id, name) => {
      try {
        const cur = (
          Array.isArray(S.layoutData && S.layoutData.rooms) ? S.layoutData.rooms : []
        ).find((r) => r && r.id === id);
        const rev = cur && Number.isInteger(cur.rev) ? cur.rev : 0;
        await apiPost('/api/x/xr/rooms/' + encodeURIComponent(id), { expect_rev: rev, name });
        setMsg('Room renamed');
        await loadLayouts();
      } catch (e) {
        setMsg(e.message);
      }
    },
    onDelete: async (id) => {
      try {
        await apiPost('/api/x/xr/rooms/' + encodeURIComponent(id) + '/delete', {});
        setMsg('Room deleted');
        await loadLayouts();
      } catch (e) {
        setMsg(e.message);
      }
    },
    onProbe: async () => {
      try {
        const { runProbeSession } = await import('../rooms/probesession.js');
        const res = await runProbeSession(navigator.xr, S.caps && S.caps.ar ? 'ar' : 'vr', {
          log: S.log,
          onDone: (r) => {
            setMsg(r && r.ok ? 'Probe report sent' : 'Probe report failed');
          },
        });
        if (res && res.error) setMsg(res.error.message || 'Probe report failed');
      } catch (e) {
        setMsg(e.message || 'Probe failed');
      }
    },
  });
  if (ro) for (const b of el.querySelectorAll('button')) b.remove();
}

async function loadLayouts() {
  const box = document.getElementById('xr-layouts');
  if (!box) return;
  const data = await apiGet('/api/x/xr/');
  S.layoutData = data;
  setHostTrim(data && data.settings);
  S.roomSelected = !!(data && data.room && !data.travel);
  clear(box);
  const ro = !!(
    data.ro ||
    (S.session && (S.session.read_only || (S.session.xr && S.session.xr.ro)))
  );
  const layouts = Array.isArray(data.layouts) ? data.layouts : [];
  for (const l of layouts) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'xr-layout';
    input.value = l.id;
    input.checked = l.id === data.active;
    input.setAttribute('data-testid', 'xr-layout-' + l.id);
    if (ro) input.disabled = true;
    input.addEventListener('change', async () => {
      if (!input.checked) return;
      try {
        await apiPost('/api/x/xr/active', { id: l.id });
        setMsg('Active layout: ' + l.name);
      } catch (e) {
        setMsg(e.message);
      }
    });
    label.append(input, document.createTextNode(' ' + (l.name || l.id)));
    box.append(label);
  }
  const nb = mkBtn('xr-layout-new', 'New', async () => {
    if (ro) return;
    try {
      await apiPost('/api/x/xr/layouts', {});
      await loadLayouts();
    } catch (e) {
      setMsg(e.message);
    }
  });
  nb.disabled = ro;
  const db = mkBtn('xr-layout-delete', 'Delete', async () => {
    if (ro) return;
    const id = S.layoutData && S.layoutData.active;
    if (!id) return;
    const cur = (S.layoutData.layouts || []).find((x) => x.id === id);
    if (
      typeof window.confirm === 'function' &&
      !window.confirm('Delete layout "' + ((cur && cur.name) || id) + '"?')
    )
      return;
    try {
      await apiPost('/api/x/xr/layouts/' + encodeURIComponent(id) + '/delete', {});
      await loadLayouts();
    } catch (e) {
      setMsg(e.message);
    }
  });
  db.disabled = ro;
  if (!ro) box.append(nb, db);
  renderRoomsBlock(data);
}

export function publishBoot() {
  if (typeof window === 'undefined') return;
  // panelCanvases: the canvases of a scene-owned panel (the hover tag, the hello label) for the design captures and goldens
  const obj = {
    caps: S.caps,
    mode: S.mode,
    hello: S.hello,
    ready: !!S.ready,
    panelCanvases: (id) =>
      id === 'hello' && S.helloLabel
        ? S.helloLabel.canvases()
        : S.scene && typeof S.scene.panelCanvases === 'function'
          ? S.scene.panelCanvases(id)
          : [],
  };
  if (S.hello && S.helloState) {
    const hs = S.helloState;
    Object.defineProperty(obj, 'cubeColour', { get: () => hs.colours[hs.index], enumerable: true });
    obj.cubeScreen = () =>
      S.scene && hs.cube ? S.scene.screenOf(hs.cube.position.toArray()) : { x: 0, y: 0 };
  }
  window.__xrboot = obj;
}

// the hello scene's label is a page (title + sub) on a 0.72 x 0.20 m panel of the 'hello' kind
export const HELLO = { w: 0.72, h: 0.2 };

export function helloSpec(measure) {
  const W = theme.LW,
    H = Math.round((W * HELLO.h) / HELLO.w);
  return page({
    kind: 'hello',
    W,
    H,
    title: 'hello orberad',
    sections: [{ text: 'trigger changes the colour', role: 'meta', maxLines: 1 }],
    measure,
  }).spec;
}

export const FIT_CASES = [
  {
    id: 'hello',
    kind: 'hello',
    check: (measure) => {
      const W = theme.LW,
        H = Math.round((W * HELLO.h) / HELLO.w);
      return audit(layout(helloSpec(measure), { W, H, kind: 'hello', measure }), {
        W,
        H,
        kind: 'hello',
      });
    },
  },
];

// core's session and the listing of the boot block, in the shape the page's code reads: a device id, `xr.ro` and `x`,
// what other plugins put on the listing for their kinds (xr.session_fields)
function pageSession(session, listing, failed) {
  const device = session.device && typeof session.device === 'object' ? session.device.id : '';
  const ro = !!(session.read_only || (listing && listing.ro));
  const x = (listing && listing.x) || {};
  return { ...session, device: String(device || '').slice(0, 8), xr: { on: true, ro }, x, failed };
}

export async function boot({ session, listing, failed } = {}) {
  try {
    S.log.load(load(store() || { getItem: () => null }));
    S.log.add('page', 'loaded (build ' + BUILD + ')');
    const host = document.getElementById('xr-start');
    if (host && !document.getElementById('xr-build')) {
      const f = document.createElement('p');
      f.id = 'xr-build';
      f.setAttribute('data-testid', 'xr-build');
      f.textContent = 'build ' + BUILD;
      host.append(f);
    }
    pageListeners();
    if (!session) {
      setMsg('Not signed in');
      return;
    }
    S.session = pageSession(session, listing, failed);
    S.csrf = session.csrf || '';
    try {
      net.init({ csrf: S.csrf });
    } catch {
      /* probe reports still try */
    }
    if (listing) setHostTrim(listing.settings);
    if (!S.session.xr.ro) await reportCrash();
    S.caps = await probeCaps(navigator);
    S.table = document.getElementById('xr-probe');
    renderProbe(S.table, S.caps, S.session);
    const params = new URLSearchParams(location.search);
    const hello = params.get('hello') === '1';
    const gallery = params.get('gallery') === '1';
    const preview = params.get('preview') === '1';
    renderButtons(S.caps, hello);
    renderDiag();
    try {
      await loadLayouts();
    } catch (e) {
      setMsg(e && e.status === 404 ? 'Headset mode is off' : e.message || 'Failed');
    }
    if (preview) await enter('preview', { hello, gallery });
  } catch (e) {
    setMsg(e && e.message ? e.message : 'Failed to load');
  }
}
