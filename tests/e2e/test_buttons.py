"""The logical buttons: a mode's table drives the edge log and the floating clues, and Debug >
Tools' Teach walk stores which physical button is which."""

import pytest

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    plugin_env,
    room_app,
)
from e2e.test_input import with_room
from e2e.xrapp import log, on_tab, open_tools, pad, press

pytestmark = pytest.mark.e2e


# the sample mode's table also names Back and recentre; its labels only the water
LABELS = "window.__plantMode = { labels: { water: 'Water', back: 'back', recentre: 'recentre' } };"


def test_a_modes_table_drives_the_buttons_and_their_clues_and_the_agent_view_has_none(room_app):
    """In the sample mode, right 5 is Back (the mode's R.B:press) and the right controller's clues
    show the mode's words; outside a mode there are none."""
    page = room_app.page
    page.context.add_init_script(LABELS)
    with_room(room_app)
    press(page, "xr-room", "kind-plant")
    room_app.until("window.__xr.rooms.mode() === 'garden'")
    page.evaluate("() => window.__xr.rooms.press('room', 'close')")
    # the right controller in front-right of the head, the head turned to it: its clues fade in
    page.evaluate(
        """() => {
          const at = (x) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 1.5, -0.4, 1];
          window.__xrmockGrips = [at(0.12), at(0.15)];
          window.__xrmockPoses = [at(0.12), at(0.15)];
          window.__xrmockHeadYaw = -0.36;
        }"""
    )
    room_app.until("window.__xr.clues().some(c => c.logical === 'R.A' && c.visible)")
    room_app.until("window.__xr.clues().some(c => c.logical === 'R.B' && c.visible)")
    clues = {c["logical"]: c for c in page.evaluate("window.__xr.clues()")}
    assert "Water" in clues["R.A"]["text"], clues["R.A"]
    assert "back" in clues["R.B"]["text"] and "recentre" in clues["R.B"]["text"], clues["R.B"]
    assert "R.X" not in clues and "R.Y" not in clues, list(clues)
    page.evaluate(
        "() => { window.__xrmockGrips = [null, null]; window.__xrmockPoses = [null, null];"
        " window.__xrmockHeadYaw = 0; }"
    )
    # right 5 = R.B, on a short press: Back, which at the top of the mode leaves it
    pad(page, "right", [5])
    room_app.until("window.__xr.rooms.mode() === 'none'")
    lines = log(page)
    assert any("btn R 5" in line and "R.B:press back (garden)" in line for line in lines), lines[
        -24:
    ]
    page.evaluate("() => window.__xr.rooms.press('room', 'close')")
    room_app.until("window.__xr.clues().length === 0")


def test_teach_walkthrough_stores_btn_phys_and_agent_view_right_5_pops_a_page(room_app):
    page = room_app.page
    with_room(room_app)
    page.evaluate("() => window.__xr.rooms.press('room', 'close')")
    # the agent view: right 5 pops the Debug page (Tools -> Log)
    open_tools(room_app)
    pad(page, "right", [5])
    on_tab(room_app, "log")
    press(page, "xr-debug", "tools")
    on_tab(room_app, "tools")

    # Teach walks the LOGICAL buttons: press A, B is an alias of it (never refused), Back, Skip,
    # press X, "Not on it" for Y, skip the rest
    def asks(name):
        text = f"Press {name} on the right controller (or Skip)"
        room_app.until(f"window.__xr.panelSpec('xr-debug').rows.some(t => t.includes('{text}'))")

    def taught(logical, button, hand):
        room_app.until(
            f"((window.__xr.prefs().btnPhys || {{}})['{logical}'] || {{}}).b === {button}"
            f" && window.__xr.prefs().btnPhys['{logical}'].hand === '{hand}'"
        )

    press(page, "xr-debug", "bt-teach")
    asks("A")
    pad(page, "right", [4])
    taught("R.A", 4, "right")
    asks("B")
    pad(page, "right", [4])  # the same physical button as R.A is an alias
    room_app.until("window.__xr.toastLog().some(t => String(t).includes('also pressed: A'))")
    taught("R.B", 4, "right")
    asks("X")
    press(page, "xr-debug", "bt-back")  # Back returns to B
    asks("B")
    press(page, "xr-debug", "bt-skip")  # Skip keeps the alias
    asks("X")
    pad(page, "left", [4])  # no D-pad seen: left 4 = R.X physical
    taught("R.X", 4, "left")
    press(page, "xr-debug", "bt-none")  # R.Y: "this button does not exist"
    room_app.until("window.__xr.prefs().btnPhys['R.Y'] === null")
    for _ in range(8):  # L.UP, L.DOWN, L.LEFT, L.RIGHT, L.STICK, R.STICK, L.X, L.Y
        before = page.evaluate("JSON.stringify(window.__xr.teachState())")
        press(page, "xr-debug", "bt-skip")
        page.wait_for_function(
            "was => JSON.stringify(window.__xr.teachState()) !== was", arg=before
        )
    room_app.until("window.__xr.teachState().active === false")
    phys = page.evaluate("window.__xr.prefs().btnPhys")
    assert phys["R.A"] == {"hand": "right", "b": 4}, phys
    assert phys["R.B"] == {"hand": "right", "b": 4}, phys  # the alias of R.A, kept
    assert phys["R.Y"] is None, phys
    assert phys["R.X"] == {"hand": "left", "b": 4}, phys
    assert "L.Y" not in phys, phys  # Skip keeps what a button had (nothing taught: no entry)
    # Reset restores the defaults (the taught map is empty)
    press(page, "xr-debug", "bt-reset")
    room_app.until("Object.keys(window.__xr.prefs().btnPhys || {}).length === 0")
