import * as xrrec from '../input/rec.js';
import { armKeeper, reportBtn, tabGo, tabsSection } from './debug.js';
import { atHead, fitCount, hUnits } from './menu.js';
import * as xrshot from '../scene/shot.js';
import { createPanel } from '../ui/panel.js';
import { page as UIPage } from '../ui/ui.js';
import { armBtn, chip as UIChip, iconBtn, pager } from '../ui/widgets.js';

// the movesets panel (Debug > Sets): one card per recorded moveset (its trace as the thumbnail, name, what it holds, the attach pill,
// then Name (by voice, or the browser's prompt on a desktop), Attach on/off and Discard (two-press ring)); as many a page as fit (at most five).
// `api` is the controller's: {sets, name, attach, discard, naming: id|null, note}. Nothing here touches the recording itself (input/rec.js).
const SETS_PAGE = 5;

const SETS_H = hUnits(1.0, 0.8);

const attachPill = (m) =>
  m.sent
    ? { text: 'sent', tone: 'ok' }
    : m.attach
      ? { text: 'attached', tone: 'info' }
      : { text: 'not attached', tone: 'idle' };

// the same panel lists the screenshots (cfg: id, kind, title, empty text, describe, the card's sub line, the empty state)
export const SETS_CFG = {
  id: 'xr-movesets',
  kind: 'movesets',
  title: 'Movesets',
  sym: 'layers',
  empty: 'No movesets yet: Debug > Record, move, Stop.',
  describe: xrrec.describe,
  sub: (n) => n + ' kept · attached ones go with the next report',
  emptyTitle: 'No movesets yet',
  emptyText: 'Debug > Record, move, Stop.',
  cardSub: xrrec.cardSub,
  thumb: 'trace',
  own: 'sets',
  other: 'shots',
};

// s: { all, page, naming, note, arm: id | null (the Discard ring), counts: {sets, shots}, thumbs: id -> canvas / image } -> the page result plus { page, pages, per }
export function setsPage(s = {}, cfg = SETS_CFG, measure) {
  const all = Array.isArray(s.all) ? s.all : [];
  const thumbs = s.thumbs || {};
  const cards = (view) =>
    view.map((m) => ({
      id: 'card:' + m.id,
      title: m.name,
      sub: (cfg.cardSub || (() => ''))(m),
      pill: attachPill(m),
      sym: cfg.sym,
      image: thumbs[m.id] || null,
      imageKey: thumbs[m.id] ? m.id + ':' + (thumbs[m.id].key || 1) : null,
      actions: [
        {
          id: 'name:' + m.id,
          label: s.naming === m.id ? 'Stop: name' : 'Name',
          sym: 'mic',
          style: s.naming === m.id ? 'danger' : 'plain',
        },
        UIChip('attach:' + m.id, 'Attach', { on: !!m.attach, sym: m.attach ? 'check' : null }),
        s.arm === m.id
          ? {
              ...armBtn({ id: 'discard:' + m.id, sym: 'trash' }, 'Discard?'),
              id: 'discard:' + m.id,
              sym: 'trash',
            }
          : iconBtn('discard:' + m.id, 'trash', { tip: 'Discard' }),
      ],
    }));
  const own = cfg.own || 'sets',
    counts = s.counts || {};
  const make = (view, pg, pages) => {
    const r = UIPage({
      kind: cfg.kind,
      H: SETS_H,
      title: cfg.title,
      sub: s.note || cfg.sub(all.length),
      sym: cfg.sym,
      frame: 'plain',
      measure,
      data: { sub: !!s.note },
      chip: pages > 1 ? { text: pg + 1 + ' / ' + pages, colour: '#8f98ab' } : null,
      headerButtons: [reportBtn(), iconBtn('close', 'close', { tip: 'Close' })],
      sections: [
        tabsSection(
          own,
          {
            sets: counts.sets != null ? counts.sets : own === 'sets' ? all.length : 0,
            shots: counts.shots != null ? counts.shots : own === 'shots' ? all.length : 0,
          },
          { [cfg.other]: 'other' },
        ),
        view.length
          ? { cards: cards(view) }
          : { empty: { sym: cfg.sym, title: cfg.emptyTitle, text: cfg.emptyText } },
      ],
      footer: pages > 1 ? { buttons: pager('prev', 'next', pg, pages), h: 'std' } : undefined,
    });
    for (const b of r.spec.buttons) if (b.widget === 'card') b.static = true; // a card is a container: only its own buttons press
    return r;
  };
  const stub = Array.from({ length: SETS_PAGE }, (_, i) => ({
    id: 's' + i,
    name: 'x',
    attach: true,
  }));
  const per = fitCount(SETS_PAGE, (n) => make(stub.slice(0, n), 0, 2));
  const pages = Math.max(1, Math.ceil(all.length / per));
  const pg = Math.max(0, Math.min(pages - 1, Number(s.page) || 0));
  const view = all.slice(pg * per, pg * per + per);
  return { ...make(view, pg, pages), page: pg, pages, per };
}

export const setsSpec = (s, cfg, measure) => setsPage(s, cfg, measure).spec;

// the thumbnails (DOM only): a moveset's head path from above (rec trace), a screenshot's own JPEG; made once per item
function makeThumbs(redraw) {
  const cache = new Map();
  const dom = typeof document !== 'undefined' && typeof document.createElement === 'function';
  return {
    get(cfg, m) {
      if (!dom) return null;
      if (cache.has(m.id)) return cache.get(m.id);
      let out = null;
      try {
        if (cfg.thumb === 'trace') {
          const c = document.createElement('canvas');
          c.width = 240;
          c.height = 180;
          const g = c.getContext('2d'),
            pts = xrrec.trace(m, c.width, c.height);
          g.fillStyle = '#10131a';
          g.fillRect(0, 0, c.width, c.height);
          g.lineWidth = 4;
          g.lineJoin = 'round';
          g.lineCap = 'round';
          g.strokeStyle = '#6aa8ff';
          g.beginPath();
          pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
          g.stroke();
          if (pts.length) {
            g.fillStyle = '#3ecf8e';
            g.beginPath();
            g.arc(pts[0].x, pts[0].y, 7, 0, 7);
            g.fill();
            g.fillStyle = '#ff5c6c';
            g.beginPath();
            g.arc(pts[pts.length - 1].x, pts[pts.length - 1].y, 7, 0, 7);
            g.fill();
          }
          out = c;
        } else if (cfg.thumb === 'jpeg' && xrshot.thumbSrc(m) && typeof Image === 'function') {
          const im = new Image();
          im.onload = () => {
            im.key = 2;
            redraw();
          };
          im.src = xrshot.thumbSrc(m);
          out = im;
        }
      } catch {
        out = null;
      }
      cache.set(m.id, out);
      return out;
    },
    prune(ids) {
      for (const k of [...cache.keys()]) if (!ids.has(k)) cache.delete(k);
    },
  };
}

// `host`: the Debug panel, as createTuning's
export function createMovesets(ctx, api, cfg = SETS_CFG, host = null) {
  const THREE = ctx.scene && ctx.scene.THREE;
  const id = host ? host.id : cfg.id;
  const panel = host ? host.panel : createPanel({ id, w: 1.0, h: 0.8, kind: cfg.kind, THREE });
  const ms = {
    id,
    panel,
    place: host ? host.place : atHead(ctx.head(), cfg.kind === 'shots' ? 14 : 0, 1.1, -0.1),
    closed: false,
    kind: cfg.kind,
    page: 0,
    hosted: !!host,
  };
  if (!host) {
    panel.setPlace(ms.place);
    if (typeof ctx.scene.addPanel === 'function') ctx.scene.addPanel(panel);
  }
  const ring = armKeeper(panel, () => ms.draw());
  const thumbs = makeThumbs(() => ms.draw());
  const counts = () => ({
    sets: typeof ctx.recState === 'function' ? (ctx.recState() || {}).count : undefined,
    shots: typeof ctx.shotState === 'function' ? (ctx.shotState() || {}).count : undefined,
  });
  ms.render = () => {
    if (ms.closed) return;
    const all = api.sets();
    thumbs.prune(new Set(all.map((m) => m.id)));
    const ar = ring.get();
    const th = {};
    for (const m of all) {
      const t = thumbs.get(cfg, m);
      if (t) th[m.id] = t;
    }
    const res = setsPage(
      {
        all,
        page: ms.page,
        naming: api.naming(),
        note: api.note(),
        arm: ar ? String(ar.id).replace(/^discard:/, '') : null,
        counts: counts(),
        thumbs: th,
      },
      cfg,
      panel.measureFn,
    );
    ms.page = res.page;
    panel.draw(res.spec);
  };
  ms.draw = () => {
    if (ms.closed) return;
    if (host) host.draw();
    else ms.render();
  };
  ms.press = (button) => {
    if (ms.closed) return;
    const m = /^(name|attach|discard):(.+)$/.exec(String(button || ''));
    if (!m || m[1] !== 'discard') ring.clear();
    if (m) {
      // Discard is the two-press ring: the first press arms the card's button, the second inside 3 s throws the item away
      if (m[1] === 'discard') {
        if (!ring.press(button)) {
          ms.draw();
          return;
        }
      }
      api[m[1]](m[2]);
    } else if (button === 'prev') ms.page = Math.max(0, ms.page - 1);
    else if (button === 'next') ms.page += 1;
    else if (button === 'other' || button === 'sets' || button === 'shots') {
      const want = button === 'other' ? cfg.other : button;
      if (want === cfg.own) return;
      if (api.other && (button === 'other' || want === cfg.other)) {
        api.other().open();
        return;
      }
      tabGo(ctx, cfg.own, want);
      return;
    } else if (button === 'log' || button === 'tuning') {
      tabGo(ctx, cfg.own, button);
      return;
    } else if (button === 'close') {
      ms.close();
      if (typeof api.closed === 'function') api.closed();
      return;
    }
    ms.draw();
  };
  ms.setPlace = (pl) => {
    ms.place = pl;
    if (host) host.setPlace(pl);
    else panel.setPlace(pl);
  };
  ms.detach = () => {
    if (ms.closed) return;
    ms.closed = true;
    ring.dispose();
    if (typeof api.closed === 'function') api.closed();
  };
  ms.close = () => {
    if (ms.closed) return;
    if (host) {
      ms.detach();
      host.close();
      if (typeof ctx.debugClosed === 'function') ctx.debugClosed();
      return;
    }
    ms.closed = true;
    ring.dispose();
    if (typeof ctx.unregisterPanel === 'function') ctx.unregisterPanel(id);
    if (typeof ctx.scene.removePanel === 'function') ctx.scene.removePanel(id);
    try {
      panel.dispose();
    } catch {
      /* gone */
    }
  };
  if (!host) {
    if (typeof ctx.registerPanel === 'function') ctx.registerPanel(ms, cfg.kind);
    ms.draw();
  }
  return ms;
}

export const SHOTS_CFG = {
  id: 'xr-shots',
  kind: 'shots',
  title: 'Screenshots',
  sym: 'image',
  empty: 'No screenshots yet: Debug > Shot. Passthrough is not in them.',
  describe: xrshot.describe,
  sub: (n) => n + ' kept · the scene only, not the camera',
  emptyTitle: 'No screenshots yet',
  emptyText: 'Debug > Shot. Passthrough is not in them.',
  cardSub: xrshot.cardSub,
  thumb: 'jpeg',
  own: 'shots',
  other: 'sets',
};
