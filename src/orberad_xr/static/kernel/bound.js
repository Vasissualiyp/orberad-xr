// A function of a split closure handed out as a value (a callback, a listener, an item of a table) is `fn` with its
// context bound in front. The same pair gives the same function each time, so a listener added with it can also be removed
// with it, and identity checks keep working as they did when the function was a closure variable.
const cache = new WeakMap();

export function bound(ctx, fn) {
  let byFn = cache.get(ctx);
  if (!byFn) {
    byFn = new Map();
    cache.set(ctx, byFn);
  }
  let f = byFn.get(fn);
  if (!f) {
    f = (...args) => fn(ctx, ...args);
    byFn.set(fn, f);
  }
  return f;
}
