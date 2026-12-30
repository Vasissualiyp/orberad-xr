"""The menu and the Debug family in the desktop preview. Every id the panels drew before still
dispatches (kept and retired ones are pressed for real), the segmented rows / Glass bar / tabs /
topics work, the destructive buttons are two-press rings, and the new pages pass the layout audit.
`XR_DESIGN_OUT=DIR` dumps the canvases; `XR_GOLDENS=1` also compares them with a local baseline
(xrdesign.py)."""

import json
import os

import pytest

from e2e import xrdesign
from e2e.xrapp import on_tab, open_preview, press

pytestmark = pytest.mark.e2e


def glass(p):
    return p.evaluate("JSON.parse(localStorage.getItem('xr-prefs') || '{}').glass")


def spec_on(p, bid):
    return p.evaluate(
        "b => { const bt = window.__xr.menu().spec().buttons.find(x => x.id === b);"
        " return bt ? bt.on : null; }",
        bid,
    )


def has_panel(app, pid):
    app.until(f"[...globalThis.__xrPanelAudit().keys()].includes({json.dumps(pid)})")


def check(p, pid, name, golden=True):
    p.wait_for_timeout(500)
    out = os.environ.get("XR_DESIGN_OUT")
    if out:
        xrdesign.dump_panel(p, pid, out, name)
    assert xrdesign.audit(p, pid) == [], (pid, name, xrdesign.audit(p, pid))
    assert p.evaluate("id => window.__xr.layoutAudit(id)", pid) == []
    if golden:
        # its own prefix: test_design_menu.py has pictures of the same names
        xrdesign.golden(p, pid, "ux-" + name)


def test_menu_rows_choose_aim_and_wrist_directly_and_the_old_cycling_ids_still_cycle(xr_app):
    p = open_preview(xr_app)
    assert spec_on(p, "aim-ray") is True
    press(p, "xr-menu", "aim-alyx")
    p.wait_for_timeout(200)
    assert spec_on(p, "aim-alyx") is True and spec_on(p, "aim-ray") is False
    press(p, "xr-menu", "aim-gravity")
    p.wait_for_timeout(200)
    assert spec_on(p, "aim-gravity") is True
    press(p, "xr-menu", "aim")  # retired: cycles gravity -> alyx
    p.wait_for_timeout(200)
    assert spec_on(p, "aim-alyx") is True
    press(p, "xr-menu", "aim-ray")
    press(p, "xr-menu", "wrist-right")
    p.wait_for_timeout(200)
    assert spec_on(p, "wrist-right") is True
    press(p, "xr-menu", "wrist")  # retired: toggles back
    p.wait_for_timeout(200)
    assert spec_on(p, "wrist-left") is True
    press(p, "xr-menu", "glass")  # retired: cycles the preset up by 10 %
    p.wait_for_timeout(200)
    assert abs(glass(p) - 0.8) < 0.011
    press(p, "xr-menu", "glass-bar")  # a bare press has no position: nothing happens
    assert abs(glass(p) - 0.8) < 0.011


_BAR_RAY = """([b, f]) => {
  const m = window.__xr.menu(), bt = m.spec().buttons.find(x => x.id === b);
  const pad = Math.round(bt.h * 0.42), x0 = bt.x + Math.round(bt.w * 0.30) + pad,
    x1 = bt.x + bt.w - pad;
  const px = x0 + f * (x1 - x0), py = bt.y + bt.h / 2;
  const H = 1024 * 0.78 / 0.8;
  const lx = (px / 1024 - 0.5) * 0.8 , ly = (0.5 - py / H) * 0.78;
  const q = m.place.rot, p = m.place.pos;
  const rot = v => { const [qx, qy, qz, qw] = q;
    const t = [2 * (qy * v[2] - qz * v[1]), 2 * (qz * v[0] - qx * v[2]),
      2 * (qx * v[1] - qy * v[0])];
    return [v[0] + qw * t[0] + (qy * t[2] - qz * t[1]), v[1] + qw * t[1] + (qz * t[0] - qx * t[2]),
      v[2] + qw * t[2] + (qx * t[1] - qy * t[0])]; };
  const w = rot([lx, ly, 0]), n = rot([0, 0, 1]);
  const pt = [p[0] + w[0], p[1] + w[1], p[2] + w[2]];
  const origin = [pt[0] + n[0], pt[1] + n[1], pt[2] + n[2]];
  return { origin, dir: [-n[0], -n[1], -n[2]], point: pt };
}"""


def test_the_glass_bar_is_dragged_and_sets_the_glass_once_at_the_release(xr_app):
    p = open_preview(xr_app)
    g0 = glass(p)
    r0 = p.evaluate(_BAR_RAY, ["glass-bar", 0.2])
    hit = {
        "kind": "button",
        "id": "glass-bar",
        "panel": "xr-menu",
        "button": "glass-bar",
        "point": r0["point"],
        "dist": 1.0,
    }
    p.evaluate(
        "([h, r]) => { window.__xr.ev({ t: 'hover', hand: 'mouse', hit: h,"
        " ray: { origin: r.origin, dir: r.dir } });"
        " window.__xr.ev({ t: 'tdown', hand: 'mouse' }); }",
        [hit, r0],
    )
    for f in (0.4, 0.6, 0.9):
        r = p.evaluate(_BAR_RAY, ["glass-bar", f])
        p.evaluate(
            "r => window.__xr.ev({ t: 'hover', hand: 'mouse', hit: { kind: 'none' },"
            " ray: { origin: r.origin, dir: r.dir } })",
            r,
        )
        p.wait_for_timeout(90)
    assert glass(p) == g0, "nothing is set while dragging"
    assert (
        p.evaluate("window.__xr.menu().spec().buttons.find(b => b.id === 'glass-bar').valueText")
        == "90 %"
    )
    p.evaluate("window.__xr.ev({ t: 'tup', hand: 'mouse' })")
    p.wait_for_timeout(300)
    assert abs(glass(p) - 0.9) < 0.011


def test_help_opens_as_a_page_of_the_menu_and_goes_back(xr_app):
    p = open_preview(xr_app)
    press(p, "xr-menu", "help")
    p.wait_for_timeout(300)
    assert p.evaluate("window.__xr.menu().spec().buttons.some(b => b.id === 'help-back')")
    check(p, "xr-menu", "menu-help")
    press(p, "xr-menu", "help-back")
    p.wait_for_timeout(300)
    assert p.evaluate("window.__xr.menu().spec().buttons.some(b => b.id === 'recenter')")
    check(p, "xr-menu", "menu-ray")
    press(p, "xr-menu", "hide")
    assert p.evaluate("window.__xr.menu().hidden") is True


def one_window(app):
    assert (
        app.page.evaluate(
            "[...globalThis.__xrPanelAudit().keys()]"
            ".filter(k => /^xr-(tuning|movesets|shots)$/.test(k))"
        )
        == []
    )


def test_the_debug_tabs_swap_the_page_of_one_panel_and_every_id_dispatches(xr_app):
    """Log / Tuning / Sets / Shots are pages of the ONE Debug panel: a tab press swaps the page in
    place (same panel, same place), the old ids of the pages still dispatch while their tab is
    shown, Close on any page closes the panel."""
    p = open_preview(xr_app)
    press(p, "xr-menu", "debug")
    has_panel(xr_app, "xr-debug")
    check(p, "xr-debug", "debug", golden=False)
    pose0 = p.evaluate("window.__xr.panelPose('xr-debug')")
    press(p, "xr-debug", "tuning")
    on_tab(xr_app, "tuning")
    assert p.evaluate("window.__xr.tuning().open") is True
    press(p, "xr-debug", "sets")
    on_tab(xr_app, "sets")
    one_window(xr_app)
    press(p, "xr-debug", "other")  # the sibling tab keeps its old id
    on_tab(xr_app, "shots")
    assert (
        p.evaluate("window.__xr.tuning().open") is False
    )  # the Tuning page is detached, not a window left behind
    press(p, "xr-movesets", "log")  # an old id of a page not shown does nothing
    on_tab(xr_app, "shots")
    press(p, "xr-shots", "other")
    on_tab(xr_app, "sets")
    check(p, "xr-debug", "sets-movesets")
    press(p, "xr-movesets", "shots")
    on_tab(xr_app, "shots")
    check(p, "xr-debug", "sets-shots")
    press(p, "xr-shots", "tuning")
    on_tab(xr_app, "tuning")
    press(p, "xr-shots", "log")
    on_tab(xr_app, "tuning")
    press(p, "xr-tuning", "log")
    on_tab(xr_app, "log")
    assert p.evaluate("window.__xr.panelPose('xr-debug')")["pos"] == pose0["pos"]  # it never moved
    assert p.evaluate("window.__xr.debugTab().switches") == 7
    for b in ["mark", "up", "down", "bare", "shots", "log"]:
        press(p, "xr-debug", b)
    press(p, "xr-debug", "tuning")
    for b in ["next", "prev", "topics", "topics", "copy"]:
        press(p, "xr-tuning", b)
    on_tab(xr_app, "tuning")
    for b in ["log", "tuning", "sets", "shots"]:
        press(p, "xr-debug", b)
        on_tab(xr_app, b)
    press(p, "xr-debug", "close")
    assert (
        p.evaluate(
            "[...globalThis.__xrPanelAudit().keys()]"
            ".filter(k => /debug|tuning|movesets|shots/.test(k))"
        )
        == []
    )
    assert p.evaluate("window.__xr.debugTab()") is None


def test_tuning_bars_topics_and_the_reset_ring(xr_app):
    p = open_preview(xr_app)
    press(p, "xr-menu", "debug")
    press(p, "xr-debug", "tuning")
    xr_app.until("window.__xr.tuning().open === true", timeout=3000)
    press(p, "xr-tuning", "t:phys.forceAmp:set:2.83")
    v = p.evaluate("window.__xr.tuning().values")["phys.forceAmp"]
    assert v == 2.85, v
    press(p, "xr-tuning", "t:phys.forceAmp:seg:9")  # retired ten-segment ids keep working
    assert p.evaluate("window.__xr.tuning().values")["phys.forceAmp"] == 4
    press(p, "xr-tuning", "resetAll")  # first press arms
    assert p.evaluate("window.__xr.tuning().values")["phys.forceAmp"] == 4
    press(p, "xr-tuning", "t:phys.forceAmp:dec")  # another press disarms
    press(p, "xr-tuning", "resetAll")
    assert p.evaluate("window.__xr.tuning().values")["phys.forceAmp"] == 3.95
    press(p, "xr-tuning", "resetAll")  # second inside 3 s resets
    xr_app.until("Object.keys(window.__xr.tuning().values).length === 0", timeout=3000)
    press(p, "xr-tuning", "topics")
    p.wait_for_timeout(300)
    check(p, "xr-debug", "tuning-topics")
    press(p, "xr-tuning", "topic-5")
    p.wait_for_timeout(300)
    check(p, "xr-debug", "tuning-p05")
    press(p, "xr-tuning", "topics")
    press(p, "xr-tuning", "topic-0")
    p.wait_for_timeout(300)
    check(p, "xr-debug", "tuning-p00")
