// Core's fleet data in the shapes the headset logic was written for: the one module that knows core's
// shapes. A function takes what core sends and returns the old shape; a value that is not core's (it is
// already in the old shape) is returned as it is, so it may pass here again.
import { xterm } from '../kernel/colour.js';

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

const list = (x) => (Array.isArray(x) ? x : []);

const NEEDS = new Set(['needs_permission', 'waiting_input', 'error']);

// the list group of a card, from its display word
function bucketOf(c) {
  if (c.word === 'dead') return 'Dead';
  if (NEEDS.has(c.word)) return 'Needs you';
  if (c.word === 'working' || c.word === 'background') return 'Working';
  if (c.word === 'limited') return 'Limited';
  if (c.word === 'done' && c.unseen) return 'Done (unseen)';
  return 'Recent';
}

// The old `state` is what was shown (a mark, background work, a finished agent already seen): core
// calls that `word` and keeps the recorded state in `state`.
export function card(c) {
  if (!isObj(c) || c.word === undefined || c.bucket !== undefined) return c;
  return { ...c, state: c.word, bucket: bucketOf(c), project_group: c.group_id ?? null };
}

// a machine without a colour has none here too (the scene then paints its neutral grey)
function host(h) {
  if (!isObj(h) || h.colour !== null) return h;
  const out = { ...h };
  delete out.colour;
  return out;
}

const projectsOf = (items, rev) => ({ rev, items: list(items) });

const layoutOf = (groups, rev) => ({ rev, groups: isObj(groups) ? groups : {} });

// GET /api/fleet (core's Fleet; it has an `epoch`). A card a person dismissed is left out.
export function fleet(f) {
  if (!isObj(f) || f.epoch === undefined) return f;
  return {
    cards: list(f.cards)
      .filter((c) => c && !c.dismissed)
      .map(card),
    hosts: list(f.hosts).map(host),
    groups: list(f.groups),
    projects: projectsOf(f.projects, f.projects_rev),
    layout: layoutOf(f.layout, f.layout_rev),
    rev: f.rev,
  };
}

// The data of a `fleet` frame of /api/events (it has `snapshot`). A dismissed card leaves; the rows
// of `hosts_changed` / `groups_changed` pass through (store.applyEvent merges them).
export function delta(d) {
  if (!isObj(d) || d.snapshot === undefined) return d;
  const cards = list(d.upsert).filter(Boolean);
  const out = {
    upsert: cards.filter((c) => !c.dismissed).map(card),
    remove: [...list(d.remove), ...cards.filter((c) => c.dismissed).map((c) => c.ref)],
    rev: d.rev,
  };
  if (d.hosts !== undefined) out.hosts = list(d.hosts).map(host);
  if (d.hosts_changed !== undefined) out.hosts_changed = list(d.hosts_changed).map(host);
  if (d.groups !== undefined) out.groups = list(d.groups);
  if (d.groups_changed !== undefined) out.groups_changed = list(d.groups_changed);
  if (d.projects !== undefined) out.projects = projectsOf(d.projects, d.projects_rev);
  if (d.layout !== undefined) out.layout = layoutOf(d.layout, d.layout_rev);
  return out;
}

// GET /api/groups and the answer to a group operation (core's Registry; it has `projects_rev`).
export function groups(r) {
  if (!isObj(r) || r.projects_rev === undefined) return r;
  return {
    rev: r.rev,
    stale: !!r.stale,
    groups: list(r.groups).map((g) => ({ ...g, colour_hex: xterm(g.colour) })),
    projects: projectsOf(r.projects, r.projects_rev),
    layout: layoutOf(r.layout, r.layout_rev),
  };
}

// GET /api/agents/{ref}/transcript (core's TurnPage). The turns have the old fields; the server's
// HTML is dropped, the headset paints the text.
export function turns(page) {
  if (!isObj(page) || !Array.isArray(page.turns)) return page;
  return {
    ...page,
    turns: page.turns.map((t) => {
      const out = { ...t };
      delete out.html;
      return out;
    }),
  };
}

// The brief's `blocked_on`, which the chat and the confirm panel read, with what the card says the
// agent asks: all the text, the labels exactly as an answer must name them, and the state's start
// that an answer must echo. `c` is a card from card().
export function brief(c, b) {
  const kind =
    c && c.state === 'needs_permission'
      ? 'permission'
      : c && c.state === 'waiting_input'
        ? 'question'
        : null;
  if (!kind) return b;
  const base = (b && b.blocked_on) || {};
  const parts = list(c.question && c.question.parts);
  let full = base.full;
  let options = base.options;
  let multi = base.multi;
  if (kind === 'permission' && c.permission) {
    full = c.permission.text;
    options = c.permission.options;
  } else if (kind === 'question' && parts.length) {
    full = parts.map((p) => p.text).join('\n');
    options = parts[0].options;
    multi = !!parts[0].multi;
  }
  return {
    ...b,
    blocked_on: {
      ...base,
      type: kind,
      text: base.text || full || '',
      full,
      options: list(options).map((o) => ({ n: String(o.n), label: o.label })),
      expect_since: (kind === 'permission' && c.permission?.expect_since) || c.state_since,
      multi: !!multi,
    },
  };
}

// GET /api/agents/{ref} (core's AgentView): the card and the brief in the old shapes.
export function agent(view) {
  if (!isObj(view) || !view.card) return view;
  const c = card(view.card);
  return { ...view, card: c, brief: brief(c, view.brief) };
}
