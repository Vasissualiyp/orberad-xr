// What other plugins put into the headset's own places: the buttons of `xr.actions` (the main menu's
// last row, Debug > Tools) and the pages of `xr.menu_pages`. A callback that throws is no answer.
import { items } from '../kernel/points.js';

const offered = (it, ...args) => {
  try {
    return typeof it.when !== 'function' || !!it.when(...args);
  } catch {
    return false;
  }
};

// ctx: the controller's {toast, log, openPanel, mode, ro} -> what an item's when / run get
export const actionContext = (ctx, mode = ctx.mode) => ({
  toast: ctx.toast,
  log: ctx.log,
  openPanel: ctx.openPanel,
  mode,
  ro: !!ctx.ro,
});

export const actionsAt = (where, actx) =>
  items('xr.actions').filter((it) => it.where === where && offered(it, actx));

export function runAction(where, id, actx) {
  const it = actionsAt(where, actx).find((x) => x.id === id);
  if (!it || typeof it.run !== 'function') return false;
  try {
    it.run(actx);
  } catch {
    /* no answer */
  }
  return true;
}

export const menuPages = () => items('xr.menu_pages').filter((it) => offered(it));

// the page object of a row: {id, spec(measure), press(b), hide()}, or null
export function openMenuPage(id) {
  const it = menuPages().find((x) => x.id === id);
  try {
    const page = it && typeof it.page === 'function' ? it.page() : null;
    return page && typeof page.spec === 'function' ? page : null;
  } catch {
    return null;
  }
}
