"""The Debug panel. One panel whose tabs are pages of it (no second window, no stale one); every
button of every page is hit by a ray right after a tab switch, also with the menu where the headset
puts it; the labels of the Sets / Shots cards are drawn; Send report from the headset, which the
server stores. `XR_DESIGN_OUT=DIR` writes every page's canvas there (look at them)."""

import os

import pytest
from agentctl_core.kernel.paths import Paths

from actl_xr import movesets, shots
from e2e import xrdesign
from e2e.xrapp import debug_family, enter_live, on_tab, open_preview, press

pytestmark = pytest.mark.e2e

# a ray from the eye through the centre of button `bid` of panel `pid`, through the real picker
# (local space)
RAY_JS = """([pid, bid]) => {
  const s = window.__xr.panelSpec(pid), pose = window.__xr.panelPose(pid);
  if (!s || !pose) return {err: 'no panel ' + pid};
  const b = s.buttons.find(x => x.id === bid);
  if (!b) return {err: 'no button ' + bid};
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const lx = (cx / s.W - 0.5) * s.w * s.scale, ly = (0.5 - cy / s.H) * s.h * s.scale;
  const [qx, qy, qz, qw] = pose.rot;
  const rot = v => {
    const t = [2 * (qy * v[2] - qz * v[1]), 2 * (qz * v[0] - qx * v[2]),
      2 * (qx * v[1] - qy * v[0])];
    return [v[0] + qw * t[0] + (qy * t[2] - qz * t[1]), v[1] + qw * t[1] + (qz * t[0] - qx * t[2]),
      v[2] + qw * t[2] + (qx * t[1] - qy * t[0])];
  };
  const w = rot([lx, ly, 0]);
  const pt = [pose.pos[0] + w[0], pose.pos[1] + w[1], pose.pos[2] + w[2]];
  const eye = window.__xr.headLocal().pos;
  const hit = window.__xr.pickAt(eye, [pt[0] - eye[0], pt[1] - eye[1], pt[2] - eye[2]]);
  return {kind: hit.kind, panel: hit.panel || hit.id, button: hit.button || null};
}"""

# the headset's menu spot (menuSpot in a headset: 14 deg, 0.95 m, 0.22 m below the eye), facing the
# eye
MENU_AT_HEADSET = """() => {
  const h = window.__xr.headLocal(), yaw = h.yaw + 14 * Math.PI / 180;
  const pos = [h.pos[0] - Math.sin(yaw) * 0.95, h.pos[1] - 0.22, h.pos[2] - Math.cos(yaw) * 0.95];
  window.__xr.menu().setPlace(
    { pos, rot: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], space: 'local-floor' });
}"""

# per card button: how far its label's brightest pixels are from the fill's (the median)
INK = """() => {
  const s = window.__xr.panelSpec('xr-debug');
  const c = window.__xr.panelCanvases('xr-debug')[0], g = c.getContext('2d'), k = c.width / s.W;
  return s.buttons.filter(b => /^(name|attach|discard):/.test(b.id)).map(b => {
    const d = g.getImageData(Math.round(b.x * k), Math.round(b.y * k),
      Math.max(1, Math.round(b.w * k)), Math.max(1, Math.round(b.h * k))).data;
    const lum = [];
    for (let i = 0; i < d.length; i += 4)
      lum.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    lum.sort((a, b) => a - b);
    const at = (f) => lum[Math.floor(lum.length * f)];
    return [b.id, Math.round(at(0.98) - at(0.5))];
  });
}"""


def live_buttons(page):
    spec = page.evaluate("window.__xr.panelSpec('xr-debug')")
    return [b["id"] for b in spec["buttons"] if not b["static"] and not b["disabled"]]


def dump(page, name):
    out = os.environ.get("XR_DESIGN_OUT")
    if out:
        page.wait_for_timeout(400)
        xrdesign.dump_panel(page, "xr-debug", out, "debugui-" + name)


def test_the_debug_tabs_are_pages_of_one_panel_and_every_button_takes_the_ray_at_once(xr_app):
    """With the menu where the headset puts it, Debug opens clear of it; every tab swap keeps the
    one panel (same id, place, mesh) and every live button of the new page is the ray's first hit
    straight away (nothing to move first)."""
    p = open_preview(xr_app)
    p.evaluate(MENU_AT_HEADSET)
    press(p, "xr-menu", "debug")
    on_tab(xr_app, "log")
    pose0 = p.evaluate("window.__xr.panelPose('xr-debug')")
    menu = p.evaluate("window.__xr.panelPose('xr-menu')")
    for tab in ["tuning", "sets", "shots", "log", "shots", "tuning", "log"]:
        press(p, "xr-debug", tab)
        on_tab(xr_app, tab)
        assert debug_family(p) == ["xr-debug"], debug_family(p)
        assert p.evaluate("window.__xr.panelPose('xr-debug')")["pos"] == pose0["pos"]
        p.wait_for_timeout(150)
        ids = live_buttons(p)
        assert "report" in ids and "close" in ids, ids
        bad = {}
        for b in ids:
            h = p.evaluate(RAY_JS, ["xr-debug", b])
            if not (
                h.get("kind") == "button" and h.get("panel") == "xr-debug" and h.get("button") == b
            ):
                bad[b] = h
        assert not bad, (tab, bad, menu, pose0)
        assert xrdesign.audit(p, "xr-debug") == [], (tab, xrdesign.audit(p, "xr-debug"))
        if tab != "log":
            dump(p, tab)
    assert p.evaluate("window.__xr.debugTab().switches") == 7
    # Close on any page closes the one panel
    press(p, "xr-debug", "sets")
    press(p, "xr-debug", "close")
    xr_app.until("window.__xr.debugTab() === null", timeout=3000)
    assert debug_family(p) == []


def test_the_old_spot_of_a_page_was_behind_the_headset_menu_and_a_new_panel_is_turned_clear_of_it(
    xr_app,
):
    """A panel opened behind the nearer menu gets no ray (the menu takes it). A new panel is turned
    clear (log line `spawn ID turned`)."""
    p = open_preview(xr_app)
    p.evaluate(MENU_AT_HEADSET)
    # put the Debug panel where Sets used to open (0 deg, 1.1 m) and aim at its Close: the menu,
    # nearer, takes the ray
    press(p, "xr-menu", "debug")
    on_tab(xr_app, "log")
    p.evaluate("""() => { const h = window.__xr.headLocal();
      window.__xr.placePanel('xr-debug', { pos: [h.pos[0], h.pos[1] - 0.1, h.pos[2] - 1.1],
        rot: [0, 0, 0, 1], space: 'local-floor' }); }""")
    hits = [p.evaluate(RAY_JS, ["xr-debug", b]) for b in live_buttons(p)]
    assert any(h.get("panel") == "xr-menu" for h in hits), hits
    # the spawn rule (registerPanel runs it on every new panel) turns it clear: every button is the
    # ray's again
    assert p.evaluate("window.__xr.respawn('xr-debug')") is True
    for b in live_buttons(p):
        h = p.evaluate(RAY_JS, ["xr-debug", b])
        assert h.get("panel") == "xr-debug" and h.get("button") == b, (b, h)
    log = p.evaluate("window.__xr.log(80)")
    assert any("spawn xr-debug turned" in line and "xr-menu" in line for line in log), log


@pytest.mark.timeout(400)
def test_the_sets_and_shots_cards_draw_their_button_labels_and_send_report_works(
    xr_app_full, plugin_env
):
    """A moveset and a screenshot; their cards' Name / Attach / Discard labels are painted (the
    label pixels differ from the button fill); Send report on the Debug panel posts the probe report
    with them and says so; the server has both; a failing report says why."""
    app = xr_app_full
    p = enter_live(app)
    press(p, "xr-menu", "debug")
    on_tab(app, "log")
    press(p, "xr-debug", "record")
    app.until("window.__xr.rec().active === true", timeout=3000)
    app.until("window.__xr.rec().count >= 5", timeout=30000)
    press(p, "xr-debug", "record")  # from any page: the transport is the Log page's
    on_tab(app, "sets")  # a stopped recording shows the Sets page of the same panel
    assert debug_family(p) == ["xr-debug"]
    press(p, "xr-debug", "tuning")
    # 512 px, at once: the software GL reads it in seconds
    press(p, "xr-tuning", "t:shot.size:seg:0")
    press(p, "xr-tuning", "t:shot.delay:seg:0")
    press(p, "xr-debug", "log")
    p.evaluate("window.__xr.shotToggle()")
    app.until("window.__xr.shot().sets.length === 1", timeout=150000)
    on_tab(app, "shots")
    for tab in ("sets", "shots"):
        press(p, "xr-debug", tab)
        on_tab(app, tab)
        p.wait_for_timeout(400)
        dump(p, tab + "-cards")
        assert xrdesign.audit(p, "xr-debug") == [], (tab, xrdesign.audit(p, "xr-debug"))
        # every card button: its label's pixels are not the fill's
        ink = p.evaluate(INK)
        assert ink and all(v >= 60 for _, v in ink), (tab, ink)
    # Send report from the header of the Shots page
    reports = [w for w in app.writes if w == ("POST", "/api/x/xr/probe")]
    press(p, "xr-debug", "report")
    app.until(
        "window.__xr.report().ok === true && window.__xr.report().busy === false", timeout=30000
    )
    assert [w for w in app.writes if w == ("POST", "/api/x/xr/probe")] == [
        *reports,
        ("POST", "/api/x/xr/probe"),
    ]
    assert "Report sent" in p.evaluate("window.__xr.toastLog()"), p.evaluate(
        "window.__xr.toastLog()"
    )
    app.until(
        "window.__xr.rec().sets.every(m => m.sent) && window.__xr.shot().sets.every(m => m.sent)",
        timeout=30000,
    )
    assert p.evaluate("window.__xr.report().text") == "1 moveset, 1 shot"
    root = Paths.from_env(plugin_env).plugin_state_dir / "xr"
    assert [m["name"] for m in movesets.movesets(root)] == ["moveset 1"]
    assert len(shots.shots(root)) == 1
    # the Log page's row shows the result; a failure says why
    press(p, "xr-debug", "log")
    on_tab(app, "log")
    state = p.evaluate("window.__xr.panelSpec('xr-debug')")
    assert any(b["id"] == "report-row" for b in state["buttons"])
    dump(p, "log-report")
    p.route(
        "**/api/x/xr/probe",
        lambda route: route.fulfill(
            status=500, content_type="application/json", body='{"error": "no space left"}'
        ),
    )
    p.console_watch.allow(r"status of 500")  # the refused fetch logs a console error on purpose
    press(p, "xr-debug", "report-row")
    app.until(
        "window.__xr.report().ok === false && window.__xr.report().busy === false", timeout=30000
    )
    assert p.evaluate("window.__xr.report().text") == "no space left"
    assert any(
        t.startswith("Report failed: no space left") for t in p.evaluate("window.__xr.toastLog()")
    )
    dump(p, "log-report-failed")


def test_the_tools_tab_is_the_fifth_page_of_the_same_debug_panel(xr_app):
    """The Tools tab swaps the page in place (same panel, same place, no second window)."""
    p = open_preview(xr_app)
    press(p, "xr-menu", "debug")
    on_tab(xr_app, "log")
    pose0 = p.evaluate("window.__xr.panelPose('xr-debug')")
    switches = p.evaluate("window.__xr.debugTab().switches")
    press(p, "xr-debug", "tools")
    on_tab(xr_app, "tools")
    assert debug_family(p) == ["xr-debug"]
    assert p.evaluate("window.__xr.panelPose('xr-debug')")["pos"] == pose0["pos"]
    assert p.evaluate("window.__xr.debugTab().switches") == switches + 1
    ids = [b["id"] for b in p.evaluate("window.__xr.panelSpec('xr-debug')")["buttons"]]
    for bid in (
        "hap-test-left",
        "hap-test-right",
        "hap-test-all",
        "bt-learn-back",
        "bt-learn-talk",
        "bt-learn-recentre",
        "bt-reset",
    ):
        assert bid in ids, (bid, ids)
    press(p, "xr-debug", "tools")  # its own tab stays
    on_tab(xr_app, "tools")
    press(p, "xr-debug", "log")
    on_tab(xr_app, "log")
    press(p, "xr-debug", "tools")
    on_tab(xr_app, "tools")
    press(p, "xr-debug", "close")
    xr_app.until("window.__xr.debugTab() === null", timeout=3000)
    assert debug_family(p) == []
