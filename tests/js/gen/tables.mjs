// Writes fixtures/tables.mjs: made-up mode button tables for the tests (bindings, modeslegend). Run: node tests/js/gen/tables.mjs
import { writeFileSync } from 'node:fs';

// The tables of real modes come with their xr.modes items. Mode `a` binds press, hold and grip gestures of one button,
// `b` steps through objects, `c` opens a detail page.
const TABLES = {
  a: {
    'R.A:hold': 'talk',
    'R.B:press': 'level',
    'R.B:hold': 'recentre',
    'L.S1:press': 'undo',
    'L.S1:grip': 'redo',
    'L.S2:hold': 'lock',
    'L.S2:grip': 'snapOff',
    'L.STICK:press': 'menu',
    'R.STICK:hold': 'recentre',
  },
  b: {
    'R.A:press': 'toggle',
    'R.B:press': 'back',
    'R.B:hold': 'recentre',
    'L.S1:press': 'prev',
    'L.S2:press': 'next',
    'L.STICK:press': 'menu',
    'R.STICK:hold': 'recentre',
  },
  c: {
    'R.A:press': 'detail',
    'R.B:press': 'back',
    'R.B:hold': 'recentre',
    'L.STICK:press': 'menu',
    'R.STICK:hold': 'recentre',
  },
};

writeFileSync(
  new URL('../fixtures/tables.mjs', import.meta.url),
  `// Written by tests/js/gen/tables.mjs: made-up mode button tables.\nexport const SAMPLE_TABLES = ${JSON.stringify(TABLES, null, 2)};\n`,
);
