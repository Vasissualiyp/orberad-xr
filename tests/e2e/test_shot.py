"""A screenshot from inside a live session: the countdown, what is stored, Name, Attach and
Discard, and the report that posts it to the server."""

import pytest
from agentctl_core.kernel.paths import Paths
from playwright.sync_api import expect

from actl_xr import shots
from e2e.livekit import live, press_panel

pytestmark = pytest.mark.e2e

SHOT = "window.__xr.shot()"


@pytest.mark.timeout(600)  # the software renderer is slow to read a picture back
def test_a_screenshot_is_named_attached_discarded_and_posted_with_the_report(
    xr_app_full, plugin_env
):
    """Debug > Shot counts down, renders the scene once into an offscreen target (no change to the
    live view), stores "shot N" as a JPEG of at most 600 KB with metadata, with the log panels
    hidden in it; Name, Attach and Discard work; the attached one is posted to /api/x/xr/shot with
    the report and the server stores it."""
    xr_app = xr_app_full
    page = live(xr_app, menu=True)
    press_panel(page, "xr-menu", "debug")
    xr_app.until("window.__xr.panels().some(x => x.kind === 'debug')", timeout=3000)
    # a 1280 px target takes the software GL about 20 s: the smallest size (512) keeps this quick
    press_panel(page, "xr-debug", "tuning")
    xr_app.until("window.__xr.tuning().open === true", timeout=3000)
    press_panel(page, "xr-tuning", "t:shot.size:seg:0")
    assert page.evaluate("window.__xr.tuning().values")["shot.size"] == 512
    press_panel(page, "xr-debug", "log")  # back to the Log page of the same panel
    press_panel(page, "xr-debug", "shot")
    assert page.evaluate(f"{SHOT}.left") >= 1  # counting down (default 3 s)
    press_panel(page, "xr-debug", "shot")  # again = cancel
    assert page.evaluate(f"{SHOT}.left") == 0 and page.evaluate(f"{SHOT}.sets.length") == 0

    def take(count):
        page.evaluate("window.__xr.shotToggle()")
        try:
            xr_app.until(f"{SHOT}.sets.length === {count}", timeout=150000)
        except AssertionError as e:
            state = page.evaluate(f"[{SHOT}, window.__xr.log(12)]")
            raise AssertionError(str(state)) from e

    take(1)
    state = page.evaluate(SHOT)
    first = state["sets"][0]
    assert first["name"] == "shot 1" and first["attach"] is True, state
    assert state["panel"] is True and state["busy"] is False, state
    assert first["w"] == 512 and first["h"] == 512 and 1000 < first["bytes"] <= 600000, first
    meta = first["meta"]
    assert meta["passthrough"] is False and meta["mode"] == "vr" and meta["aim"] == "ray", meta
    assert len(meta["head"]["pos"]) == 3, meta
    assert "xr-debug" in meta["hidden"] and any(x["kind"] == "debug" for x in meta["panels"]), meta
    # the live view is restored: the debug panel is shown again (on its Shots page now)
    assert page.evaluate("window.__xr.panels().some(x => x.id === 'xr-debug' && x.tab === 'shots')")
    # decode what was stored: not one flat colour
    image = page.evaluate("id => window.__xr.shotImage(id)", first["id"])
    assert image["w"] == first["w"] and image["h"] == first["h"] and image["distinct"] > 8, image
    # two more; name one by voice, keep one back, discard one
    take(2)
    take(3)
    sets = page.evaluate(f"{SHOT}.sets")
    assert [x["name"] for x in sets] == ["shot 1", "shot 2", "shot 3"]
    page.evaluate("([id, t]) => window.__xr.shotVoice(id, t)", [sets[0]["id"], "two green spheres"])
    xr_app.until(f"{SHOT}.sets[0].name === 'two green spheres'", timeout=3000)
    press_panel(page, "xr-shots", "attach:" + sets[1]["id"])
    press_panel(page, "xr-shots", "discard:" + sets[2]["id"])  # a two-press ring
    press_panel(page, "xr-shots", "discard:" + sets[2]["id"])
    sets = page.evaluate(f"{SHOT}.sets")
    assert [(x["name"], x["attach"]) for x in sets] == [
        ("two green spheres", True),
        ("shot 2", False),
    ], sets
    assert page.evaluate("window.__xr.shotPending()") == [sets[0]["id"]]
    press_panel(page, "xr-menu", "exit")
    expect(page.get_by_test_id("xr-report")).to_be_visible(timeout=8000)

    def is_shot(request):
        return request.method == "POST" and request.url.endswith("/api/x/xr/shot")

    with page.expect_request(is_shot) as sent:
        page.get_by_test_id("xr-report").click()
    body = sent.value.post_data_json
    assert body["id"] == sets[0]["id"] and body["name"] == "two green spheres", body["name"]
    assert body["fmt"] == "jpeg" and len(body["image"]) > 1000
    root = Paths.from_env(plugin_env).plugin_state_dir / "xr"
    got = None
    for _ in range(50):
        got = shots.shot(root, "two green spheres")
        if got:
            break
        page.wait_for_timeout(100)
    assert got, str(shots.shots_dir(root))
    record, path = got
    assert record["meta"]["passthrough"] is False and record["ext"] == "jpg"
    assert path.read_bytes()[:3] == b"\xff\xd8\xff"
    assert shots.shot(root, "shot 2") is None
