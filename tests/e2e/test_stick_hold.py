"""The stick of a hand that holds a sphere by the trigger: forward and back change its distance,
left and right turn it, a diagonal does nothing; and a frame part that throws silences none of
it."""

import json
import math

import pytest

from e2e.livekit import OTHER_GID, fire, hands, log_has
from e2e.roomkit import aim_pose
from e2e.spherekit import (
    GID,
    NO_LAYERS,
    aim_at_group,
    drags,
    enter,
    place,
    pose_rpy,
    posed,
    pulled_into_user_space,
    radius,
    trigger_hold,
    yaw_pitch,
)
from e2e.xrapp import body

pytestmark = pytest.mark.e2e

ORIGIN = [0.2, 1.3, -0.3]
AIMS = ("ray", "gravity", "alyx")
# a controller that also carries tracked fingers
FINGER_SOURCES_JS = """() => {
  window.__xrmockJoints = true;
  for (const s of window.__xrmockSessions || [])
    for (const src of (s.inputSources || []))
      src.hand = new Map(['wrist', 'index-finger-tip', 'thumb-tip']
        .map((n) => [n, { jointName: n, h: src.handedness }]));
}"""
# the frame parts that run before the pad read (the menu gesture, the mic tick, the world turn) and
# the pad's own diagnostic line
FAULTS = ["menu gesture", "mic", "world turn", "pad log"]


def enter_with_fingers(app, tuning=None):
    page = enter(app, tuning)
    page.evaluate(FINGER_SOURCES_JS)
    page.wait_for_timeout(200)
    return page


def axes(page, x, y, **buttons):
    patch = {"axes": [0, 0, x, y], **buttons}
    page.evaluate("p => window.__xrmockPad(1, p)", patch)


def stick_push(page, y=-1.0, ms=500):
    axes(page, 0, y)
    page.wait_for_timeout(ms)
    axes(page, 0, 0)
    page.wait_for_timeout(100)


@pytest.mark.parametrize("where", ["near", "far"])
def test_on_a_controller_with_fingers_the_stick_moves_a_group_held_by_the_trigger(xr_app, where):
    """The trigger holds a sphere (in the user space: the rigid carry; far: the ray drag after the
    hold), the stick through the gamepad pushes it away along the ray; the grab pose is never the
    fingertip; 'stick owner right drag axes 2' is logged."""
    page = enter_with_fingers(xr_app, NO_LAYERS)
    if where == "near":
        gid = GID
        c = pulled_into_user_space(xr_app, gid)
        tgt = [c[0] + radius(page, gid) * 0.7, c[1], c[2]]
        o = [tgt[0], tgt[1] + 0.5, tgt[2] + 0.08]
        yaw, pitch = yaw_pitch(o, tgt)
        posed(page, None, pose_rpy(o, yaw, pitch))
        xr_app.until(
            "(window.__xr.hover().right || {}).kind === 'group'"
            " && window.__xr.hover().right.near === true",
            timeout=6000,
        )
    else:
        gid = GID
        o = ORIGIN
        aim_at_group(xr_app, gid, o)
    # never the fingertip of a controller
    assert page.evaluate("window.__xr.gripFrom()")[1] in ("grip", "ray")
    trigger_hold(page, gid)
    h0 = place(page, gid)
    stick_push(page)
    h1 = place(page, gid)
    fire(page, 1, "selectend")
    assert math.dist(h1, o) > math.dist(h0, o) + 0.15, (h0, h1, o)
    assert log_has(page, "stick owner right drag axes 2")


def test_a_frame_part_that_throws_never_stops_the_stick_and_is_named_in_the_log(xr_app):
    """A controller with tracked fingers holds a far sphere by the trigger. Every frame part that
    runs before the pad read (the menu gesture, the mic tick, the world turn) and the pad's own
    diagnostic line throw: the stick still pushes the sphere away, each broken part is named in the
    Debug log ('frame menu gesture: injected fault'), and once the faults are gone the diagnostic
    line 'pad R: axes [...] buttons [...]' shows the raw stick."""
    page = enter_with_fingers(xr_app, NO_LAYERS)
    gid = GID
    o = ORIGIN
    aim_at_group(xr_app, gid, o)
    trigger_hold(page, gid)
    page.evaluate("fs => fs.forEach((f) => window.__xr.fault(f))", FAULTS)
    h0 = place(page, gid)
    stick_push(page, ms=700)
    h1 = place(page, gid)
    fire(page, 1, "selectend")
    assert math.dist(h1, o) > math.dist(h0, o) + 0.15, ("the stick still moves it", h0, h1, o)
    for f in FAULTS[:3]:
        assert log_has(page, f"frame {f}: injected fault"), f
    page.evaluate("fs => fs.forEach((f) => window.__xr.fault(f, false))", FAULTS)
    page.wait_for_timeout(2100)  # past the 2 s throttle of the pad line
    axes(page, 0, -0.8)
    xr_app.until(
        "window.__xr.log(300).some(l =>"
        " l.includes('pad R: axes [0.00,0.00,0.00,-0.80] buttons ['))",
        timeout=6000,
    )
    axes(page, 0, 0)


@pytest.mark.parametrize("aim", AIMS)
def test_the_stick_pushes_and_pulls_a_far_sphere_held_by_the_trigger_in_every_aim(xr_app, aim):
    """A trigger press on a FAR sphere grabs it; the stick forward / back must change its distance
    along the ray in Ray, Gravity and Alyx aims (the stick pad, axes [2]/[3], with a little
    sideways drift in x)."""
    page = enter_with_fingers(xr_app)
    page.evaluate("a => window.__xr.setAim(a)", aim)
    page.wait_for_timeout(200)
    gid = OTHER_GID
    o = ORIGIN
    aim_at_group(xr_app, gid, o)
    trigger_hold(page, gid)
    h0 = place(page, gid)

    def push(y):
        axes(page, 0.1, y, buttons={"0": True})
        page.wait_for_timeout(500)
        axes(page, 0, 0)
        page.wait_for_timeout(150)
        return place(page, gid)

    h1 = push(-1)
    assert math.dist(h1, o) > math.dist(h0, o) + 0.15, ("forward pushes it away", aim, h0, h1)
    h2 = push(1)
    fire(page, 1, "selectend")
    assert math.dist(h2, o) < math.dist(h1, o) - 0.1, ("back pulls it closer", aim, h1, h2)


def yaw_of(q):
    return math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] * q[1] + q[0] * q[0]))


def wrap(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


@pytest.mark.parametrize("aim", ["gravity", "alyx"])
def test_the_stick_left_right_turns_a_far_sphere_held_by_the_trigger_and_diagonals_do_nothing(
    xr_app, aim
):
    """Left / right on the stick of a hand that holds a sphere turns it (yaw, the agents with it),
    forward / back keep the distance, a 45-degree diagonal does neither; the facing is saved with
    the place at the landing."""
    page = enter_with_fingers(xr_app)
    page.evaluate("a => window.__xr.setAim(a)", aim)
    page.wait_for_timeout(200)
    gid = OTHER_GID
    c = place(page, gid)
    hands(page, None, aim_pose(ORIGIN, c))
    xr_app.until(
        "(window.__xr.hover().right || {}).kind === 'group'"
        f" && window.__xr.hover().right.id === {json.dumps(gid)}",
        timeout=6000,
    )
    fire(page, 1, "selectstart")
    page.wait_for_timeout(700)
    assert (drags(page).get("right") or {}).get("kind") == "group"

    def push(x, y, ms=400):
        axes(page, x, y, buttons={"0": True})
        page.wait_for_timeout(ms)
        axes(page, 0, 0)
        page.wait_for_timeout(150)

    b0 = body(page, gid)
    push(0.7071, -0.7071)  # a diagonal: nothing
    b1 = body(page, gid)
    assert math.dist(b1["pos"], b0["pos"]) < 0.02 and b1["q"] == b0["q"], (b0, b1)
    push(1.0, 0.0)  # right: turns, does not move
    b2 = body(page, gid)
    assert b2["q"] != b1["q"] and math.dist(b2["pos"], b1["pos"]) < 0.03, (b1["q"], b2["q"])
    # right = the near side moves to the user's RIGHT = positive yaw (counter-clockwise from above);
    # layer 0 is the sphere body's own turn
    assert wrap(yaw_of(b2["q"][0]) - yaw_of(b1["q"][0])) > 0.2, ("right turns positive", b2["q"])
    push(-1.0, 0.0)  # left: turns back
    b3 = body(page, gid)
    assert b3["q"] != b2["q"]
    assert wrap(yaw_of(b3["q"][0]) - yaw_of(b2["q"][0])) < -0.2, ("left turns negative", b3["q"])
    fire(page, 1, "selectend")
