// the clue cluster is a true square; clue lines are always drawn, finite, never culled, for any clue position within range.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../src/orberad_xr/static/ctl/clues.js';
import * as P from '../../src/orberad_xr/static/input/cluepos.js';
import { TUNE, apply } from '../../src/orberad_xr/static/tuning/tune.js';

const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dot = (a, b, c) =>
  (a[0] - c[0]) * (b[0] - c[0]) + (a[1] - c[1]) * (b[1] - c[1]) + (a[2] - c[2]) * (b[2] - c[2]);

function squareCheck(A, B, X, Y, tol = 1e-5) {
  // A bottom-right, B top-right, X bottom-left, Y top-left: sides A-B, B-Y, Y-X, X-A
  const sides = [d(A, B), d(B, Y), d(Y, X), d(X, A)];
  for (const s of sides) assert.ok(Math.abs(s - sides[0]) < tol, 'equal sides ' + sides);
  assert.ok(Math.abs(d(A, Y) - d(B, X)) < tol, 'equal diagonals');
  assert.ok(Math.abs(dot(B, X, A)) < tol * 100, 'right angle at A');
  assert.ok(Math.abs(dot(Y, A, X)) < tol * 100, 'right angle at X');
  return sides[0];
}
const face = (prof, t) => ['R.A', 'R.B', 'R.X', 'R.Y'].map((l) => C.anchorFor(l, 'right', prof, t));

test('default face cluster is a square (both profiles): equal sides, equal diagonals, right angles', () => {
  for (const prof of ['oculus-touch', 'generic']) {
    const s = squareCheck(...face(prof, {}));
    assert.ok(s > 0.015 && s < 0.04, 'side ' + s);
  }
});
test('rotation and spread keep it a square (rigid turn, uniform scale), never a shear', () => {
  const base = squareCheck(...face('oculus-touch', {}));
  const t = {
    'cp.right.face.rx': 33,
    'cp.right.face.ry': -71,
    'cp.right.face.rz': 140,
    'cp.right.face.s': 1.7,
    'cp.right.face.cx': 0.02,
  };
  const s = squareCheck(...face('oculus-touch', t));
  assert.ok(Math.abs(s - 1.7 * base) < 1e-6, 'side scales by s');
});

// a minimal three.js stand-in: enough for createClues
function fakeTHREE() {
  class Obj {
    constructor() {
      this.children = [];
      this.parent = null;
      this.visible = true;
      this.frustumCulled = true;
      this.position = {
        set: (x, y, z) => {
          this.position.x = x;
          this.position.y = y;
          this.position.z = z;
        },
      };
      this.scale = { set() {} };
    }
    add(o) {
      this.children.push(o);
      o.parent = this;
    }
    remove(o) {
      this.children = this.children.filter((c) => c !== o);
      o.parent = null;
    }
  }
  class Group extends Obj {}
  class Sprite extends Obj {
    constructor(m) {
      super();
      this.material = m;
    }
  }
  class Line extends Obj {
    constructor(g, m) {
      super();
      this.geometry = g;
      this.material = m;
    }
  }
  class BufferGeometry {
    constructor() {
      this.attributes = {};
    }
    setAttribute(n, a) {
      this.attributes[n] = a;
    }
    dispose() {}
  }
  class BufferAttribute {
    constructor(a, n) {
      this.array = a;
      this.itemSize = n;
    }
  }
  const mat = class {
    constructor(o) {
      Object.assign(this, o);
    }
    dispose() {}
  };
  return {
    Group,
    Sprite,
    Line,
    BufferGeometry,
    BufferAttribute,
    SpriteMaterial: mat,
    LineBasicMaterial: mat,
    CanvasTexture: class {
      dispose() {}
    },
    SRGBColorSpace: 'srgb',
  };
}
function layer(list) {
  const THREE = fakeTHREE();
  const parent = new THREE.Group();
  const L = C.createClues({
    THREE,
    parent,
    profile: 'oculus-touch',
    now: (() => {
      let t = 0;
      return () => (t += 50);
    })(),
  });
  L.setForce(true);
  L.set(list);
  const lines = [];
  const walk = (o) => {
    for (const c of o.children) {
      if (c instanceof THREE.Line) lines.push(c);
      walk(c);
    }
  };
  walk(parent);
  return { L, lines };
}
const GRIPS = {
  left: { pos: [-0.2, 1.3, -0.4], rot: [0.1, 0.5, 0.2, 0.83] },
  right: { pos: [0.2, 1.3, -0.4], rot: [0, -0.3, 0.1, 0.95] },
};

test('every drawn clue has a finite, non-degenerate line and is never frustum-culled; for the slider extremes on both hands', () => {
  const extremes = [{}, {}, {}];
  for (const k of P.CP_KEYS) {
    const r = TUNE[k];
    extremes[1][k] = r.min;
    extremes[2][k] = r.max;
  }
  for (const tab of extremes) {
    apply(tab);
    const { L, lines } = layer(P.allClues([]));
    for (let i = 0; i < 12; i++) L.frame({ grips: GRIPS, head: { pos: [0, 1.6, 0], yaw: 0 } }); // the fade needs a few frames
    assert.equal(lines.length, 18);
    for (const ln of lines) {
      const a = ln.geometry.attributes.position.array;
      assert.ok(Array.from(a).every(Number.isFinite), 'finite');
      assert.ok(Math.hypot(a[0] - a[3], a[1] - a[4], a[2] - a[5]) > 0.01, 'a visible segment');
      assert.equal(ln.frustumCulled, false);
      assert.ok(ln.parent.visible, 'its group is visible');
      assert.ok(ln.material.opacity > 0.5);
    }
    assert.ok(
      L.stats().every((s) => s.visible),
      'every clue shown with Show all',
    );
    L.dispose();
  }
  apply({});
});
test('lines follow a cp change in place (no rebuild needed) for the left hand too', () => {
  apply({});
  const { L, lines } = layer(P.allClues([]));
  for (let i = 0; i < 12; i++) L.frame({ grips: GRIPS, head: { pos: [0, 1.6, 0], yaw: 0 } });
  const before = lines.map((l) => Array.from(l.geometry.attributes.position.array));
  apply({ 'cp.left.dpad.cx': 0.08, 'cp.left.dpad.s': 3, 'cp.left.trig.x': 0.08 });
  L.frame({ grips: GRIPS, head: { pos: [0, 1.6, 0], yaw: 0 } });
  const moved = lines.some((l, i) =>
    Array.from(l.geometry.attributes.position.array).some((v, k) => v !== before[i][k]),
  );
  assert.ok(moved, 'a cp change moves a line in place');
  for (const l of lines)
    assert.ok(Array.from(l.geometry.attributes.position.array).every(Number.isFinite));
  apply({});
});
test('clueGeom survives garbage', () => {
  const g = C.clueGeom([NaN, 1, 2], [0, 1], null, undefined);
  assert.ok(g.anchorWorld.every(Number.isFinite) && g.labelWorld.every(Number.isFinite));
  assert.ok(d(g.anchorWorld, g.labelWorld) > 0.01);
});
