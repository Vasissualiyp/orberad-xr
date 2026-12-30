// the per-frame upload gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as U from '../../src/orberad_xr/static/ui/upload.js';

// NB: this file runs in its own process: the first test sees the gate before any frame() call
test('before the scene calls frame() the gate grants everything (nothing manages it yet)', () => {
  U.stats();
  for (let i = 0; i < 6; i++) assert.equal(U.request(9e6), true);
  assert.equal(U.stats().deferred, 0);
});

test('the first request of a frame is granted even when it is bigger than the budget; a second one is judged', () => {
  U.frame();
  assert.equal(U.request(50e6), true, 'a texture bigger than the budget goes, alone');
  assert.equal(U.request(10), false, 'budget gone');
  U.frame();
  assert.equal(U.request(10), true);
});

test('at most `count` textures and `mpx` megapixels per frame; frame() resets', () => {
  U.frame();
  U.stats();
  assert.equal(U.request(2e6), true);
  assert.equal(U.request(1e6), true);
  assert.equal(U.request(1), false, 'two textures: the count');
  U.frame();
  assert.equal(U.request(3e6), true);
  assert.equal(U.request(2e6), false, 'over 4 Mpx');
  U.frame();
  assert.equal(U.request(2e6), true);
  assert.equal(U.request(2e6), true, 'exactly at the budget');
  const s = U.stats();
  assert.equal(s.granted, 5);
  assert.equal(s.deferred, 2);
  assert.equal(s.px, 2e6 + 1e6 + 3e6 + 2e6 + 2e6);
});

test('stats() resets after reading; the budget is a mutable table (Tuning raster.uploadMpx)', () => {
  U.stats();
  U.frame();
  U.UPLOAD.mpx = 1;
  assert.equal(U.request(0.9e6), true);
  assert.equal(U.request(0.2e6), false);
  U.UPLOAD.mpx = 16;
  U.UPLOAD.count = 4;
  U.frame();
  for (let i = 0; i < 4; i++) assert.equal(U.request(3e6), true);
  assert.equal(U.request(1), false);
  U.UPLOAD.mpx = 4;
  U.UPLOAD.count = 2;
  assert.deepEqual(U.stats(), { granted: 5, deferred: 2, px: 0.9e6 + 12e6 });
  assert.deepEqual(U.stats(), { granted: 0, deferred: 0, px: 0 });
});
