// One target order for the ray and the grip (the panel on the ray beats a sphere at any distance).
// Pure; tests/js/target.test.mjs.
export const TARGET = { panelFirst: 1 };

const PANEL = new Set(['panel', 'button']);

const RAY_KINDS = new Set(['group', 'agent', 'project', 'panel', 'button']);

// panel: a scene panel/button hit {kind, id, panel?, dist, point} | null; fleet: {kind: 'agent'|'project'|'group', id, dist, point,
// inside?} | null (inside: the ray starts inside that group sphere, so its hit is the far glass where the ray leaves it).
// The nearer hit on the ray wins whatever its kind (a tie: the panel). panelFirst 1: a sphere the ray starts inside is no hit in
// front of anything, so any panel on the ray beats it; 0 = the old order (the exit point counts as a hit at its distance).
export function rayOrder({ panel = null, fleet = null } = {}, P = TARGET) {
  if (!panel && !fleet) return null;
  if (!panel) return fleet;
  if (!fleet) return panel;
  if (P && P.panelFirst && fleet.kind === 'group' && fleet.inside) return panel;
  return panel.dist <= fleet.dist ? panel : fleet;
}

// near: the hand's near target {kind, id} | null; ray: the hover hit (already through grabTarget's agent->group conversion)
export function gripOrder({ near = null, ray = null } = {}, P = TARGET) {
  const nk = near && near.kind;
  if (near && (nk === 'agent' || nk === 'project')) return { kind: nk, id: near.id, via: 'near' };
  if (near && nk === 'panel') return { kind: 'panel', id: near.id, via: 'near' };
  if (P && P.panelFirst && ray && PANEL.has(ray.kind))
    return { kind: 'panel', id: ray.panel || ray.id, via: 'ray' };
  if (near && nk) return { kind: nk, id: near.id, via: 'near' };
  if (ray && RAY_KINDS.has(ray.kind)) {
    if (ray.kind === 'button') return { kind: 'panel', id: ray.panel || ray.id, via: 'ray' };
    return { kind: ray.kind, id: ray.id, via: 'ray' };
  }
  return null;
}
