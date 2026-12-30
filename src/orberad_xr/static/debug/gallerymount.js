import { GKIND, galleryPress, gallerySlide, galleryState, sliderInfo } from './gallery.js';
import { galleryPages, pluginFitCases } from './gallerypages.js';
import { UIFB, createFeedback } from '../ui/feedback.js';
import { createPanel } from '../ui/panel.js';
import { snapDetent } from '../ui/widgets.js';

// ---- the preview mount: the pages as panels in a row; the mouse hovers, presses and drags (the only part that touches THREE / the DOM) -----------
export function mountGallery({ scene, S, publishBoot, canvas }) {
  const THREE = scene.THREE;
  const st = galleryState();
  const panels = new Map(); // id -> {handle, page}
  const ray = new THREE.Raycaster(),
    ndc = new THREE.Vector2();
  const measureOf = () => {
    const p = panels.values().next().value;
    return p ? p.handle.measureFn : undefined;
  };
  let drag = null;
  const rebuild = () => {
    for (const pg of galleryPages(st, { measure: measureOf() })) {
      let e = panels.get(pg.id);
      if (!e) {
        const handle = createPanel({ id: pg.id, w: pg.w, h: pg.h, kind: GKIND, THREE });
        e = { handle, page: pg };
        panels.set(pg.id, e);
        scene.scene.add(handle.mesh);
      }
      e.page = pg;
      e.handle.draw(pg.spec);
    }
  };
  const place = () => {
    const cols = 4,
      gx = 0.95,
      gy = 1.05,
      list = [...panels.values()];
    list.forEach((e, i) => {
      const c = i % cols,
        r = Math.floor(i / cols);
      e.handle.setPlace({
        pos: [(c - (cols - 1) / 2) * gx, 2.0 - r * gy, -3.0],
        rot: [0, 0, 0, 1],
        space: 'local-floor',
      });
    });
  };
  rebuild();
  place(); // the first draw has no measure yet (the handle makes it): a second pass fits with the real fonts
  rebuild();
  place();
  const hit = (ev) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(
      ((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1,
      -((ev.clientY - r.top) / Math.max(1, r.height)) * 2 + 1,
    );
    scene.camera.updateMatrixWorld();
    ray.setFromCamera(ndc, scene.camera);
    const hits = ray.intersectObjects(
      [...panels.values()].map((e) => e.handle.mesh),
      false,
    );
    for (const h of hits) {
      const e = [...panels.values()].find((x) => x.handle.mesh === h.object);
      if (!e || !h.uv) continue;
      const x = h.uv.x * e.handle.W,
        y = (1 - h.uv.y) * e.handle.H;
      return { e, x, y, id: e.handle.hitButton(x, y, { hand: 'mouse' }) };
    }
    return null;
  };
  const btnOf = (e, id) => (e.handle._spec.buttons || []).find((b) => b.id === id) || null;
  const redraw = (e) => {
    rebuild();
    void e;
  };
  const press = (e, id, now = Date.now()) => {
    const r = galleryPress(st, id, now, e.handle._spec.buttons);
    e.handle.flash(id);
    if (r.arm) e.handle.setArm(r.arm.until ? id : null, r.arm.until);
    if (r.busy) {
      redraw(e);
      e.handle.setBusy(id === 'gx-send' ? 'gx-send' : r.busy, true);
      setTimeout(() => {
        for (const x of panels.values()) x.handle.setBusy('gx-send', false);
        redraw(e);
      }, 1500);
      return r;
    }
    if (r.redraw) redraw(e);
    return r;
  };
  const move = (ev) => {
    if (drag) {
      const h = hit(ev);
      if (!h || h.e !== drag.e) return;
      const b = btnOf(drag.e, drag.id);
      if (b && gallerySlide(st, drag.id, b, h.x, 'move')) redraw(drag.e);
      return;
    }
    const h = hit(ev);
    for (const e of panels.values()) e.handle.setHover('mouse', h && h.e === e ? h.id : null);
  };
  const down = (ev) => {
    const h = hit(ev);
    if (!h || !h.id) return;
    const b = btnOf(h.e, h.id);
    if (b && b.widget === 'slider' && !b.disabled) {
      drag = { e: h.e, id: h.id };
      if (gallerySlide(st, h.id, b, h.x, 'start')) redraw(h.e);
      return;
    }
    press(h.e, h.id);
  };
  const up = (ev) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    const h = hit(ev),
      b = btnOf(d.e, d.id);
    if (b) {
      gallerySlide(st, d.id, b, h && h.e === d.e ? h.x : b.x + b.w, 'end');
      redraw(d.e);
    }
  };
  canvas.addEventListener('mousemove', move);
  canvas.addEventListener('mousedown', down);
  window.addEventListener('mouseup', up);
  // haptics for the e2e: a stub actuator with the same shape as a gamepad's (the controller's haptic), so the real feedback module is what counts the pulses
  const pulses = [],
    lastAim = {};
  const fb = createFeedback({
    haptic: (hand, v, ms) => {
      pulses.push({ hand, v, ms, at: Date.now() });
    },
    prefs: UIFB,
  });
  const handAim = (id, bid, hand) => {
    const e = panels.get(id),
      key = bid ? id + '|' + bid : null;
    for (const x of panels.values()) x.handle.setHover(hand, x === e ? bid : null);
    if (key !== (lastAim[hand] || null)) {
      lastAim[hand] = key;
      const b = bid && e ? btnOf(e, bid) : null;
      if (b && !b.static) fb.emit({ t: 'hover', hand, disabled: !!b.disabled });
    }
  };
  const api = {
    ready: true,
    gallery: true,
    mode: 'preview',
    panels: () =>
      [...panels.values()].map((e) => ({
        id: e.handle.id,
        kind: GKIND,
        name: e.page.name,
        buttons: (e.handle._spec.buttons || []).map((b) => b.id),
      })),
    panelCanvases: (id) => {
      const e = panels.get(id);
      return e ? e.handle.canvases() : [];
    },
    layoutAudit: (id) => {
      const e = panels.get(id);
      return e ? e.handle.audit() : [];
    },
    // the fit cases of other plugins, checked with the fonts of this browser
    fitCases: () => pluginFitCases(measureOf()),
    // press a control by id like a trigger would (the e2e); hover / unhover drive the overlays; state and the setter calls are readable
    press: (id, bid) => {
      const e = panels.get(id);
      if (!e) return null;
      return press(e, bid);
    },
    hover: (id, bid) => {
      for (const e of panels.values()) e.handle.setHover('mouse', e.handle.id === id ? bid : null);
    },
    hitAt: (id, x, y, hand) => {
      const e = panels.get(id);
      return e ? e.handle.hitButton(x, y, { hand: hand || 'mouse' }) : null;
    },
    slide: (id, bid, x, phase) => {
      const e = panels.get(id);
      const b = e && btnOf(e, bid);
      if (!b) return false;
      const ok = gallerySlide(st, bid, b, x, phase);
      if (ok) redraw(e);
      return ok;
    },
    box: (id, bid) => {
      const e = panels.get(id);
      const b = e && btnOf(e, bid);
      return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null;
    },
    state: () => JSON.parse(JSON.stringify(st)),
    stats: (id) => {
      const e = panels.get(id);
      return e ? e.handle.stats() : null;
    },
    handle: (id) => (panels.get(id) || {}).handle || null,
    // hands: aim (hover + hover pulse), press (press / refuse pulse + the control's action), slide with detent ticks; the stub actuator's pulses
    aim: (id, bid, hand = 'right') => handAim(id, bid, hand),
    handPress: (id, bid, hand = 'right') => {
      const e = panels.get(id),
        b = e && btnOf(e, bid);
      if (!b) return null;
      fb.emit({ t: 'press', hand, disabled: !!b.disabled });
      return press(e, bid);
    },
    handSlide: (id, bid, x, hand = 'right') => {
      const e = panels.get(id),
        b = e && btnOf(e, bid);
      if (!b) return null;
      const info = sliderInfo(bid, b),
        d = info && info.valueAt ? snapDetent(info.valueAt(x), info.steps) : null;
      if (d && d.held && d.index !== api._idx) {
        if (api._idx !== undefined) fb.emit({ t: 'detent', hand });
        api._idx = d.index;
      }
      return gallerySlide(st, bid, b, x, 'move') && (redraw(e), true);
    },
    pulses: () => pulses.slice(),
    clearPulses: () => {
      pulses.length = 0;
    },
    setPref: (k, v) => {
      UIFB[k] = v;
    },
    prefs: () => ({ ...UIFB }),
    emit: (ev) => fb.emit(ev),
    fbStats: () => fb.stats(),
    // where a control is on the screen (client px) for the mouse tests
    screenOf: (id, bid) => {
      const e = panels.get(id),
        b = e && btnOf(e, bid);
      if (!b) return null;
      const h = e.handle,
        v = new THREE.Vector3(
          ((b.x + b.w / 2) / h.W - 0.5) * h.w,
          (0.5 - (b.y + b.h / 2) / h.H) * h.h,
          0.002,
        );
      h.mesh.updateMatrixWorld(true);
      h.mesh.localToWorld(v);
      scene.camera.updateMatrixWorld();
      v.project(scene.camera);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
    },
    tickAll: (now) => {
      for (const e of panels.values()) e.handle.tick(now);
    },
  };
  if (typeof window !== 'undefined') window.__xr = api;
  S.cleanup = () => {
    canvas.removeEventListener('mousemove', move);
    canvas.removeEventListener('mousedown', down);
    window.removeEventListener('mouseup', up);
    for (const e of panels.values()) {
      try {
        e.handle.dispose();
      } catch {
        /* gone */
      }
    }
    panels.clear();
    if (typeof window !== 'undefined' && window.__xr === api) delete window.__xr;
  };
  S.galleryApi = api;
  publishBoot();
  scene.frame(() => {
    const now = Date.now();
    for (const e of panels.values()) e.handle.tick(now);
    if (!S.ready) {
      S.ready = true;
      publishBoot();
    }
  });
  return api;
}
