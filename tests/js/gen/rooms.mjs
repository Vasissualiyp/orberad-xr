// Made-up rooms for the room tests. Every name and point is built here from a few round sizes; the
// tests derive what they expect from these.

export const markName = (i) => 'Mark ' + 'ABCDEFGH'[i];

// stored points as a room keeps them: named Mark A, Mark B, ... in order
export const named = (positions) => positions.map((pos, i) => ({ label: markName(i), pos }));

// four points over a floor: two along x, one behind the first stretch, one raised behind the second
export function bench({ span = 2.4, depth = 1.8, rise = 0.6 } = {}) {
  return named([
    [0, 0, 0],
    [span, 0, 0],
    [span / 4, 0, -depth],
    [span, rise, -depth - 0.6],
  ]);
}

// four points at different heights, for a full alignment
export const staggered = () =>
  named([
    [0, 0.9, 0],
    [2.6, 1.2, 0],
    [1.2, 0.2, -2.1],
    [3.4, 1.6, 1.2],
  ]);

// A badly conditioned room: the first two points are close across the floor (and far apart in
// height), the others are several metres from their midpoint. `far`: [distance, bearing deg, height].
export function weakRoom({
  across = 1.5,
  base = 0.5,
  rise = 1.2,
  far = [
    [4.8, 125, 3.0],
    [4.0, 80, 1.0],
  ],
} = {}) {
  const out = [
    [0, base, 0],
    [across, base + rise, 0],
  ];
  for (const [r, deg, y] of far) {
    const a = (deg * Math.PI) / 180;
    out.push([across / 2 + r * Math.cos(a), y, r * Math.sin(a)]);
  }
  return out;
}

// A well conditioned room: the first two points `across` apart over the floor, the others inside
// their span.
export function wideRoom({ across = 3.4 } = {}) {
  const at = (fx, y, z) => [across * fx, y, z];
  return [
    at(0, 0.9, 0),
    at(1, 1.0, 0.3),
    at(0.4, 0.1, 1.5),
    at(0.75, 1.5, -1.0),
    at(0.2, 2.0, -0.7),
    at(0.9, 0.5, 1.3),
  ];
}

// alignment presets: a wide default triangle and a close set on a desk-sized patch at `at`
export const wideSet = ({ x = 5, z = 4 } = {}) => [
  [0, 0, 0],
  [x, 0, 0],
  [0, 0, -z],
];

export const patch = (offsets, at = [2, 1, -2]) =>
  offsets.map(([dx, dz]) => [
    Math.round((at[0] + dx) * 100) / 100,
    at[1],
    Math.round((at[2] + dz) * 100) / 100,
  ]);
