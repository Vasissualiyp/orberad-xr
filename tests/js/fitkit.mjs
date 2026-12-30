// the helper of the fit tests. `measure` is the glyph-table measure (tests/js/fixtures/xrglyphs.json, made in the
// real Chromium by scripts/glyph_widths.py); `LONG` the worst-case strings every panel must survive; `checkCase(case)` -> problems[].
import fs from 'node:fs';
import path from 'node:path';
import { glyphMeasure } from '../../src/orberad_xr/static/ui/text.js';
import { withZoom } from '../../src/orberad_xr/static/ui/zoom.js';
import { fit } from '../../src/orberad_xr/static/ui/audit.js';
import * as T from '../../src/orberad_xr/static/ui/theme.js';

export const TABLE = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, 'fixtures/xrglyphs.json'), 'utf8'),
);
export const measure = glyphMeasure(TABLE, { safety: 1.04 });

export const LONG = {
  name: 'Wmwmwmwm-'.repeat(8).slice(0, 64),
  path: '/home/alice/' + 'very-long-directory-name/'.repeat(5),
  host: 'box1-workstation-long-name',
  option: 'No, and tell Claude what to do differently (esc)',
  sentence:
    'The quick brown fox jumps over the lazy dog while the agents wait for a permission answer, again and again, until it is done.'.slice(
      0,
      120,
    ),
};

// A case: { id, kind, w, h, spec: () => spec } (a spec case) or { id, kind, check: measure => problems[] } (an own-canvas painter).
// `{ zoom }` lays the case out at that panel zoom (builders read it from zoom.js withZoom; the layout space is LW / zoom wide).
export function checkCase(c, { zoom = 1 } = {}) {
  return withZoom(zoom, () => {
    if (typeof c.check === 'function') return c.check(measure) || [];
    const spec = typeof c.spec === 'function' ? c.spec() : c.spec;
    const g = T.geom(c.kind);
    const H =
      c.H || Math.round(T.LW * (c.h != null && c.w != null ? c.h / c.w : (0.75 * g.w) / g.w));
    return fit(spec, { H, kind: c.kind, measure });
  });
}
