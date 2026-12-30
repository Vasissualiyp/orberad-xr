"""Helpers of the design tests (no tests in here).

`dump_panel`  canvases of a panel -> PNG files (to look at)
`small_png`   the panel (static layer + the chat dock) downscaled to `width`, greyscale, as PNG
              bytes made in the page
`audit`       the in-browser layout audit of a panel (ui/panel.js `__xrPanelAudit`), with the real
              fonts: [] = good
`golden`      compares `small_png` with tests/e2e/golden/NAME.png (mean absolute difference <= 3/255
              and at most 1 % of the pixels off by more than 40/255). The text is drawn with the
              machine's fonts, so the pictures are a local baseline, not part of the repository:
              nothing is compared unless XR_GOLDENS=1; then a missing picture is written,
              and XR_GOLDEN_UPDATE=1 writes every one again
"""

import base64
import json
import os
import tempfile
from pathlib import Path

GOLDEN_DIR = Path(__file__).resolve().parent / "golden"
MEAN_TOL = 3.0  # of 255
PIXEL_TOL = 40  # of 255
PIXEL_FRAC = 0.01

_SMALL_JS = """([pid, width]) => {
  const cs = window.__xr.panelCanvases(pid).filter(c => c.width > 0);
  if (!cs.length) return null;
  const main = cs[0];
  const k = width / main.width;
  const out = document.createElement('canvas');
  out.width = width; out.height = Math.max(1, Math.round(main.height * k));
  const x = out.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#000'; x.fillRect(0, 0, out.width, out.height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(main, 0, 0, out.width, out.height);
  // the chat's dock layer sits at the bottom of the panel (same width, shorter)
  for (const c of cs.slice(1)) {
    const low = c.height < main.height * 0.5 && c.height >= main.height * 0.15;
    if (c.width === main.width && low) {
      const h = Math.round(c.height * k);
      x.drawImage(c, 0, out.height - h, out.width, h);
      break;
    }
  }
  const img = x.getImageData(0, 0, out.width, out.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = g; d[i + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return out.toDataURL('image/png');
}"""

_DIFF_JS = """async ([a, b]) => {
  const load = u => new Promise((res, rej) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u;
  });
  const [ia, ib] = await Promise.all([load(a), load(b)]);
  if (ia.width !== ib.width || ia.height !== ib.height)
    return { size: [ia.width, ia.height, ib.width, ib.height] };
  const px = i => {
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0);
    return x.getImageData(0, 0, i.width, i.height).data;
  };
  const da = px(ia), db = px(ib);
  let sum = 0, off = 0; const n = da.length / 4;
  for (let i = 0; i < da.length; i += 4) {
    const d = Math.abs(da[i] - db[i]); sum += d; if (d > PIXEL_TOL) off++;
  }
  return { mean: sum / n, frac: off / n };
}""".replace("PIXEL_TOL", str(PIXEL_TOL))


def dump_panel(page, pid, out_dir, name):
    """Writes every canvas of the panel as `<out_dir>/<name>-cN-WxH.png`; returns the paths."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    urls = page.evaluate(
        "id => window.__xr.panelCanvases(id).filter(c => c.width > 0)"
        ".map(c => [c.width, c.height, c.toDataURL('image/png')])",
        pid,
    )
    paths = []
    for i, (w, h, u) in enumerate(urls or []):
        p = out / f"{name}-c{i}-{w}x{h}.png"
        p.write_bytes(base64.b64decode(u.split(",", 1)[1]))
        paths.append(p)
    return paths


def small_png(page, pid, width=512):
    """The panel downscaled to `width` px, greyscale, as PNG bytes (None without a canvas)."""
    url = page.evaluate(_SMALL_JS, [pid, width])
    return base64.b64decode(url.split(",", 1)[1]) if url else None


def audit(page, pid):
    """The layout problems of panel `pid` as ui/panel.js reports them ([] = good)."""
    return page.evaluate(
        "pid => { const f = globalThis.__xrPanelAudit; const m = f ? f() : null;"
        " return (m && m.get(pid)) || []; }",
        pid,
    )


def _uri(png):
    return "data:image/png;base64," + base64.b64encode(png).decode()


def golden(page, pid, name, width=512):
    """Compares the panel with tests/e2e/golden/NAME.png; a difference raises with both paths."""
    if os.environ.get("XR_GOLDENS") != "1":
        return None
    png = small_png(page, pid, width)
    assert png, f"panel {pid} has no canvas"
    path = GOLDEN_DIR / f"{name}.png"
    if os.environ.get("XR_GOLDEN_UPDATE") == "1" or not path.exists():
        GOLDEN_DIR.mkdir(parents=True, exist_ok=True)
        path.write_bytes(png)
        return None
    res = page.evaluate(_DIFF_JS, [_uri(path.read_bytes()), _uri(png)])
    if "size" in res:
        got = Path(os.environ.get("XR_GOLDEN_OUT") or tempfile.gettempdir()) / f"{name}.actual.png"
        got.write_bytes(png)
        raise AssertionError(
            f"golden {name}: size differs {res['size']} (golden {path}, actual {got})"
        )
    if res["mean"] > MEAN_TOL or res["frac"] > PIXEL_FRAC:
        got = Path(os.environ.get("XR_GOLDEN_OUT") or tempfile.gettempdir()) / f"{name}.actual.png"
        got.write_bytes(png)
        raise AssertionError(
            f"golden {name}: mean {res['mean']:.2f}/255, {res['frac'] * 100:.2f} % pixels off "
            f"(golden {path}, actual {got}); {json.dumps(res)}"
        )
    return res
