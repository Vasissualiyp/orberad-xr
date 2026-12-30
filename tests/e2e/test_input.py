"""Controller buttons in a room session: the edge log, Back through a panel, the recentre hold, a
D-pad beside the stick, and teaching Back another button."""

import re

import pytest

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    create_room,
    do_calibrate,
    enter_ar,
    install_mock,
    open_start,
    plugin_env,
    room_app,
)
from e2e.xrapp import log, open_tools, pad, press

pytestmark = pytest.mark.e2e


def with_room(app):
    """A calibrated room in an AR session, both controllers without a pose."""
    install_mock(app, rooms={"features": ["local-floor"]})
    open_start(app)
    rid = create_room(app)
    enter_ar(app)
    do_calibrate(app, rid, "create")
    app.page.evaluate("() => { window.__xrmockPoses = [null, null]; }")
    return rid


def open_points(app):
    app.page.evaluate("() => window.__xr.rooms.openPage('room')")
    app.until("window.__xr.rooms.page() === 'room'")
    press(app.page, "xr-room", "page-points")
    app.until("window.__xr.rooms.page() === 'points'")


def room_page(app):
    return app.page.evaluate("window.__xr.rooms.page()")


def test_buttons_edges_back_recentre_dpad_and_learn(room_app):
    page = room_app.page
    with_room(room_app)
    open_points(room_app)

    # a short right B/Y tap logs both edges and pops the Room page stack (no room mode needed)
    pad(page, "right", [5])
    room_app.until("window.__xr.rooms.page() === 'room'")
    tail = log(page)
    down = max((i for i, line in enumerate(tail) if "btn R 5 down" in line), default=-1)
    up = max((i for i, line in enumerate(tail) if "btn R 5 up" in line), default=-1)
    assert down >= 0 and up > down, tail[-20:]
    # the Room table (logical R.B:press = back) names the slot in the edge log
    assert any("R.B:press back (room)" in line for line in tail[down : up + 1]), tail[down : up + 1]

    # left D-pad on standard gamepad buttons 12..15 (16 buttons, 14 pressed then released). The
    # Room table binds no D-pad direction (one button one action; Back is R.B), so the edges are
    # logged as unbound and the page stays
    page.evaluate(
        """() => {
          const s = window.__xrmockSessions[window.__xrmockSessions.length - 1];
          const left = s.inputSources.find(x => x.handedness === 'left');
          left.gamepad.buttons = Array.from({ length: 16 },
            () => ({ pressed: false, touched: false, value: 0 }));
        }"""
    )
    open_points(room_app)
    pad(page, "left", [14])
    assert room_page(room_app) == "points", "a D-pad direction is not Back in the Room table"
    tail = log(page)
    assert any("btn L dpad-left down -> unbound (room)" in line for line in tail), tail[-20:]
    assert any("btn L dpad-left up" in line for line in tail), tail[-20:]

    # recentre is the right STICK held (R.STICK:hold, button 3): one recentre log line and no Back;
    # B (right 5) is Back on press, so holding it is no recentre

    def recentres():
        return sum(1 for line in log(page, 600) if "recenter yaw" in line)

    before = recentres()
    pad(page, "right", [3], ms=800)
    after = recentres()
    assert after == before + 1, (before, after, log(page)[-20:])
    assert room_page(room_app) == "points", "the stick hold is no Back"

    # Debug > Tools > Learn Back: arm, press right index 6 -> btnMap saved; index 6 then pops a page
    open_tools(room_app)
    press(page, "xr-debug", "bt-learn-back")
    room_app.until("window.__xr.panelSpec('xr-debug').rows.some(t => /Press a button/.test(t))")
    pad(page, "right", [6])
    room_app.until(
        "((window.__xr.prefs().btnMap || {}).right || {}).back"
        " && window.__xr.prefs().btnMap.right.back[0].b === 6"
    )
    learned = page.evaluate("window.__xr.prefs().btnMap")
    assert learned["right"]["back"][0]["short"] is True, learned
    press(page, "xr-debug", "close")
    open_points(room_app)
    pad(page, "right", [6])
    room_app.until("window.__xr.rooms.page() === 'room'")


def test_a_dpad_on_axes_0_1_is_a_dpad_and_never_takes_the_stick_on_2_3(room_app):
    """Once the left stick has been seen on axes 2/3, a D-pad press on axes 0/1 is a D-pad for as
    long as it is held (an unbound edge in the Room table) and never moves the stick to 0/1 (the
    most deflected pair alone would make the D-pad a stick after one frame)."""
    page = room_app.page
    with_room(room_app)
    pad(page, "left", axes=[0, 0, 0, -0.9])  # the left stick, seen on axes 2/3
    open_points(room_app)
    pad(page, "left", axes=[-1, 0, 0, 0], ms=300)  # D-pad left held, more than a frame
    assert room_page(room_app) == "points"
    tail = log(page, 600)
    downs = [line for line in tail if "btn L dpad-left down" in line]
    ups = [line for line in tail if "btn L dpad-left up" in line]
    assert len(downs) == 1 and len(ups) == 1, tail[-30:]
    held = int(re.search(r"up (\d+) ms", ups[0]).group(1))
    assert held >= 200, ups[0]  # as long as the axes said, not dropped after one frame
    assert not any("left stick on axes 0/1" in line for line in tail), [
        line for line in tail if "stick on axes" in line
    ]
