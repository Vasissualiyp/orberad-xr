#!/usr/bin/env python3
"""The glyph-width table for the node fit tests (tests/js/fixtures/xrglyphs.json).

Opens about:blank in Playwright's Chromium (`nix develop` of agentctl-core), measures every char of
the table with a 2D canvas in the exact `FONT.family` / `FONT.mono` stacks of ui/text.js and writes
the advance of each char at 100 px per weight.

Usage: python scripts/glyph_widths.py [OUT]
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = (
    Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "tests" / "js" / "fixtures" / "xrglyphs.json"
)
SANS_WEIGHTS = [500, 600, 650, 700, 800]
MONO_WEIGHTS = [500]
EXTRA = "…·›‹×−°✓★⇢—’◎○⚠●◉✕⏸▶"


def stacks():
    src = (ROOT / "src" / "actl_xr" / "static" / "ui" / "text.js").read_text(encoding="utf-8")
    fam = re.search(r"family:\s*'([^']+)'", src).group(1)
    mono = re.search(r"mono:\s*'([^']+)'", src).group(1)
    return fam, mono


def main():
    from playwright.sync_api import sync_playwright

    fam, mono = stacks()
    chars = [chr(c) for c in range(0x20, 0x7F)] + list(EXTRA)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        page.goto("about:blank")
        res = page.evaluate(
            """([chars, fams]) => {
              const ctx = document.createElement('canvas').getContext('2d');
              const out = {};
              for (const [name, stack, weights] of fams) {
                out[name] = {};
                for (const w of weights) {
                  ctx.font = `${w} 100px ${stack}`;
                  out[name][w] = {};
                  for (const ch of chars)
                    out[name][w][ch] = Math.round(ctx.measureText(ch).width * 1000) / 1000;
                }
              }
              return out;
            }""",
            [chars, [["sans", fam, SANS_WEIGHTS], ["mono", mono, MONO_WEIGHTS]]],
        )
        browser.close()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(res, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    OUT.write_text(text + "\n", encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
