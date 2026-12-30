"""The room's pages with the real fonts: the in-browser layout audit is empty for each of them.
`XR_DESIGN_OUT=DIR` dumps the canvases; `XR_GOLDENS=1` also compares them with a local baseline."""

import os

import pytest

from e2e import xrdesign
from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    W_POINTS,
    create_room,
    do_calibrate,
    enter_ar,
    install_mock,
    open_start,
    plugin_env,
    room_app,
    room_press,
    touch,
    wait_wizard,
)

pytestmark = pytest.mark.e2e


def check(app, pid, name):
    page = app.page
    page.wait_for_timeout(400)  # the page is redrawn by the frame loop, which gives no signal
    out = os.environ.get("XR_DESIGN_OUT")
    if out:
        xrdesign.dump_panel(page, pid, out, name)
    problems = xrdesign.audit(page, pid)
    assert problems == [], f"{name}: {problems}"
    xrdesign.golden(page, pid, name)


def press(app, page_name, button):
    room_press(app, button, page_name)
    app.page.wait_for_timeout(250)


def open_room_page(app):
    app.page.evaluate("window.__xr.press('xr-menu', 'page-room')")


def test_the_no_room_page_fits(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    enter_ar(room_app, expect_rooms=False)
    open_room_page(room_app)
    room_app.until("(() => { const n = window.__xr.noRoom(); return !!n && n.open; })()")
    check(room_app, "xr-noroom", "room-noroom")


@pytest.mark.timeout(300)
def test_the_room_page_and_the_wizard_fit(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    create_room(room_app, "The greenhouse behind the tool shed")
    enter_ar(room_app)
    # (the hint panel needs a calibrated room that is not aligned yet: tests/js/fit-room.test.mjs)
    open_room_page(room_app)
    room_app.until("window.__xr.rooms.page() === 'room'")
    check(room_app, "xr-room", "room-uncalibrated")
    press(room_app, "room", "room-align")
    wait_wizard(room_app, "create")
    check(room_app, "xr-room", "room-wizard-create")
    for i, point in enumerate(W_POINTS):
        touch(room_app, point)
        room_app.until(f"window.__xr.rooms.wizard().markers.length >= {i + 1}")
    check(room_app, "xr-room", "room-wizard-points")
    press(room_app, "room", "page-points")
    check(room_app, "xr-room", "room-points")
    press(room_app, "points", "pt-sel-1")
    check(room_app, "xr-room", "room-points-selected")
    press(room_app, "points", "pt-back")
    press(room_app, "room", "wiz-done")
    room_app.until("!window.__xr.rooms.wizard().active")
    check(room_app, "xr-room", "room-calibrated")
    press(room_app, "room", "room-hand")
    room_app.until("window.__xr.rooms.page() === 'hand'")
    check(room_app, "xr-room", "room-hand")
    press(room_app, "hand", "hand-cancel")
    press(room_app, "room", "page-room")
    press(room_app, "room", "page-objects")
    check(room_app, "xr-room", "room-objects")
    press(room_app, "objects", "page-test")
    check(room_app, "xr-room", "room-test")


def test_the_objects_and_test_pages_page_a_long_list(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app)
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    page = room_app.page
    kinds = ["cube", "axes", "ruler", "grid", "pillar", "pin"] * 2
    page.evaluate(
        "ks => ks.forEach((k, i) => window.__xr.rooms.place(k, [0.1 * i, 0.8, -0.5]))", kinds
    )
    room_app.until("window.__xr.rooms.objects().length === 12")
    open_room_page(room_app)
    press(room_app, "room", "page-objects")
    seen = set()
    for _ in range(8):
        buttons = page.evaluate("window.__xr.rooms.pageButtons()")
        seen |= {b["id"] for b in buttons if b["id"].startswith("obj-del-")}
        assert xrdesign.audit(page, "xr-room") == []
        if not any(b["id"] == "obj-next" and not b.get("disabled") for b in buttons):
            break
        press(room_app, "objects", "obj-next")
    assert len(seen) == 12, seen  # every object is reachable through the pager
    check(room_app, "xr-room", "room-objects-paged")
