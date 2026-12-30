import { items as pointItems } from './points.js';

export class NetError extends Error {
  constructor(status, data) {
    const d = data && typeof data === 'object' ? data : {};
    super(d.error || 'HTTP ' + status);
    this.name = 'NetError';
    this.status = Number(status) || 0;
    this.data = d;
  }
}

let csrf = '';

export function init({ csrf: token } = {}) {
  csrf = token || '';
}

async function parseJson(r) {
  try {
    return await r.json();
  } catch {
    return null;
  }
}

export async function get(path) {
  let r;
  try {
    r = await fetch(path, { credentials: 'same-origin' });
  } catch {
    throw new NetError(0, { error: 'offline' });
  }
  const data = await parseJson(r);
  if (!r.ok) throw new NetError(r.status, data);
  return data;
}

export async function post(path, body) {
  let r;
  try {
    r = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'x-orberad-csrf': csrf },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    throw new NetError(0, { error: 'offline' });
  }
  if (r.status === 204) return null;
  const data = await parseJson(r);
  if (!r.ok) throw new NetError(r.status, data);
  return data;
}

export const agentPath = (ref, tail = '') =>
  '/api/agents/' + ref.split('/').map(encodeURIComponent).join('/') + tail;

export function stream({ tab, watch = [], on = {} } = {}) {
  let refs = Array.isArray(watch) ? watch.slice() : [];
  let es = null,
    closed = false,
    backoff = 1000,
    timer = null;
  const handlers = on || {};
  const url = () => {
    const q = ['tab=' + encodeURIComponent(tab || '')];
    if (refs.length) q.push('watch=' + refs.map(encodeURIComponent).join(',').replace(/%2F/g, '/'));
    return '/api/events?' + q.join('&');
  };
  const teardown = () => {
    if (es) {
      es.onopen = es.onerror = null;
      try {
        es.close();
      } catch {
        /* already closed */
      }
      es = null;
    }
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const schedule = () => {
    if (closed || timer) return;
    const wait = backoff;
    backoff = Math.min(backoff * 2, 30000);
    timer = setTimeout(() => {
      timer = null;
      connect();
    }, wait);
  };
  const dispatch = (name, e) => {
    if (closed) return;
    let data;
    try {
      data = JSON.parse(e.data);
    } catch {
      return;
    }
    const fn = handlers[name];
    if (typeof fn === 'function') {
      try {
        fn(data);
      } catch (err) {
        console.error(err);
      }
    }
  };
  const connect = () => {
    if (closed) return;
    teardown();
    let s;
    try {
      s = new EventSource(url());
    } catch {
      schedule();
      return;
    }
    es = s;
    s.onopen = () => {
      if (closed || es !== s) return;
      backoff = 1000;
      if (typeof handlers.live === 'function') {
        try {
          handlers.live(true);
        } catch (err) {
          console.error(err);
        }
      }
    };
    s.onerror = () => {
      if (closed || es !== s) return;
      if (typeof handlers.live === 'function') {
        try {
          handlers.live(false);
        } catch (err) {
          console.error(err);
        }
      }
      try {
        s.close();
      } catch {
        /* already closed */
      }
      es = null;
      schedule();
    };
    for (const ev of ['fleet', 'turns']) s.addEventListener(ev, (e) => dispatch(ev, e));
    s.addEventListener('x.xr.changed', (e) => dispatch('xr', e));
    // the events other plugins asked for (xr.server_events): each is handed to its item's handle(data)
    let extra = [];
    try {
      extra = pointItems('xr.server_events');
    } catch {
      extra = [];
    }
    for (const it of extra) {
      if (!it || typeof it.name !== 'string') continue;
      s.addEventListener(it.name, (e) => {
        if (closed || es !== s) return;
        let data;
        try {
          data = JSON.parse(e.data);
        } catch {
          return;
        }
        try {
          if (typeof handlers.x === 'function') handlers.x(it, data);
          else it.handle(data);
        } catch (err) {
          console.error(err);
        }
      });
    }
  };
  connect();
  return {
    close() {
      closed = true;
      teardown();
    },
    setWatch(next) {
      refs = Array.isArray(next) ? next.slice() : [];
    },
  };
}

// Core's answer route. A person's press is the only thing that may call it: `via` is how core knows
// a person answered, and `expect_since` that the prompt is still the one that was on the screen.
const answerAgent = (ref, what, expectSince) =>
  post(agentPath(ref, '/answer'), {
    ...what,
    expect_since: expectSince,
    confirm: true,
    via: 'click',
  });

// One group operation. A registry that moved on meanwhile (409 `conflict` with its revision) gets the
// operation once more, against that revision.
async function groupOp(body) {
  try {
    return await post('/api/groups', body);
  } catch (err) {
    const current = err && err.status === 409 ? err.data?.current : null;
    if (!Number.isInteger(current)) throw err;
    return post('/api/groups', { ...body, expect_rev: current });
  }
}

// the headset's ungrouped sphere and core's: neither is a group an agent can be put into
const NO_GROUP = new Set(['_ungrouped', '__none']);

const groupName = (name) => String(name).trim().split(/\s+/).join(' ').toLowerCase();

export const api = {
  fleet: () => get('/api/fleet'),
  groups: () => get('/api/groups'),
  agent: (ref) => get(agentPath(ref)),
  transcript: (ref, { since = null, limit = 60 } = {}) =>
    get(
      agentPath(
        ref,
        '/transcript?limit=' + limit + (since ? '&since=' + encodeURIComponent(since) : ''),
      ),
    ),
  send: (ref, text, expectSince) =>
    post(agentPath(ref, '/send'), expectSince ? { text, expect_since: expectSince } : { text }),
  // a permission: the option's number and its words, from the confirm panel only
  answer: (ref, choice, label, expectSince) =>
    answerAgent(ref, { choice: String(choice), label }, expectSince),
  // a question: [{key, values, text}], one per answered part
  reply: (ref, parts, expectSince) => answerAgent(ref, { parts }, expectSince),
  // out to Ungrouped = hand the agents back to the rules
  moveAgents: async (ids, gid) => {
    const g = await get('/api/groups');
    const to = !gid || NO_GROUP.has(gid) ? { auto: true } : { group: gid };
    return groupOp({ op: 'set', ids, ...to, expect_rev: g.rev });
  },
  collapseProject: (pid, collapsed) =>
    post('/api/groups', {
      op: 'project',
      action: 'collapse',
      project: pid,
      collapsed: !!collapsed,
    }),
  joinProject: (ids, pid) =>
    post('/api/groups', { op: 'project', action: 'add', project: pid, members: ids }),
  // core answers with the whole registry: the new group is named by its name (unique among live ones)
  newGroup: async (name) => {
    const reg = await groupOp({ op: 'new', name });
    const group = (reg?.groups || []).find(
      (g) => !g.archived && groupName(g.name) === groupName(name),
    );
    return { ...reg, group };
  },
  xrGet: () => get('/api/x/xr/'),
  xrSave: (id, body) => post('/api/x/xr/layouts/' + id, body),
  xrCreate: (name, copy) => post('/api/x/xr/layouts', copy ? { name, copy } : { name }),
  xrActive: (id) => post('/api/x/xr/active', { id }),
  xrTuning: (rev, values) => post('/api/x/xr/tuning', { expect_rev: rev, values }),
  probe: (report) => post('/api/x/xr/probe', { report }),
  watch: (refs, tab) => post('/api/watch', { agents: refs, tab }),
};
