"""The menu by controller: the stick clicks that bring and hide it, what blocks them, and its Room
button under the ray."""

import json

import pytest

from e2e.livekit import (
    both_sticks,
    buttons,
    click,
    fire,
    frames_run,
    hands,
    hover,
    live,
    log_has,
    menu_spot,
    one_stick,
)
from e2e.roomkit import aim_pose

pytestmark = pytest.mark.e2e


def menu_hidden(page):
    return page.evaluate("window.__xr.menu().hidden")


def test_the_menu_comes_from_both_stick_clicks_and_not_from_both_grips(xr_app):
    """The both-grips hold no longer touches the menu; both stick clicks together toggle it; one
    stick alone does nothing; a grip held at the time spoils the press."""
    page = live(xr_app, menu=True)
    # both controllers tracked (the pads are read only for live ones), pointing at nothing
    hands(
        page,
        aim_pose([-0.3, 1.2, -0.2], [-0.3, 3.0, -1.0]),
        aim_pose([0.3, 1.2, -0.2], [0.3, 3.0, -1.0]),
    )
    page.wait_for_timeout(300)
    page.evaluate("window.__xr.menu().hide()")
    assert menu_hidden(page)
    fire(page, 0, "squeezestart")  # both grips for a full second
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(1000)
    fire(page, 0, "squeezeend")
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(200)
    assert menu_hidden(page), "both grips no longer open the menu"
    buttons(page, 1, b3=True)  # one stick click, held 400 ms: nothing
    page.wait_for_timeout(400)
    buttons(page, 1, b3=False)
    page.wait_for_timeout(200)
    assert menu_hidden(page), "one stick click does nothing"
    buttons(page, 0, b3=True)
    buttons(page, 1, b3=True)
    xr_app.until("window.__xr.menu().hidden === false", timeout=4000)
    buttons(page, 0, b3=False)
    buttons(page, 1, b3=False)
    page.wait_for_timeout(300)
    assert log_has(page, "menu (both sticks)", 100)
    # a real grip is the squeeze event and button 1 down
    page.evaluate("window.__xr.menu().hide()")
    buttons(page, 0, b1=True)
    fire(page, 0, "squeezestart")
    buttons(page, 0, b3=True)
    buttons(page, 1, b3=True)
    page.wait_for_timeout(600)
    buttons(page, 0, b3=False)
    buttons(page, 1, b3=False)
    buttons(page, 0, b1=False)
    fire(page, 0, "squeezeend")
    page.wait_for_timeout(200)
    assert menu_hidden(page), "a held grip blocks the gesture"


def test_both_stick_clicks_toggle_the_menu_while_it_is_open_and_while_a_panel_is_held(xr_app):
    """With controllers that carry an XRHand and both rays on the open menu, both stick clicks
    close it and bring it back; a panel held by the other hand (its grip button not down) does not
    block it; a grip or a trigger down does; both sticks held 1.4 s rescue the menu whatever
    blocks."""
    page = live(xr_app, menu=True, hands=[True, True])
    at = [0, 1.4, -1.0]
    hands(page, aim_pose([-0.25, 1.2, -0.3], at), aim_pose([0.25, 1.2, -0.3], at))
    page.wait_for_timeout(600)
    assert not menu_hidden(page), "the menu opens with the session"
    under = page.evaluate("window.__xr.hover()")
    assert under["left"]["kind"] in ("panel", "button"), under
    assert under["right"]["kind"] in ("panel", "button"), under
    both_sticks(page, 300)
    assert menu_hidden(page), "an open menu under both rays closes"
    both_sticks(page, 300)
    assert not menu_hidden(page), "and comes back"
    page.wait_for_timeout(300)
    # the right hand grabs the menu by the ray (squeeze event) while its grip button reads up: a
    # held panel, stick owner 'panel'; the ray points at the menu's empty body, where no button is
    top = menu_spot(page)
    hands(page, aim_pose([-0.25, 1.2, -0.3], at), aim_pose([0.25, 1.2, -0.3], top))
    page.wait_for_timeout(400)
    fire(page, 1, "squeezestart")
    xr_app.until("window.__xr.stickOwner('right') === 'panel'", timeout=4000)
    both_sticks(page, 300)
    assert menu_hidden(page), "a held panel without a grip down does not block the gesture"
    fire(page, 1, "squeezeend")
    both_sticks(page, 300)
    assert not menu_hidden(page)
    for button in (1, 0):  # a real grip blocks it, so does a trigger
        buttons(page, 0, **{f"b{button}": True})
        page.wait_for_timeout(100)
        both_sticks(page, 400)
        assert not menu_hidden(page), f"button {button} down blocks the toggle"
        buttons(page, 0, **{f"b{button}": False})
        page.wait_for_timeout(100)
    assert log_has(page, "menu gesture blocked: left", 200)
    page.evaluate("window.__xr.menu().hide()")
    buttons(page, 0, b1=True)
    page.wait_for_timeout(100)
    both_sticks(page, 1400)
    buttons(page, 0, b1=False)
    assert not menu_hidden(page), "the rescue shows the menu past a held grip"
    assert log_has(page, "menu rescue", 200)
    wrist = page.evaluate("window.__xr.wrist()")
    assert wrist and wrist["visible"], wrist


def test_a_throwing_frame_part_never_stops_the_one_stick_click_menu(xr_app):
    """The menu's one stick click keeps working while the per-frame parts before the pad read
    (mic, world turn) and the pad line throw."""
    page = live(xr_app, menu=True, hands=[True, True])
    ahead = [0, 1.4, -1.0]
    hands(page, aim_pose([-0.25, 1.2, -0.3], ahead), aim_pose([0.25, 1.2, -0.3], ahead))
    page.evaluate("window.__xr.press('xr-menu', 'debug')")
    page.evaluate("window.__xr.press('xr-debug', 'tuning')")
    xr_app.until("window.__xr.tuning().open === true", timeout=4000)
    # software frames: a click must not read as 'long'
    page.evaluate("window.__xr.press('xr-tuning', 't:menu.clickMaxMs:seg:9')")
    page.evaluate("window.__xr.press('xr-tuning', 'close')")
    page.evaluate("window.__xr.menu().hide()")
    frames_run(page, 8)
    assert menu_hidden(page)
    faults = ["mic", "world turn", "pad log"]
    page.evaluate("fs => fs.forEach(f => window.__xr.fault(f))", faults)
    page.console_watch.allow("injected fault")

    def fired():
        return sum(
            "menu (one stick click" in line for line in page.evaluate("window.__xr.log(500)")
        )

    want = fired() + 1
    for _ in range(6):
        one_stick(page, 1, 120)
        frames_run(page, 4)
        if fired() >= want:
            break
    assert fired() == want and not menu_hidden(page), "one stick click opens the menu"
    assert log_has(page, "frame mic: injected fault")
    page.evaluate("fs => fs.forEach(f => window.__xr.fault(f, false))", faults)


def test_the_room_button_is_above_exit_and_the_ray_presses_it_at_every_menu_width(xr_app):
    """The menu's Room row is a 92-unit button between the Aim row and Exit, saying there is no
    room; the ray picks it at the base width and at the smallest (0.3 m), and pressing it opens
    the no-room page."""
    page = live(xr_app, menu=True)
    by_id = {b["id"]: b for b in page.evaluate("window.__xr.menuButtons()")}
    room, out, aim = by_id["page-room"], by_id["exit"], by_id["aim-ray"]
    assert room["h"] >= 88, room
    assert "no room" in json.dumps(page.evaluate("window.__xr.menu().spec()"))
    assert aim["y"] + aim["h"] <= room["y"] and room["y"] + room["h"] <= out["y"], (aim, room, out)
    height = page.evaluate("(window.__xr.panels().find(x => x.id === 'xr-menu') || {}).H || 0")
    if height:
        assert out["y"] + out["h"] <= height, (out, height)
    for width in (None, 0.3):
        if width:
            page.evaluate("w => window.__xr.menuSetWidth(w)", width)
        at = page.evaluate("window.__xr.menuButtonAt('page-room')")
        hands(page, None, aim_pose([at[0] + 0.05, at[1] - 0.1, at[2] + 0.45], at))
        page.wait_for_timeout(300)
        hv = hover(page)
        assert hv["kind"] == "button" and (hv.get("button") or hv.get("id")) == "page-room", (
            width,
            hv,
        )
    click(page, 1, 60)
    xr_app.until("(() => { const n = window.__xr.noRoom(); return !!n && n.open; })()", 4000)
