"""The AR frame-rate work, without a headset: the bare baseline, the AR defaults (lite, render
scale, `layers` requested), no long frame gap when panels open (pre-upload, the upload gate), the
parts of the perf summary, and the scene's own panels (hover tag, hello label)."""

import json
import re

import pytest

from e2e import xrdesign
from e2e.roomkit import enter_ar, install_mock, open_start
from e2e.test_page import until
from e2e.xrapp import open_preview, press

pytestmark = pytest.mark.e2e


def _gaps(app):
    """The `frame gap N ms` lines of the debug log (newest last) as numbers."""
    lines = app.page.evaluate("window.__xr.log(200)")
    return [int(m.group(1)) for ln in lines for m in [re.search(r"frame gap (\d+) ms", ln)] if m]


def test_bare_scene_hides_the_fleet_and_the_menu(xr_app):
    p = open_preview(xr_app, "preview=1&bare=1")
    xr_app.until("window.__xr.stats().bare === true", timeout=8000)
    model = p.evaluate("window.__xr.model()")
    assert model["agents"], "the model is unchanged: bare only hides the drawing"
    p.wait_for_timeout(600)
    st = p.evaluate("window.__xr.stats()")
    assert st["bare"] is True
    assert st["drawCalls"] <= 6, st["drawCalls"]
    assert p.evaluate("window.__xr.model().agents.length") == len(model["agents"])


def test_bare_can_be_switched_on_and_off_and_restores_what_was_visible(xr_app):
    p = open_preview(xr_app)
    xr_app.until("window.__xr.stats().drawCalls > 6", timeout=20000)
    # the scene object is not exposed to the page: the preview URL is the switch, so reload bare and
    # compare
    open_preview(xr_app, "preview=1&bare=1")
    xr_app.until("window.__xr.stats().bare === true", timeout=8000)
    xr_app.until("window.__xr.stats().drawCalls <= 6", timeout=20000)
    open_preview(xr_app)
    xr_app.until("window.__xr.stats().drawCalls > 6", timeout=20000)
    assert p.evaluate("window.__xr.stats().bare") is False


def test_an_ar_session_starts_lite_at_scale_1_2_and_requests_layers(xr_app):
    install_mock(xr_app, xrmock={"ar": True})
    open_start(xr_app)
    enter_ar(xr_app, expect_rooms=False)
    p = xr_app.page
    calls = p.evaluate("window.__xrmockCalls")
    assert calls, "the mock recorded the session request"
    feats = [f for c in calls for f in (c["opts"].get("optionalFeatures") or [])]
    assert "layers" in feats, feats
    assert p.evaluate("window.__xr.stats().lite") is True
    log = "\n".join(p.evaluate("window.__xr.log(300)"))
    assert "lite mode on (ar default)" in log, log
    assert re.search(r"framebuffer scale 1\.2 ", log), log


def test_ar_lite_and_render_scale_follow_the_tuning_keys(xr_app):
    install_mock(xr_app, xrmock={"ar": True})
    open_start(xr_app)
    xr_app.page.evaluate(
        "localStorage.setItem('xr-tune',"
        " JSON.stringify({'raster.arLite': 0, 'raster.fbScaleAr': 1.6}))"
    )
    enter_ar(xr_app, expect_rooms=False)
    p = xr_app.page
    assert p.evaluate("window.__xr.stats().lite") is False
    log = "\n".join(p.evaluate("window.__xr.log(300)"))
    assert re.search(r"framebuffer scale 1\.6 ", log), log


@pytest.mark.timeout(400)
def test_opening_the_menu_and_a_chat_leaves_no_long_frame_gap(xr_app_full):
    """The watchdog's `frame gap N ms` is wall time, and SwiftShader on a shared machine freezes the
    whole browser for seconds at random, whatever the page does. Two things make the verdict
    independent of that:
    - the intent, stated in frames: opening the menu and a chat goes through the dedicated
      pre-upload step (`uploads.granted` grows) and the loop keeps drawing (a rAF counter);
    - the stall limit is judged only in a run whose own idle baseline was quiet (worst rAF gap of
      1.5 s with nothing opening below `calm_ms`): a frozen machine makes a run inconclusive, it
      is repeated on a fresh page (up to 5 times), while a real regression of the pre-upload step
      stalls the quiet runs too and fails them. No conclusive run at all fails, saying the machine
      was starved."""
    app = xr_app_full
    limit, calm_ms = 1500, 400  # the budget is 400 ms: only a stall far above it is a regression
    probe = """window.__fgaps = []; window.__fcount = 0; (function () {
        let last = performance.now();
        (function f(t) { window.__fcount++; window.__fgaps.push(Math.round(t - last)); last = t;
          requestAnimationFrame(f); })(last); })()"""
    runs = []
    for attempt in range(5):
        if attempt:
            app.page.set_default_navigation_timeout(60000)
            app.page.goto("about:blank")  # a busy software-GL page is left first, then loaded fresh
        p = open_preview(app)
        p.evaluate(probe)
        p.wait_for_timeout(1500)
        idle_worst = p.evaluate("Math.max(...window.__fgaps.slice(1))")
        before = len(_gaps(app))
        up0 = p.evaluate("window.__xr.stats().uploads")
        press(p, "xr-menu", "debug")
        p.wait_for_timeout(300)
        press(p, "xr-debug", "close")
        aid = p.evaluate("window.__xr.model().agents[0].id")
        xy = p.evaluate("id => window.__xr.screenOf(id)", aid)
        p.mouse.click(xy["x"], xy["y"])
        app.until("window.__xr.panels().some(p => p.kind === 'chat')", timeout=15000)
        f0 = p.evaluate("window.__fcount")
        p.wait_for_timeout(3000)
        new = _gaps(app)[before:]
        up = p.evaluate("window.__xr.stats().uploads")
        frames = p.evaluate("window.__fcount") - f0
        runs.append({"idle_worst": idle_worst, "gaps": new, "frames": frames})
        # the panels went through the upload step and the loop kept drawing afterwards
        assert up["granted"] > up0["granted"], (up0, up)
        assert frames > 0, runs
        if idle_worst > calm_ms:
            continue  # inconclusive: the machine froze without our help
        assert not [g for g in new if g > limit], runs
        return
    pytest.fail(f"no run with a calm baseline: the machine was starved {runs}")


def test_four_chats_opened_in_one_frame_defer_uploads_and_all_get_drawn(xr_app_full):
    app = xr_app_full
    p = open_preview(app)
    p.wait_for_timeout(1500)  # the spheres come to rest
    base = p.evaluate("window.__xr.stats().uploads")
    # a click on each agent in turn that the mouse ray reaches (not one behind a chat that has
    # just opened), all in the same task, until four chats are open
    opened = p.evaluate(
        """() => {
          const cv = document.getElementById('xr-canvas');
          const chats = () => window.__xr.panels().filter(p => p.kind === 'chat').length;
          for (const a of window.__xr.model().agents) {
            if (chats() >= 4) break;
            const xy = window.__xr.screenOf(a.id);
            if (!xy) continue;
            const at = { clientX: xy.x, clientY: xy.y, button: 0, bubbles: true };
            cv.dispatchEvent(new MouseEvent('mousemove', at));
            const h = window.__xr.hover().mouse;
            if (h && h.kind === 'agent' && h.id === a.id) {
              cv.dispatchEvent(new MouseEvent('click', at));
            }
          }
          return chats();
        }"""
    )
    assert opened >= 2, opened
    p.wait_for_timeout(1000)
    up = p.evaluate("window.__xr.stats().uploads")
    assert up["granted"] > base["granted"]
    assert up["deferred"] > base["deferred"], (base, up)
    # every chat is drawn: each chat panel has painted its static layer
    chats = p.evaluate("window.__xr.panels().filter(p => p.kind === 'chat').map(p => p.id)")
    assert len(chats) >= 2
    for pid in chats:
        assert p.evaluate("id => (window.__xr.panelCanvases(id) || []).some(c => c.width > 0)", pid)


def test_the_perf_summary_carries_upload_gpu_and_layers(xr_app):
    p = open_preview(xr_app)
    xr_app.until("!!(window.__xr.stats().perf)", timeout=15000)
    perf = p.evaluate("window.__xr.stats().perf")
    assert "upload" in perf and "deferredPerS" in perf and "gpu" in perf
    assert perf["gpu"] is None or perf["gpu"] >= 0
    lay = perf["layers"]
    assert lay is None or set(lay) == {"fleet", "panels", "room"}
    if lay:
        assert lay["fleet"]["meshes"] > 0 and lay["room"] is None
    json.dumps(perf)


# ---- the scene-owned panels (hover tag, hello label): the audit in the browser -----------------


def _scene_canvases(page):
    """The hover tag and the hello label belong to the scene, not the controller: route
    panelCanvases to the boot hook for them."""
    page.evaluate(
        "(() => { const o = window.__xr && window.__xr.panelCanvases; "
        "if (!o) { window.__xr = window.__xr || {}; } "
        "window.__xr.panelCanvases = id => { const r = o ? o(id) : []; "
        "return r && r.length ? r : window.__xrboot.panelCanvases(id); }; })()"
    )


def test_the_hover_tag_is_audited(xr_app_full):
    app = xr_app_full
    p = open_preview(app)
    p.wait_for_timeout(1500)
    _scene_canvases(p)
    aid = p.evaluate("window.__xr.model().agents[0].id")
    xy = p.evaluate("id => window.__xr.screenOf(id)", aid)
    p.mouse.move(xy["x"] - 30, xy["y"] - 30)
    p.mouse.move(xy["x"], xy["y"])
    app.until("window.__xrboot.panelCanvases('xr-tag').length > 0", timeout=15000)
    p.wait_for_timeout(400)
    assert xrdesign.audit(p, "xr-tag") == []
    xrdesign.golden(p, "xr-tag", "tag-hover")


def test_the_hello_label_is_audited(xr_app):
    p = xr_app.page
    p.goto(xr_app.url + "/x/xr/?preview=1&hello=1")
    until(p, "!!(window.__xrboot && window.__xrboot.ready === true)")
    p.evaluate("window.__xr = window.__xr || {}")
    _scene_canvases(p)
    xr_app.until("window.__xrboot.panelCanvases('hello').length > 0", timeout=15000)
    p.wait_for_timeout(400)
    assert xrdesign.audit(p, "hello") == []
    xrdesign.golden(p, "hello", "hello-label")
