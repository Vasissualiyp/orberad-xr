"""Every window opened from the menu spawns where no other open window covers it, seen from the
head: the Room page and its pages, the sample mode with its own page, Debug and Tuning."""

import pytest

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    plugin_env,
    room_app,
    room_press,
)
from e2e.test_input import with_room
from e2e.test_modes import HOSTED, open_room_page, room_page

pytestmark = pytest.mark.e2e


def test_every_window_opened_from_the_menu_spawns_clear_of_the_open_ones(room_app):
    page = room_app.page
    page.context.add_init_script(HOSTED)
    with_room(room_app)
    page.evaluate("window.__xr.press('xr-menu', 'show')")

    def clear(what):
        assert page.evaluate("window.__xr.spawnOverlaps()") == [], what

    shown = [p["id"] for p in page.evaluate("window.__xr.panels()") if not p.get("hidden")]
    assert "xr-menu" in shown, shown
    open_room_page(room_app)
    room_app.until("!!window.__xr.panelPose('xr-room')", timeout=6000)
    clear("room page")
    open_room_page(room_app)  # opened again while shown: re-placed, checked again
    clear("room page reopened")
    room_press(room_app, "page-presets")
    room_app.until("window.__xr.rooms.page() === 'presets'", timeout=4000)
    page.wait_for_timeout(300)
    clear("a page of the Room panel")
    room_press(room_app, "page-room", "presets")
    room_app.until("window.__xr.rooms.page() === 'room'", timeout=4000)
    # the kind's mode, then the kind's own page hosted in the Room panel
    room_press(room_app, "kind-plant")
    room_app.until("window.__xr.rooms.mode() === 'garden'", timeout=10000)
    page.wait_for_timeout(400)
    clear("garden mode")
    open_room_page(room_app)
    room_press(room_app, "kind-plant")
    room_app.until("window.__xr.rooms.page() === 'hosted:plant'", timeout=6000)
    page.wait_for_timeout(400)
    assert room_page(room_app) == "hosted:plant"
    clear("the kind's page")
    page.evaluate("window.__xr.press('xr-menu', 'debug')")
    page.wait_for_timeout(300)
    clear("debug")
    page.evaluate("window.__xr.press('xr-debug', 'tuning')")
    room_app.until("window.__xr.tuning().open === true", timeout=3000)
    clear("tuning")
