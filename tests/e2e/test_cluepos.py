"""Debug > Tools > Clue positions (sliders that save per device, live clues, all shown) and the
line a session logs about the gamepads it sees."""

import pytest

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    plugin_env,
    room_app,
)
from e2e.test_input import with_room
from e2e.xrapp import log, open_tools, press

pytestmark = pytest.mark.e2e


def has_button(app, bid):
    app.until(
        f"window.__xr.panelSpec('xr-debug').buttons.some(b => b.id === '{bid}')", timeout=10000
    )


def test_the_session_logs_the_gamepads_it_can_see(room_app):
    with_room(room_app)
    lines = log(room_app.page)
    assert any(
        "gamepads" in x and "navigator.getGamepads:" in x and "input sources:" in x for x in lines
    ), lines[-20:]


def test_clue_position_sliders_save_per_device_and_move_the_clues(room_app):
    app, page = room_app, room_app.page
    with_room(app)
    page.evaluate("() => window.__xr.rooms.press('room', 'close')")
    open_tools(app)
    press(page, "xr-debug", "cp-open")
    has_button(app, "cp-show")
    ids = page.evaluate("window.__xr.panelSpec('xr-debug').buttons.map(b => b.id)")
    # the hand and control pickers, the trigger of the left hand first, its x slider with a bar
    assert "t:cp.left.trig.x:bar" in ids and "cp-ctl-dpad" in ids, ids
    # all clues are shown while the page is open: every control of both hands, unbound ones say so
    app.until("window.__xr.clues().length === 18")
    texts = {c["logical"]: c["text"] for c in page.evaluate("window.__xr.clues()")}
    assert texts["L.TRIG"] == "(unbound)", texts
    # a step button changes the value through the ordinary Tuning path (clamped, saved per device)
    for _ in range(3):
        press(page, "xr-debug", "t:cp.left.trig.x:inc")
    values = page.evaluate("window.__xr.tuning().values")
    assert values.get("cp.left.trig.x", 0) > 0, values
    assert page.evaluate("window.__xr.tunedTable('cp.left.trig.x')") == values["cp.left.trig.x"]
    # after the change every clue still has a finite leader line that three.js never culls
    clues = page.evaluate("window.__xr.clues()")
    assert len(clues) == 18
    for c in clues:
        line = c["line"]
        assert line is not None and len(line) == 6, c
        assert all(isinstance(v, (int, float)) for v in line), c
        assert c["culled"] is False, c
        if c["visible"]:
            assert (
                sum((x - y) ** 2 for x, y in zip(line[:3], line[3:], strict=True)) ** 0.5 > 0.01
            ), c
    assert {c["hand"] for c in clues} == {"left", "right"}
    # a cluster: the D-pad's spread and turn sliders exist on their groups
    press(page, "xr-debug", "cp-ctl-dpad")
    press(page, "xr-debug", "cp-grp-s")
    has_button(app, "t:cp.left.dpad.s:bar")
    press(page, "xr-debug", "cp-grp-r")
    has_button(app, "t:cp.left.dpad.rz:bar")
    # Reset all drops every cp value; leaving the page stops forcing the clues
    press(page, "xr-debug", "cp-resetall")
    app.until("!Object.keys(window.__xr.tuning().values).some(k => k.startsWith('cp.'))")
    press(page, "xr-debug", "cp-back")
    app.until("window.__xr.clues().length === 0")
