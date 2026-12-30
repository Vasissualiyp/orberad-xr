// three highlight levels per group from every hand's hover hit, tip target and lock. Pure; tests/js/hl.test.mjs.
export const HL = { on: 1, bright: 1.2, inner: 0.4, innerTint: 0.1 };

// group hits / locks are level 2 (bright), agents and projects inside a group level 1 (medium); max per group.
export function shellLevels(hits, { gidOfAgent = () => null, gidOfProject = () => null } = {}) {
  const out = new Map();
  if (!hits || typeof hits[Symbol.iterator] !== 'function') return out;
  const put = (gid, level) => {
    if (gid == null) return;
    const cur = out.get(gid) || 0;
    if (level > cur) out.set(gid, level);
  };
  for (const h of hits) {
    if (!h || typeof h !== 'object') continue;
    if (h.kind === 'group') {
      put(h.id, 2);
    } else if (h.kind === 'agent') {
      const aid = h.agent != null ? h.agent : h.id;
      put(gidOfAgent(aid), 1);
    } else if (h.kind === 'project') {
      const raw = h.project != null ? h.project : h.id;
      const pid = typeof raw === 'string' && raw.startsWith('fold:') ? raw.slice(5) : raw;
      put(gidOfProject(pid), 1);
    }
  }
  return out;
}

// the shader's aMood.y encoding of a level (0 / 0.5 / 1).
export const encode = (level) => (level >= 2 ? 1 : level >= 1 ? 0.5 : 0);
