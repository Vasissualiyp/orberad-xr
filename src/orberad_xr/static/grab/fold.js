// Optimistic project fold/unfold — the view override, the eased member flight (toward the head on fold, out from
// the head on unfold) and accepting the server's answer. Pure; tests/js/fold.test.mjs.
export const FOLD = { ms: 450, shrink: 0.8, optimistic: 1 };

// Ease-in-out cubic over [0, 1] (clamped).
export const ease = (t) => {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

const r4 = (v) => {
  const n = Math.round(Number(v) * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
};

const pidOf = (it) => (it && it.id != null ? it.id : it && it.pid != null ? it.pid : null);

// The groups view with optimistic collapsed values (same object when no overrides; never mutates `view`).
export function patchView(view, overrides) {
  if (!overrides || typeof overrides.has !== 'function' || overrides.size === 0) return view;
  if (!view || typeof view !== 'object') return view;
  const projects = view.projects && typeof view.projects === 'object' ? view.projects : null;
  if (!projects || !Array.isArray(projects.items)) return view;
  const items = projects.items.map((it) => {
    if (!it || typeof it !== 'object') return it;
    const pid = pidOf(it);
    if (pid == null || !overrides.has(pid)) return it;
    return { ...it, collapsed: !!overrides.get(pid) };
  });
  return { ...view, projects: { ...projects, items } };
}

// Starts a member flight. dir: fold (+) / unfold (-), boolean or 'fold'/'unfold'. Members are model-local.
export function begin({ pid, dir, head, members, now } = {}) {
  const h = Array.isArray(head) ? head.slice(0, 3).map(Number) : [0, 0, 0];
  if (!h.every(Number.isFinite)) h[0] = h[1] = h[2] = 0;
  const list = (Array.isArray(members) ? members : [])
    .filter((m) => m && m.key != null)
    .map((m) => {
      const p = Array.isArray(m.pos) ? m.pos.slice(0, 3).map(Number) : [0, 0, 0];
      if (!p.every(Number.isFinite)) p[0] = p[1] = p[2] = 0;
      return { ...m, key: m.key, pos: p };
    });
  return { pid, dir, head: h, members: list, now: Number.isFinite(Number(now)) ? Number(now) : 0 };
}

const isFold = (dir) => !(dir === false || dir === -1 || dir === 0 || dir === 'unfold');

// Member displacements at `now`: fold (head - pos) e, shrink P.shrink e; unfold (head - pos)(1 - e), P.shrink (1 - e).
export function frame(anim, now, P = FOLD) {
  const disp = new Map();
  if (!anim || !Array.isArray(anim.members)) return { disp, done: true };
  const fold = isFold(anim.dir);
  const ms = P && Number.isFinite(Number(P.ms)) ? Math.max(0, Number(P.ms)) : 0;
  const shrinkMax = P && Number.isFinite(Number(P.shrink)) ? Number(P.shrink) : 0;
  const elapsed = (Number(now) || 0) - (Number(anim.now) || 0);
  const done = ms <= 0 || elapsed >= ms;
  const e = ms <= 0 ? 1 : ease(elapsed / ms);
  const k = fold ? e : 1 - e;
  const shrink = r4(shrinkMax * k);
  const head = Array.isArray(anim.head) ? anim.head : [0, 0, 0];
  for (const m of anim.members) {
    if (!m || m.key == null) continue;
    const p = Array.isArray(m.pos) ? m.pos : [0, 0, 0];
    disp.set(m.key, [
      r4((head[0] - p[0]) * k),
      r4((head[1] - p[1]) * k),
      r4((head[2] - p[2]) * k),
      shrink,
    ]);
  }
  return { disp, done };
}

// Drops overrides the server view now agrees with; returns the removed pids.
export function settle(overrides, view) {
  const removed = [];
  if (
    !overrides ||
    typeof overrides.entries !== 'function' ||
    typeof overrides.delete !== 'function' ||
    overrides.size === 0
  )
    return removed;
  const items =
    view && view.projects && Array.isArray(view.projects.items) ? view.projects.items : [];
  const byId = new Map();
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const pid = pidOf(it);
    if (pid != null) byId.set(pid, it);
  }
  for (const [pid, val] of [...overrides]) {
    const pr = byId.get(pid);
    if (!pr) continue;
    if (!!pr.collapsed === !!val) {
      overrides.delete(pid);
      removed.push(pid);
    }
  }
  return removed;
}
