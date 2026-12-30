"""Which controller is which hand, and where the Exit pill goes: reordered, renewed, lost and
handless sources."""

import json
import math

import pytest

from e2e.livekit import calm, hands, hover, live, log_has
from e2e.roomkit import aim_pose, pose
from e2e.xrapp import IDLE

pytestmark = pytest.mark.e2e

LEFT, RIGHT = [-0.25, 1.1, -0.3], [0.25, 1.1, -0.3]


def wrist(page):
    return page.evaluate("window.__xr.wrist()")


def both_at_rest(page):
    hands(page, pose(*LEFT), pose(*RIGHT))
    page.wait_for_timeout(500)


def on_left(w):
    return w["attached"] and w["pos"][0] < 0


def watch_pill(page, ms, step=100):
    """Samples of the Exit pill every `step` ms for `ms`: (attached, x). Fails at once when it is
    ever on the right controller."""
    out = []
    for _ in range(ms // step):
        w = wrist(page)
        out.append((w["attached"], w["pos"][0]))
        if w["attached"]:
            at = [w["pos"][0], w["pos"][1] - 0.06, w["pos"][2]]
            assert math.dist(at, RIGHT) > 0.2, ("the pill sits on the right controller", w)
        page.wait_for_timeout(step)
    return out


def test_hands_stay_bound_by_handedness_when_reordered_and_the_pill_stays_on_its_wrist(xr_app):
    """The runtime drops both sources and adds them back in the other order: the slots keep their
    hands by handedness, the pill stays on the left wrist, and the right hand's ray still is the
    right hand; the menu moves the pill to the right wrist (per device)."""
    page = live(xr_app)
    both_at_rest(page)
    assert page.evaluate("window.__xr.hands()") == ["left", "right"]
    assert on_left(wrist(page)), wrist(page)
    page.evaluate("window.__xrmockSwap()")
    page.wait_for_timeout(500)
    assert page.evaluate("window.__xr.hands()") == ["right", "left"], "slot 0 holds the right one"
    assert on_left(wrist(page)), ("the pill stays on the left wrist", wrist(page))
    assert log_has(page, "bind (", 80)
    at = page.evaluate("r => window.__xr.drawnAt('agent', r)", IDLE)
    hands(page, pose(*LEFT), aim_pose(RIGHT, at))
    page.wait_for_timeout(400)
    assert hover(page)["kind"] in ("group", "agent")
    page.evaluate("window.__xr.menu().show()")
    page.evaluate("window.__xr.press('xr-menu', 'wrist')")
    assert page.evaluate("window.__xr.wristHand()") == "right"
    assert json.loads(page.evaluate("localStorage.getItem('xr-prefs')"))["wristHand"] == "right"
    page.wait_for_timeout(300)
    assert wrist(page)["pos"][0] > 0


def test_new_sources_in_swapped_slots_without_handedness_never_move_the_left_hand(xr_app):
    """The runtime replaces both sources (controllers that carry an XRHand) in one change event,
    the right one first, and both read handedness 'none' for 1.5 s before they report it in
    place. The pill never sits on the right controller, and the binding follows the handedness
    within a frame of it arriving."""
    page = live(xr_app, hands=[True, True])
    both_at_rest(page)
    assert page.evaluate("window.__xr.hands()") == ["left", "right"]
    assert wrist(page)["attached"]
    page.evaluate("window.__xrmockRenew({ swap: true, noneMs: 1500 })")
    watch_pill(page, 1300)
    # the handedness arrives: slot 0 holds the right controller, and is bound so at once (well
    # before the 5 s tick)
    page.wait_for_timeout(200)
    xr_app.until('JSON.stringify(window.__xr.hands()) === \'["right","left"]\'', timeout=1500)
    watch_pill(page, 600)
    w = wrist(page)
    assert w["attached"] and abs(w["pos"][0] - LEFT[0]) < 0.05, ("back on the left wrist", w)
    assert page.evaluate("window.__xr.wristSlot()") == 1


def test_the_exit_pill_never_jumps_to_the_other_wrist(xr_app):
    """The left source leaves for 2 s (the pill waits, never on the right controller), a swap of
    the slots keeps it on the left source, pure hands and a handedness 'none' never put it on the
    right; every change of its slot is logged."""
    page = live(xr_app)
    both_at_rest(page)
    assert on_left(wrist(page)), wrist(page)
    assert log_has(page, "exit hand left slot 0 (handedness"), page.evaluate("window.__xr.log(40)")
    page.evaluate("window.__xrmockDrop(0, 2000)")
    seen = watch_pill(page, 3200)
    assert any(not attached for attached, _ in seen), ("it leaves the wrist during the gap", seen)
    assert on_left(wrist(page)), ("back on the left source", wrist(page))
    assert log_has(page, "exit hand left slot none (missing)")
    page.evaluate("window.__xrmockSwap()")  # the pill follows the left source, now in slot 1
    watch_pill(page, 800)
    assert on_left(wrist(page)), wrist(page)
    assert page.evaluate("window.__xr.wristSlot()") == 1
    assert log_has(page, "exit hand left slot 1")
    page.evaluate("window.__xrmockHandMode(true)")  # pure hands, handedness kept, no gamepad
    watch_pill(page, 1500)
    page.evaluate("window.__xrmockHandMode(false)")
    watch_pill(page, 1200)
    assert on_left(wrist(page)), wrist(page)
    # a left source whose handedness reads 'none' for a while keeps the pill (it said 'left'
    # before), and it never goes to the right controller
    page.evaluate("window.__xrmockNone(0, true)")
    watch_pill(page, 1500)
    assert on_left(wrist(page)), wrist(page)
    assert page.evaluate("window.__xr.wristSlot()") == 1
    page.evaluate("window.__xrmockNone(0, false)")
    watch_pill(page, 800)
    assert on_left(wrist(page)), wrist(page)


# the left controller moves in a circle, set before every session frame; __mv.drop takes that many
# session frames without a pose
MOVING_LEFT = """() => {
  window.__mv = { on: true, t0: performance.now(), drop: 0 };
  window.__xrmockBeforeFrame = () => {
    const m = window.__mv, t = (performance.now() - m.t0) / 1000;
    const x = -0.25 + 0.1 * Math.cos(t * 2), z = -0.3 + 0.1 * Math.sin(t * 2);
    const y = 1.1 + 0.05 * Math.sin(t * 3);
    m.last = [x, y, z];
    const pose = [1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1];
    const r = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0.25,1.1,-0.3,1];
    const dropped = m.drop > 0;
    if (dropped) m.drop -= 1;
    window.__xrmockPoses = [m.on && !dropped ? pose : null, r];
  };
}"""


def test_the_exit_pill_stays_on_a_moving_wrist_and_shows_in_the_view_when_lost(xr_app):
    """The left controller moves; a one-frame pose dropout and a handedness 'none' frame keep the
    pill on it; a 1.5 s loss puts it in the view (never hidden) with a log line; the controller
    returning reattaches it, logged too."""
    page = live(xr_app)
    page.evaluate(MOVING_LEFT)
    page.wait_for_timeout(600)
    calm(page)  # a stalled frame leaves the pill behind the wrist

    def behind():
        w = wrist(page)
        at = [w["pos"][0], w["pos"][1] - 0.06, w["pos"][2]]
        return w, math.dist(at, page.evaluate("window.__mv.last"))

    for _ in range(10):
        w, d = behind()
        assert w["attached"] and d < 0.08, ("the pill rides the moving wrist", w, d)
        page.wait_for_timeout(60)
    for _ in range(6):  # one-frame dropouts while moving: never detached
        page.evaluate("window.__mv.drop = 1")
        for _ in range(4):
            w, d = behind()
            assert w["attached"] and w["visible"] and d < 0.2, ("a dropout frame keeps it", w, d)
            page.wait_for_timeout(16)
    page.evaluate("window.__xrmockNone(0, true)")
    page.wait_for_timeout(120)
    w, d = behind()
    assert w["attached"] and w["visible"], ("one handedness 'none' frame holds", w)
    page.evaluate("window.__xrmockNone(0, false)")
    page.evaluate("window.__mv.on = false")  # the controller is lost
    page.wait_for_timeout(1000)
    w = wrist(page)
    assert not w["attached"] and w["visible"], ("lost: in the view, still visible", w)
    assert log_has(page, "exit pill detached"), page.evaluate("window.__xr.log(40)")
    assert log_has(page, "exit pill holding"), page.evaluate("window.__xr.log(40)")
    page.evaluate("window.__mv.on = true")
    page.wait_for_timeout(700)
    w, d = behind()
    assert w["attached"] and w["visible"] and d < 0.08, ("reattached", w, d)
    assert log_has(page, "exit pill reattached"), page.evaluate("window.__xr.log(40)")
