"""Room modes, with the sample kind and mode: the Leave mode button, Back with an armed placing,
an unaligned room, and a kind's page hosted in the Room panel."""

import pytest

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    create_room,
    enter_ar,
    fetch_room,
    install_mock,
    open_start,
    plugin_env,
    room_app,
    room_press,
)
from e2e.test_input import with_room
from e2e.xrapp import press

pytestmark = pytest.mark.e2e


def buttons(app):
    spec = app.page.evaluate("window.__xr.panelSpec('xr-room')")
    return {b["id"]: b for b in (spec or {}).get("buttons", [])}


def mode(app):
    return app.page.evaluate("window.__xr.rooms.mode()")


def room_page(app):
    return app.page.evaluate("window.__xr.rooms.page()")


def open_room_page(app):
    app.page.evaluate("window.__xr.rooms.openPage('room')")
    app.until("window.__xr.rooms.page() === 'room' && !!window.__xr.panelSpec('xr-room')")


def test_a_mode_keeps_the_room_panel_and_the_leave_mode_button_leaves_it(room_app):
    page = room_app.page
    with_room(room_app)
    open_room_page(room_app)
    ids = list(buttons(room_app))
    assert "room-more" not in ids
    assert "room-recal" in ids and "page-presets" in ids
    # the mode button: the Room panel stays on its Room page, the mode is on and the room's own
    # controls are disabled
    room_press(room_app, "kind-plant")
    room_app.until("window.__xr.rooms.mode() === 'garden'")
    assert room_page(room_app) == "room"
    assert page.evaluate("!!window.__xr.panelPose('xr-room')") is True
    on = buttons(room_app)
    assert on["room-align"]["disabled"] is True
    assert on["kind-plant"]["style"] == "sel"
    assert on["kind-plant"]["disabled"] is False
    assert on["room-mode-leave"]["disabled"] is False, "Leave mode is there while a mode is on"
    room_press(room_app, "room-mode-leave")
    room_app.until("window.__xr.rooms.mode() === 'none'")
    assert room_page(room_app) == "room"
    off = buttons(room_app)
    assert not off["room-align"].get("disabled")
    assert not off["kind-plant"].get("disabled")


def test_back_stops_an_armed_placing_first_and_then_leaves_the_mode(room_app):
    page = room_app.page
    with_room(room_app)
    open_room_page(room_app)
    room_press(room_app, "kind-plant")
    room_app.until("window.__xr.rooms.mode() === 'garden'")
    assert page.evaluate("window.__plant.apis[0].beginPlace('plant')") is True
    assert page.evaluate("window.__xr.rooms.placing()") == "plant"
    assert page.evaluate("window.__xr.rooms.back('right')") is True
    assert page.evaluate("window.__xr.rooms.placing()") is None
    assert mode(room_app) == "garden"
    assert page.evaluate("window.__xr.rooms.back('right')") is True
    assert mode(room_app) == "none"


def test_the_session_field_of_a_plugin_reaches_its_kind_and_starts_its_layer(room_app):
    """What the plugin's `xr.session_fields` item says on the server is `flags` for its kind only;
    `attach(flags)` then loads the layer in a room without any object of the kind."""
    page = room_app.page
    with_room(room_app)
    calls = "window.__plant.log.filter(c => c[0] === %r)"
    room_app.until(f"{calls % 'onServer'}.length > 0")
    assert page.evaluate(calls % "attach")[0] == ["attach", {"watering": True}]
    assert page.evaluate(calls % "onServer") == [["onServer", {"kind": "attach"}]]
    assert page.evaluate("window.__plant.apis.map(a => a.flags)") == [{"watering": True}]
    assert page.evaluate("window.__xr.rooms.objects()") == []


def test_the_slider_of_a_plugin_is_saved_and_reaches_its_own_table_again(room_app):
    """An `xr.tuning` table: the Tuning panel knows its row, the server takes the value within its
    range, and the next start of the page writes the saved value into the plugin's object."""
    page = room_app.page
    page.context.add_init_script("window.__plantTable = { leafCm: 5 };")
    page.goto(room_app.url + "/x/xr/?preview=1")
    room_app.until("!!(window.__xr && window.__xr.ready)")
    assert page.evaluate("window.__xr.tunedTable('plants.leafCm')") == 5
    press(page, "xr-menu", "debug")
    press(page, "xr-debug", "tuning")
    room_app.until("window.__xr.tuning().open === true")
    press(page, "xr-tuning", "t:plants.leafCm:set:7.5")
    assert page.evaluate("window.__plantTable.leafCm") == 7.5
    room_app.until("window.__xr.tuning().rev > 0")  # saved on the server
    page.evaluate("localStorage.removeItem('xr-tune')")
    page.goto(room_app.url + "/x/xr/?preview=1")
    room_app.until("!!(window.__xr && window.__xr.ready)")
    assert page.evaluate("window.__plantTable.leafCm") == 7.5
    assert page.evaluate("window.__xr.tuning().values") == {"plants.leafCm": 7.5}


def test_an_unaligned_room_lets_a_mode_look_but_refuses_every_write(room_app):
    page = room_app.page
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app)
    enter_ar(room_app)
    room_app.until("window.__xr.rooms.status().code === 'unaligned'")
    page.evaluate("window.__xr.rooms.setMode('garden')")
    room_app.until("window.__xr.rooms.mode() === 'garden' && window.__plant.apis.length > 0")
    saves = len(room_app.room_saves())
    assert page.evaluate("window.__plant.apis[0].beginPlace('plant')") is False
    assert page.evaluate("window.__xr.rooms.placing()") is None
    room_app.until("window.__xr.toastLog().some(t => String(t).includes('Align the room first'))")
    page.wait_for_timeout(1300)  # longer than the save's debounce
    assert len(room_app.room_saves()) == saves
    assert page.evaluate("window.__xr.rooms.objects()") == []
    assert not fetch_room(room_app, rid).get("objects")


# the layer's own page, hosted in the Room panel; the mode here closes nothing and reopens nothing
# by itself, so the kind's button has to
HOSTED = """
window.__plantMode = { keepMenu: false, reopenPage: false };
window.__plantPage = {
  id: 'plant',
  spec: () => ({ title: 'Plants', rows: ['two ferns'], buttons: [] }),
  press: () => true,
  hide: () => {},
};
"""


def test_one_press_on_another_modes_button_switches_straight_to_it(room_app):
    page = room_app.page
    # the first mode must not lock: a locking mode leaves only its own button active
    page.context.add_init_script("window.__shed = true; window.__plantMode = { locks: null };")
    with_room(room_app)
    open_room_page(room_app)
    room_press(room_app, "kind-plant")
    room_app.until("window.__xr.rooms.mode() === 'garden'")
    room_app.until("window.__xr.isolation().mode === 'garden'")
    open_room_page(room_app)
    room_press(room_app, "kind-shed")
    room_app.until("window.__xr.rooms.mode() === 'shed'")
    room_app.until("window.__xr.isolation().mode === 'shed'")


def test_a_hosted_page_keeps_the_mode_on_leaving_it_and_back_on_it_leaves_the_mode(
    room_app,
):
    page = room_app.page
    page.context.add_init_script(HOSTED)
    with_room(room_app)
    open_room_page(room_app)
    room_press(room_app, "kind-plant")
    room_app.until("window.__xr.rooms.mode() === 'garden'")
    open_room_page(room_app)
    room_press(room_app, "kind-plant")
    room_app.until("window.__xr.rooms.page() === 'hosted:plant'")
    room_press(room_app, "page-room")  # the page's own way back to the Room page
    room_app.until("window.__xr.rooms.page() === 'room'")
    assert mode(room_app) == "garden", "leaving the page does not leave the mode"
    room_press(room_app, "kind-plant")
    room_app.until("window.__xr.rooms.page() === 'hosted:plant'")
    assert mode(room_app) == "garden"
    assert page.evaluate("window.__xr.rooms.back('left')") is True
    room_app.until("window.__xr.rooms.mode() === 'none'")
