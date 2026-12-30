// the id table of the menu and the Debug family: every id the panels drew before is still drawn (`kept`) or still
// dispatches (`retired`: the press functions accept it with its old meaning), and the table lists
// what is new. The retired pure ones are checked here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ID_TABLE, roomPromptSpec, exitSpec } from '../../src/orberad_xr/static/menu/fit.js';
import { menuSpec } from '../../src/orberad_xr/static/menu/menu.js';
import { debugSpec } from '../../src/orberad_xr/static/menu/debug.js';
import { tuneSpec, topicsPage, tunePress } from '../../src/orberad_xr/static/menu/tuning.js';
import { SHOTS_CFG, setsPage } from '../../src/orberad_xr/static/menu/movesets.js';
import { TUNE } from '../../src/orberad_xr/static/tuning/tune.js';
import { measure } from './fitkit.mjs';

const ids = (spec) => spec.buttons.map((b) => b.id);
const mk = (i) => ({ id: 'm' + i, name: 'moveset ' + i, attach: true, dur: 1000, n: 5 });

test('ID_TABLE: every kept id of the menu, Debug, Tuning, Movesets and Screenshots is drawn in some state', () => {
  const T = ID_TABLE;
  const menu = new Set([
    ...ids(menuSpec({ mode: 'ar', room: { label: 'Room  ·  no room  ›' } }, measure)),
    ...ids(menuSpec({ mode: 'ar', help: true }, measure)),
  ]);
  for (const id of T['xr-menu'].kept) assert.ok(menu.has(id), 'menu ' + id);
  for (const id of T['xr-menu'].added.filter((x) => x !== 'help-back'))
    assert.ok(menu.has(id), 'menu (new) ' + id);
  const dbg = new Set(
    ids(debugSpec({ info: {}, all: ['x'], rec: { active: true, elapsed: 1, count: 1 } }, measure)),
  );
  for (const id of [...T['xr-debug'].kept, ...T['xr-debug'].added])
    assert.ok(dbg.has(id), 'debug ' + id);
  const t = tuneSpec('Alyx pull', { 'alyx.coneDeg': 40 }, 0, measure),
    tun = new Set(ids(t.spec));
  for (const id of [...T['xr-tuning'].kept, 'log', 'sets', 'shots'])
    assert.ok(tun.has(id), 'tuning ' + id);
  for (const k of t.keys)
    for (const part of [...T['xr-tuning'].perKey, 'bar'])
      assert.ok(tun.has(`t:${k}:${part}`), k + part);
  assert.ok(ids(topicsPage({}, 0, {}, measure).spec).includes('topic-0'));
  for (const [pid, cfg] of [
    ['xr-movesets', undefined],
    ['xr-shots', SHOTS_CFG],
  ]) {
    const r = setsPage({ all: Array.from({ length: 12 }, (_, i) => mk(i)), page: 0 }, cfg, measure),
      got = new Set(ids(r.spec));
    for (const id of [...T[pid].kept, ...T[pid].paged, ...T[pid].added])
      assert.ok(got.has(id), pid + ' ' + id);
    for (const pre of T[pid].perItem)
      assert.ok(
        [...got].some((x) => x.startsWith(pre)),
        pid + ' ' + pre,
      );
  }
  const rp = ids(roomPromptSpec({ state: 'unaligned', prompt: 'Room X is not aligned.' }, measure));
  for (const id of T['xr-room-prompt'].kept) assert.ok(rp.includes(id), id);
  assert.deepEqual(ids({ buttons: exitSpec().buttons }), T['xr-exit'].kept);
});

test('ID_TABLE: the retired tuning ids still map to the same values / navigation as before', () => {
  const k = 'phys.forceAmp';
  assert.equal(tunePress(`t:${k}:seg:9`, {}).values[k], TUNE[k].max);
  assert.equal(tunePress(`t:${k}:seg:0`, {}).values[k], TUNE[k].min);
  for (const nav of ['prev', 'next', 'resetAll', 'copy', 'close'])
    assert.deepEqual(tunePress(nav, {}), { nav });
  assert.deepEqual(ID_TABLE['xr-menu'].retired, ['aim', 'glass', 'wrist']);
});
