// the pure ghost description (carried agent orb/octahedron, harness glyph, state ring; crystal). Node-tested.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ghostSpec } from '../../src/orberad_xr/static/scene/ghost.js';
import { auraOf, harnessCell, glyphCell } from '../../src/orberad_xr/static/scene/look.js';
import { D } from '../../src/orberad_xr/static/kernel/dims.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);

test('agent orb: radius, host colour, opacity, glyph size/z, ring radius/tube', () => {
  const r = 0.06;
  const s = ghostSpec('agent', {
    shape: 'orb',
    r,
    hostColour: '#ff8800',
    kind: 'claude',
    state: 'working',
  });
  assert.equal(s.shape, 'orb');
  close(s.r, r);
  assert.equal(s.colour, '#ff8800');
  assert.equal(s.opacity, 0.95);
  close(s.glyph.size, r * 1.3);
  close(s.glyph.z, r * 1.02);
  close(s.ring.r, r * 1.55);
  close(s.ring.tube, r * 0.06);
  assert.equal(s.glyph.cell, harnessCell('claude'));
  assert.equal(s.glyph.cell, 0);
  assert.equal(s.ring.colour, auraOf('working').tone);
  assert.equal(s.ring.colour, '#6aa8ff');
});

test('agent octahedron (master): 1.15 radius, glyph 1.1 and z 1.2, ring 1.55', () => {
  const r = 0.05;
  const s = ghostSpec('agent', {
    shape: 'octa',
    r,
    hostColour: '#123456',
    kind: 'codex',
    state: 'needs_permission',
  });
  assert.equal(s.shape, 'octa');
  close(s.r, r * 1.15);
  close(s.glyph.size, r * 1.1);
  close(s.glyph.z, r * 1.2);
  close(s.ring.r, r * 1.55);
  close(s.ring.tube, r * 0.06);
  assert.equal(s.glyph.cell, 2);
  assert.equal(s.ring.colour, auraOf('needs_permission').tone);
  assert.equal(s.ring.colour, '#ff6b7a');
});

test('glyph cell follows the harness: claude, opencode, codex, unknown / missing', () => {
  const at = (kind) =>
    ghostSpec('agent', { shape: 'orb', r: 0.05, kind, state: 'idle' }).glyph.cell;
  assert.equal(at('claude'), glyphCell('claude'));
  assert.equal(at('opencode'), glyphCell('opencode'));
  assert.equal(at('codex'), glyphCell('codex'));
  assert.equal(at('something-else'), glyphCell('unknown'));
  assert.equal(at(undefined), glyphCell('unknown'));
  assert.equal(at('unknown'), glyphCell('unknown'));
});

test('agent defaults: host colour #8b93a3, idle ring tone, missing state is idle', () => {
  const s = ghostSpec('agent', { shape: 'orb', r: 0.05 });
  assert.equal(s.colour, '#8b93a3');
  assert.equal(s.ring.colour, auraOf('idle').tone);
  assert.equal(ghostSpec('agent', { r: 0.05, state: 'nonsense' }).ring.colour, auraOf('idle').tone);
  assert.equal(ghostSpec('agent', { r: 0.05, state: 'done' }).ring.colour, auraOf('done').tone);
});

test('scale 2 doubles every length', () => {
  const item = { shape: 'orb', r: 0.05, hostColour: '#abcdef', kind: 'opencode', state: 'done' };
  const a = ghostSpec('agent', item, { scale: 1 });
  const b = ghostSpec('agent', item, { scale: 2 });
  close(b.r, a.r * 2);
  close(b.glyph.size, a.glyph.size * 2);
  close(b.glyph.z, a.glyph.z * 2);
  close(b.ring.r, a.ring.r * 2);
  close(b.ring.tube, a.ring.tube * 2);
  assert.equal(b.colour, a.colour);
  assert.equal(b.opacity, a.opacity);
  assert.equal(b.glyph.cell, a.glyph.cell);
  assert.equal(b.ring.colour, a.ring.colour);

  const o = { shape: 'octa', r: 0.05, kind: 'claude', state: 'idle' };
  const oa = ghostSpec('agent', o),
    ob = ghostSpec('agent', o, { scale: 2 });
  close(ob.r, oa.r * 2);
  close(ob.glyph.size, oa.glyph.size * 2);
  close(ob.glyph.z, oa.glyph.z * 2);

  const pa = ghostSpec('project', { colour: '#445566' }),
    pb = ghostSpec('project', { colour: '#445566' }, { scale: 2 });
  close(pb.r, pa.r * 2);
  assert.equal(pb.sy, pa.sy);
  assert.equal(pb.colour, pa.colour);
});

test('project crystal: D.crystalR, sy 1.45, colour and default colour, opacity', () => {
  const s = ghostSpec('project', { colour: '#336699' });
  assert.equal(s.shape, 'crystal');
  close(s.r, D.crystalR);
  assert.equal(s.sy, 1.45);
  assert.equal(s.colour, '#336699');
  assert.equal(s.opacity, 0.95);
  assert.equal(ghostSpec('project', {}).colour, '#9ecbff');
  assert.equal(ghostSpec('project').colour, '#9ecbff');
});

test('unknown kind -> null', () => {
  assert.equal(ghostSpec('group', {}), null);
  assert.equal(ghostSpec('panel', { id: 'x' }), null);
  assert.equal(ghostSpec('', {}), null);
  assert.equal(ghostSpec(undefined, {}), null);
});
