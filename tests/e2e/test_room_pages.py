"""The room's panels and the sample kind, walked through in an emulated session, with pictures."""

import pytest
from agentctl_core.testing import web
from playwright.sync_api import expect

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    App,
    create_room,
    do_calibrate,
    enter_ar,
    fetch_room,
    install_mock,
    leave,
    open_start,
    plugin_env,
    room_app,
    room_press,
    wait_room,
    wait_wizard,
)

pytestmark = pytest.mark.e2e


def shot(app, shots, name):
    # a software GPU falls behind the mock's timer and a picture waits for all of it: pace the
    # frames by the compositor while it is taken
    app.page.evaluate("window.__xrmockPace = 'raf'")
    app.page.wait_for_timeout(700)
    app.page.screenshot(path=str(shots / f"{name}.png"), timeout=90_000)
    app.page.evaluate("window.__xrmockPace = 'timer'")


def pages(app, shots, prefix, names):
    for button, page in names:
        room_press(app, button)
        app.until(f"window.__xr.rooms.page() === '{page}'", timeout=4000)
        shot(app, shots, f"{prefix}-{page}")
        room_press(app, "page-room", page)


@pytest.mark.timeout(600)  # many pictures of a software GPU
def test_a_room_with_the_sample_kind_from_the_wizard_to_forgetting_it(room_app, shots):
    install_mock(room_app, rooms={"features": ["local-floor", "anchors"], "persist": True})
    open_start(room_app)
    p = room_app.page
    rid = create_room(room_app)
    shot(room_app, shots, "start-room")
    enter_ar(room_app)
    p.evaluate("window.__xr.press('xr-menu', 'page-room')")
    room_app.until("window.__xr.rooms.page() === 'room'", timeout=4000)
    p.evaluate("window.__xr.press('xr-menu', 'hide')")
    shot(room_app, shots, "room-new")
    wait_wizard(room_app, "create")
    shot(room_app, shots, "wizard-first")
    do_calibrate(room_app, rid, "create")
    room_press(room_app, "page-room", "room")
    shot(room_app, shots, "room-calibrated")
    # the check of the calibration
    wait_wizard(room_app, "check")
    shot(room_app, shots, "wizard-check")
    room_press(room_app, "wiz-cancel")
    pages(
        room_app,
        shots,
        "page",
        [("page-points", "points"), ("page-presets", "presets"), ("page-test", "test")],
    )
    # by hand, and back
    room_press(room_app, "room-hand")
    room_app.until("window.__xr.rooms.hand().active", timeout=4000)
    shot(room_app, shots, "page-hand")
    room_press(room_app, "hand-cancel", "hand")

    # the sample kind, and two debug shapes
    room_press(room_app, "page-objects")
    shot(room_app, shots, "page-objects-empty")
    p.evaluate(
        """() => {
          const r = window.__xr.rooms;
          r.place('plant', [0.5, 0.75, -1.0]);
          r.place('cube', [0.25, 1.0, -0.75]);
          r.place('pillar', [-0.25, 0.0, -1.0]);
        }"""
    )
    room = wait_room(room_app, rid, lambda r: len(r.get("objects") or []) == 3)
    plant = next(o for o in room["objects"] if o["kind"] == "plant")
    assert plant["ext"] == {"leaves": 3}
    drawn = [{"id": plant["id"], "shown": True}]
    assert p.evaluate("window.__plantsDrawn()") == drawn
    room_press(room_app, "page-room", "objects")
    room_press(room_app, "page-objects")
    shot(room_app, shots, "page-objects")

    # its mode: the band, a mode action, Back
    room_press(room_app, "page-room", "objects")
    assert "kind-plant" in [b["id"] for b in p.evaluate("window.__xr.rooms.pageButtons()")]
    room_press(room_app, "kind-plant")
    room_app.until("window.__xr.rooms.mode() === 'garden'", timeout=4000)
    shot(room_app, shots, "mode-garden")
    # the band is drawn by a kind's layer (the kit's bandSpec); a press of its action reaches it
    p.evaluate("window.__xr.press('xr-modeband', 'modeact-mist')")
    assert p.evaluate("window.__mist") == 1
    p.evaluate("window.__xr.rooms.back('right')")
    room_app.until("window.__xr.rooms.mode() === 'none'", timeout=4000)

    # leave, come back: the room is selected, its anchor places it, the objects are there
    leave(room_app)
    open_start(room_app)
    expect(p.get_by_test_id("xr-room-" + rid)).to_be_checked()
    enter_ar(room_app)
    room_app.until("window.__xr.rooms.status().code === 'anchored'", timeout=8000)
    assert sorted(o["kind"] for o in p.evaluate("window.__xr.rooms.objects()")) == [
        "cube",
        "pillar",
        "plant",
    ]
    assert p.evaluate("window.__plantsDrawn()") == drawn
    shot(room_app, shots, "room-again")
    # remove the plant, then forget the room
    room_press(room_app, "obj-del-" + plant["id"], "objects")
    wait_room(room_app, rid, lambda r: [o["kind"] for o in r["objects"]] == ["cube", "pillar"])
    assert p.evaluate("window.__plantsDrawn()") == []
    leave(room_app)
    open_start(room_app)
    p.once("dialog", lambda d: d.accept())
    p.get_by_test_id("xr-room-delete-" + rid).click()
    expect(p.get_by_test_id("xr-room-" + rid)).to_have_count(0)
    expect(p.get_by_test_id("xr-room-none")).to_be_visible()


def test_the_wizard_in_the_desktop_preview(room_app, shots):
    """The preview has no controllers: a point is marked from afar, along the mouse ray."""
    open_start(room_app)
    p = room_app.page
    rid = create_room(room_app)
    p.get_by_test_id("xr-preview").click()
    room_app.until("!!(window.__xr && window.__xr.ready && window.__xr.rooms)", timeout=15000)
    p.wait_for_timeout(1500)
    shot(room_app, shots, "preview-room")
    p.evaluate("window.__xr.press('xr-menu', 'page-room')")
    room_app.until("window.__xr.rooms.page() === 'room'", timeout=4000)
    shot(room_app, shots, "preview-room-page")
    wait_wizard(room_app, "create")
    shot(room_app, shots, "preview-wizard")
    # move the panel out of the way of the mouse ray, then mark from afar
    p.evaluate("window.__xr.press('xr-menu', 'hide')")
    room_press(room_app, "wiz-far")
    # a press marks once the ray has held still; the first one only tells the wizard which ray
    # both clear of the panel on the left, well over 0.5 m apart at 1 m
    for n, (x, y) in enumerate([(700, 650), (1220, 250)]):
        p.mouse.move(x, y)
        for _ in range(4):
            p.wait_for_timeout(1500)
            p.mouse.click(x, y)
            p.wait_for_timeout(500)
            if p.evaluate("window.__xr.rooms.wizard().count") > n:
                break
        assert p.evaluate("window.__xr.rooms.wizard().count") == n + 1
    room_press(room_app, "wiz-done")
    shot(room_app, shots, "preview-marked")
    room = wait_room(room_app, rid, lambda r: r.get("calib") and r.get("aligned"))
    assert len(room["calib"]["points"]) == 2


def test_a_room_is_still_there_after_the_server_restarts(plugin_env, open_page, shots):
    """A server without the fixture fleet: calibrate, place, stop it, start it again."""
    with web.ServerProcess(env=plugin_env) as first:
        app = App(open_page(first, "/x/xr/"), first)
        install_mock(app, rooms={"features": ["local-floor", "anchors"], "persist": True})
        open_start(app)
        rid = create_room(app)
        enter_ar(app)
        do_calibrate(app, rid, "create")
        app.page.evaluate("() => window.__xr.rooms.place('plant', [0.5, 0.75, -1.0])")
        before = wait_room(
            app, rid, lambda r: r.get("anchors") and len(r.get("objects") or []) == 1
        )
        leave(app)
        port = first.port
    with web.ServerProcess(env=plugin_env, port=port):
        open_start(app)
        expect(app.page.get_by_test_id("xr-room-" + rid)).to_be_checked()
        enter_ar(app)
        app.until("window.__xr.rooms.status().code === 'anchored'", timeout=8000)
        after = fetch_room(app, rid)
        assert after["calib"] == before["calib"] and after["objects"] == before["objects"]
        plant = after["objects"][0]["id"]
        assert app.page.evaluate("window.__plantsDrawn()") == [{"id": plant, "shown": True}]
        shot(app, shots, "after-restart")
