// One target order for the ray and the grip: a panel on the ray beats a sphere at any distance;
// a near agent/project or near panel beats it; otherwise the nearer. Pure; node:test.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../src/orberad_xr/static/math/target.js';

const P1 = { panelFirst: 1 },
  P0 = { panelFirst: 0 };

test('gripOrder table over near x ray, panelFirst 1 and 0', () => {
  const nears = {
    none: null,
    agent: { kind: 'agent', id: 'a' },
    project: { kind: 'project', id: 'p' },
    panel: { kind: 'panel', id: 'ch0' },
    group: { kind: 'group', id: 'g' },
  };
  const rays = {
    none: null,
    panel3: { kind: 'panel', id: 'chat', dist: 3 },
    button: { kind: 'button', id: 'btn', panel: 'chat', dist: 4 },
    group: { kind: 'group', id: 'g', dist: 0.8 },
    agent: { kind: 'agent', id: 'a2', dist: 0.5 },
  };
  const nearRes = (k) => ({
    kind: nears[k].kind === 'panel' ? 'panel' : nears[k].kind,
    id: nears[k].id,
    via: 'near',
  });
  for (const [nk, near] of Object.entries(nears)) {
    for (const [rk, ray] of Object.entries(rays)) {
      for (const [tag, P] of [
        ['1', P1],
        ['0', P0],
      ]) {
        const want = (() => {
          if (nk === 'agent' || nk === 'project') return nearRes(nk);
          if (nk === 'panel') return nearRes(nk);
          if (P.panelFirst && (rk === 'panel3' || rk === 'button'))
            return { kind: 'panel', id: 'chat', via: 'ray' };
          if (nk === 'group') return nearRes(nk);
          if (rk === 'panel3') return { kind: 'panel', id: 'chat', via: 'ray' };
          if (rk === 'button') return { kind: 'panel', id: 'chat', via: 'ray' };
          if (rk === 'group') return { kind: 'group', id: 'g', via: 'ray' };
          if (rk === 'agent') return { kind: 'agent', id: 'a2', via: 'ray' };
          return null;
        })();
        assert.deepEqual(T.gripOrder({ near, ray }, P), want, `${nk} ${rk} panelFirst ${tag}`);
      }
    }
  }
  // concrete named rows
  assert.deepEqual(T.gripOrder({ near: null, ray: rays.panel3 }, P1), {
    kind: 'panel',
    id: 'chat',
    via: 'ray',
  });
  assert.deepEqual(T.gripOrder({ near: nears.group, ray: rays.panel3 }, P1), {
    kind: 'panel',
    id: 'chat',
    via: 'ray',
  });
  assert.deepEqual(T.gripOrder({ near: nears.group, ray: rays.panel3 }, P0), {
    kind: 'group',
    id: 'g',
    via: 'near',
  });
  assert.deepEqual(T.gripOrder({ near: nears.group, ray: rays.group }, P1), {
    kind: 'group',
    id: 'g',
    via: 'near',
  });
  assert.deepEqual(T.gripOrder({ near: nears.agent, ray: rays.panel3 }, P1), {
    kind: 'agent',
    id: 'a',
    via: 'near',
  });
  assert.deepEqual(T.gripOrder({ near: nears.agent, ray: rays.panel3 }, P0), {
    kind: 'agent',
    id: 'a',
    via: 'near',
  });
  // a ray button without a panel field uses its own id
  assert.deepEqual(T.gripOrder({ near: null, ray: { kind: 'button', id: 'b' } }, P1), {
    kind: 'panel',
    id: 'b',
    via: 'ray',
  });
});

test('rayOrder table over panel x fleet, panelFirst 1 and 0', () => {
  const panels = {
    none: null,
    p1: { kind: 'panel', id: 'chat', dist: 1 },
    p5: { kind: 'panel', id: 'chat', dist: 5 },
  };
  const fleets = {
    none: null,
    group: { kind: 'group', id: 'g', dist: 0.8 },
    groupInside: { kind: 'group', id: 'g', dist: 0.8, inside: true },
    group3: { kind: 'group', id: 'g', dist: 3 },
    agent05: { kind: 'agent', id: 'a', dist: 0.5 },
    agent2: { kind: 'agent', id: 'a', dist: 2 },
  };
  for (const [pk, panel] of Object.entries(panels)) {
    for (const [fk, fleet] of Object.entries(fleets)) {
      for (const [tag, P] of [
        ['1', P1],
        ['0', P0],
      ]) {
        let want;
        if (!panel && !fleet) want = null;
        else if (!panel) want = fleet;
        else if (!fleet) want = panel;
        else if (P.panelFirst && fleet.kind === 'group' && fleet.inside) want = panel;
        else want = panel.dist <= fleet.dist ? panel : fleet;
        assert.deepEqual(T.rayOrder({ panel, fleet }, P), want, `${pk} ${fk} panelFirst ${tag}`);
      }
    }
  }
  // concrete rows
  // the nearer hit on the ray wins whatever its kind; a sphere the ray starts inside is no hit in front
  assert.equal(
    T.rayOrder({ panel: panels.p1, fleet: fleets.group3 }, P1),
    panels.p1,
    'a chat in front of a sphere is the chat',
  );
  assert.equal(
    T.rayOrder({ panel: panels.p5, fleet: fleets.group }, P1),
    fleets.group,
    'a sphere in front of a chat is the sphere',
  );
  assert.equal(
    T.rayOrder({ panel: panels.p5, fleet: fleets.groupInside }, P1),
    panels.p5,
    'inside a sphere: the chat beyond its glass',
  );
  assert.equal(
    T.rayOrder({ panel: panels.p5, fleet: fleets.groupInside }, P0),
    fleets.groupInside,
    'the old order: the exit glass',
  );
  assert.equal(
    T.rayOrder({ panel: panels.p1, fleet: fleets.agent05 }, P1),
    fleets.agent05,
    'a nearer agent still wins',
  );
  assert.equal(T.rayOrder({ panel: panels.p1, fleet: fleets.agent2 }, P1), panels.p1);
  // a tie goes to the panel (as the old order)
  assert.equal(
    T.rayOrder(
      { panel: { kind: 'panel', id: 'chat', dist: 1 }, fleet: { kind: 'agent', id: 'a', dist: 1 } },
      P1,
    ).kind,
    'panel',
  );
  assert.equal(T.TARGET.panelFirst, 1);
});
