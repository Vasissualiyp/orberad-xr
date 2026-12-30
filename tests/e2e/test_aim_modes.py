"""The three aim modes on a far sphere: the beam in Ray, the cone in Gravity and Alyx, what a grip
carries, what its release does, and the trigger as a precise ray drag."""

import json
import math

import pytest

from e2e.livekit import calm, fire, hands, move, set_aim
from e2e.roomkit import aim_pose
from e2e.spherekit import (
    GID,
    add,
    body_of,
    coast,
    cone_on,
    enter,
    grip_move,
    group_of,
    is_layout_save,
    model,
    pending_done,
    place,
    posed,
    saved_group,
    settled,
    toward_head,
)
from e2e.xrapp import body

pytestmark = pytest.mark.e2e

ORIGIN = [0.2, 1.3, -0.3]
# the fixture sphere that stands at eye level with no project crystal at its centre: the far sphere
# the aim modes are tried on (the other one is high up, and a ray at its centre ends on a crystal)
LEVEL_GID = GID


def norm3(v):
    return [x / math.hypot(*v) for x in v]


def stored_aim(page):
    return json.loads(page.evaluate("localStorage.getItem('xr-prefs')"))["aim"]


def test_ray_mode_keeps_the_ray_on_spheres_and_gravity_mode_highlights_carries_and_flicks(xr_app):
    """Ray (default) draws the beam to a sphere it points at; Gravity hides it, highlights the
    sphere the controller points near (a cone), the grip locks it and carries the REAL sphere with
    the ray (no tether limit); a flick toward the head while the grip is held pulls it into the
    workspace, a sideways flick throws it and it stays where it lands (saved), a throw away sends a
    pulled one home. Kept per device."""
    page = enter(xr_app)  # the menu opens low in front: out of the rays' way
    assert page.evaluate("window.__xr.aim()") == "ray"
    other = group_of(model(page), LEVEL_GID)
    o0 = ORIGIN
    posed(page, None, aim_pose(o0, other["pos"]))
    beam = page.evaluate("window.__xr.beam(1)")
    assert beam["visible"]
    assert abs(beam["len"] - (math.dist(o0, other["pos"]) - other["r"])) < 0.15, beam
    # Gravity, chosen on the menu; kept per device
    page.evaluate("window.__xr.press('xr-menu', 'aim')")
    assert page.evaluate("window.__xr.aim()") == "gravity"
    assert stored_aim(page) == "gravity"
    # pointing 4 degrees beside the sphere's edge still highlights it (the cone), and the long ray
    # is gone
    off = list(other["pos"])
    off[0] += other["r"] + math.tan(math.radians(4)) * math.dist(o0, other["pos"])
    hands(page, None, aim_pose(o0, off))
    cone_on(xr_app, LEVEL_GID)
    assert page.evaluate("window.__xr.beam(1)")["visible"] is False
    # lock and a slow carry: the real sphere follows the ray all the way (0.6 m sideways), no
    # stand-in
    start = aim_pose(o0, other["pos"])
    posed(page, None, start)
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.grav().holds.right")
    want = [other["pos"][0] + 0.6, other["pos"][1], other["pos"][2]]
    o1 = [o0[0] + 0.6, o0[1], o0[2]]
    move(page, 1, start, aim_pose(o1, want), 900)
    page.wait_for_timeout(500)
    held = body(page, LEVEL_GID)
    assert held["held"] is True and math.dist(held["pos"], want) < 0.05, (held, want)
    assert page.evaluate("window.__xr.ghost('right')") is None
    # let go standing still: it stays exactly there and that place is saved
    with page.expect_request(is_layout_save, timeout=5000) as sent:
        fire(page, 1, "squeezeend")
    assert page.evaluate("window.__xr.grav().last.right.release") is None
    assert math.dist(sent.value.post_data_json["groups"][LEVEL_GID]["pos"], want) < 0.06
    assert not page.evaluate("window.__xr.pulled()")
    # a flick toward the head pulls it into the workspace while the grip is still held
    cur = place(page, LEVEL_GID)
    s1 = aim_pose(o0, cur)
    posed(page, None, s1)
    cone_on(xr_app, LEVEL_GID)
    o2 = add(o0, toward_head(o0), 0.3)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(150)
    move(page, 1, s1, aim_pose(o2, cur), 130)
    xr_app.until(f"!!window.__xr.pulled()['{LEVEL_GID}']", timeout=3000)
    assert page.evaluate("window.__xr.grav().last.right.release") == "pull"
    assert page.evaluate("window.__xr.grav().last.right.held") is True  # fired on the motion
    fire(page, 1, "squeezeend")
    lines = page.evaluate("window.__xr.log(80)")
    assert any("flick" in ln and "pull" in ln for ln in lines), "every flick decision is logged"
    # the pulled sphere now sits in the user space: the grip is a plain carry there, a throw away
    # from the head does not send it home (no flick classification next to the user); it stays
    # pulled and only drifts
    xr_app.until(f"Math.hypot(...{body_of(LEVEL_GID)}.v) < 0.05", timeout=6000)
    assert page.evaluate(f"window.__xr.userSpace('{LEVEL_GID}')")
    b = body(page, LEVEL_GID)
    o4 = [0.25, 1.15, -0.2]
    s4 = aim_pose(o4, b["pos"])
    posed(page, None, s4)
    away = norm3([o4[0], o4[1] - 1.6, o4[2]])
    grip_move(page, s4, aim_pose(add(o4, away, 0.32), b["pos"]), 110)
    coast(page, 1500)
    assert page.evaluate(f"!!window.__xr.pulled()['{LEVEL_GID}']"), "no send-home from there"
    assert not page.evaluate("window.__xr.grav().holds.right")


MID_MOVE_JS = """async ([gid, x0, a, b]) => {
  const read = () => ({ body: window.__xr.body('group', gid), lag: window.__xr.lag(gid),
    ghost: window.__xr.ghost('right') });
  let over = false;
  window.__xrmockMove(1, a, b, 600).then(() => { over = true; });
  let seen = read();
  while (!over) {
    await new Promise((r) => setTimeout(r, 10));
    seen = read();
    if (seen.body.pos[0] > x0 + 0.1 && seen.lag[1][0] < -0.003) break;
  }
  return seen;
}"""


def test_carrying_a_group_moves_the_real_sphere_and_its_agents_trail(xr_app):
    """A ray drag of a sphere holds the real body (no wireframe ghost); the agents inside lag
    behind the glass while it moves and catch up when it stops."""
    page = enter(xr_app)
    g = group_of(model(page), GID)
    o0 = ORIGIN
    s0 = aim_pose(o0, g["pos"])
    posed(page, None, s0)
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.bodyDrags().right")
    calm(page)
    o1 = [o0[0] + 0.5, o0[1], o0[2]]
    want = [g["pos"][0] + 0.5, g["pos"][1], g["pos"][2]]
    # the hand moves 0.5 m in 600 ms; the picture of the middle of the move is taken in the page, at
    # its first moment with the sphere 0.1 m on its way and the agents behind it (a wait of fixed
    # length can fall before the first frame of the move or after its last)
    mid = page.evaluate(MID_MOVE_JS, [GID, g["pos"][0], s0, aim_pose(o1, want)])
    assert mid["body"]["held"] is True and mid["body"]["pos"][0] > g["pos"][0] + 0.1, mid
    assert mid["ghost"] is None, "no wireframe stand-in"
    assert mid["lag"][1][0] < -0.003, mid  # the agents trail behind the glass (it moves +x)
    page.wait_for_timeout(700)
    end = body(page, GID)
    assert math.dist(end["pos"], want) < 0.05, (end, want)
    xr_app.until(
        f"(() => {{ const l = window.__xr.lag('{GID}'); return Math.hypot(...l[1]) < 0.002; }})()",
        timeout=3000,
    )
    # the agents are still pickable at their new places
    a = next(x for x in model(page)["agents"] if x["gid"] == GID)
    d = [end["pos"][i] - g["pos"][i] for i in range(3)]
    moved = [a["pos"][i] + d[i] for i in range(3)]
    hit = page.evaluate(
        "([o, d]) => window.__xr.pickAt(o, d)",
        [[moved[0], moved[1], moved[2] + 1.0], [0, 0, -1]],
    )
    assert hit["kind"] in ("agent", "group"), hit
    fire(page, 1, "squeezeend")


def alyx_release(page):
    return page.evaluate("window.__xr.alyx().last.right")


def test_alyx_mode_keeps_the_sphere_still_while_held_and_the_release_decides(xr_app):
    """The third aim mode. The menu cycles Ray -> Gravity -> Alyx (kept per device). In Alyx the
    locked sphere stays put while the grip is held (at most a 4 cm lean), a flick while still
    holding pulls nothing, a still release does nothing, a hand shifted left and let go nudges it
    left (it stays where it stops, saved), a flick up/back at the release pulls it on a ballistic
    arc that comes to rest at the controller (saved as pulled)."""
    page = enter(xr_app)
    for want in ("gravity", "alyx"):
        page.evaluate("window.__xr.press('xr-menu', 'aim')")
        assert page.evaluate("window.__xr.aim()") == want
        assert stored_aim(page) == want
    c0 = place(page, LEVEL_GID)
    o0 = ORIGIN
    s0 = aim_pose(o0, c0)
    posed(page, None, s0)
    cone_on(xr_app, LEVEL_GID)
    assert page.evaluate("window.__xr.beam(1)")["visible"] is False  # the cone, as in Gravity
    # lock; the hand goes 0.3 m right and back: the sphere stays put (only a tiny lean)
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.alyx().holds.right")
    side = [o0[0] + 0.3, o0[1], o0[2]]
    page.evaluate(
        "([a, b]) => { window.__xrmockMove(1, a, b, 700); }",
        [s0, aim_pose(side, [c0[0] + 0.3, c0[1], c0[2]])],
    )
    page.wait_for_timeout(450)
    mid = body(page, LEVEL_GID)
    assert mid["held"] is True and math.dist(mid["pos"], c0) <= 0.045, (mid["pos"], c0)
    page.wait_for_timeout(400)
    # a flick up/back while the grip is still held: nothing is pulled
    up = add(side, norm3([0 - side[0], 1.6 - side[1] + 0.3, 0 - side[2]]), 0.3)
    move(page, 1, page.evaluate("window.__xrmockPoses[1]"), aim_pose(up, c0), 120)
    page.wait_for_timeout(600)
    assert not page.evaluate("window.__xr.pulled()"), "no pull while the grip is held"
    move(page, 1, page.evaluate("window.__xrmockPoses[1]"), s0, 900)
    page.wait_for_timeout(400)
    fire(page, 1, "squeezeend")
    last = alyx_release(page)
    assert last["release"] is None, last  # back where it started and still: nothing
    page.wait_for_timeout(600)
    assert math.dist(place(page, LEVEL_GID), c0) < 0.02
    assert not page.evaluate("window.__xr.pulled()")
    # a nudge: the hand shifts 6 cm left (same pointing direction) and lets go: the sphere goes
    # left and stays where it stops
    cone_on(xr_app, LEVEL_GID)
    left = [o0[0] - 0.06, o0[1], o0[2]]
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.alyx().holds.right")
    move(page, 1, s0, aim_pose(left, [c0[0] - 0.06, c0[1], c0[2]]), 500)
    page.wait_for_timeout(300)
    fire(page, 1, "squeezeend")
    last = alyx_release(page)
    assert last["release"] == "nudge" and last["v"][0] < 0, last
    rest = settled(xr_app, LEVEL_GID)
    assert rest[0] < c0[0] - 0.12, (c0, rest)  # 4 x the hand's shift, by the gain
    xr_app.until(f"!!(window.__xr.layout().groups || {{}})['{LEVEL_GID}']", timeout=4000)
    pending_done(xr_app)
    coast(page, 2000)
    assert math.dist(place(page, LEVEL_GID), rest) < 0.01
    saved = saved_group(page, LEVEL_GID, lambda g: math.dist(g["pos"], rest) < 0.01)
    assert math.dist(saved["pos"], rest) < 0.01
    # the pull: a flick up/back AT the release flies it on an arc to the controller, where it stops
    # and is saved as pulled
    s1 = aim_pose(o0, rest)
    hands(page, None, s1)
    cone_on(xr_app, LEVEL_GID)
    end = add(o0, toward_head(o0, 0.3), 0.28)
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.alyx().holds.right")
    page.wait_for_timeout(200)
    move(page, 1, s1, aim_pose(end, rest), 110)
    fire(page, 1, "squeezeend")
    last = alyx_release(page)
    assert last["release"] == "pull", last
    # the catch point is the controller, kept 0.6-1.2 m from the eye along the same direction
    eye = [0, 1.6, 0]
    de = [end[i] - eye[i] for i in range(3)]
    dt = [last["to"][i] - eye[i] for i in range(3)]
    reach = max(0.6, min(1.2, math.hypot(*de))) / math.hypot(*de)
    want = [eye[i] + de[i] * reach for i in range(3)]
    assert 0.9 <= last["T"] <= 1.9, last
    assert math.dist(last["to"], want) < 0.05, (last, want)
    assert 0.6 - 1e-3 <= math.hypot(*dt) <= 1.2 + 1e-3, (last, want)
    assert page.evaluate(f"!!window.__xr.pulled()['{LEVEL_GID}']")
    assert body(page, LEVEL_GID)["flying"] is True
    xr_app.until(
        f"(() => {{ const b = {body_of(LEVEL_GID)};"
        " return !b.flying && Math.hypot(...b.v) < 0.01; })()",
        timeout=6000,
    )
    land = place(page, LEVEL_GID)
    assert math.dist(land, last["to"]) < 0.06, (land, last["to"])
    pending_done(xr_app)
    assert math.dist(page.evaluate(f"window.__xr.pulled()['{LEVEL_GID}'].pos"), land) < 0.06
    lines = page.evaluate("window.__xr.log(80)")
    assert any("alyx pull" in ln for ln in lines), "every decision is logged"


ARROW_JS = """async ([gid, a, b]) => {
  const read = () => ({ arrow: window.__xr.arrows().drawn[1],
    centre: window.__xr.body('group', gid).pos });
  let over = 0;
  window.__xrmockMove(1, a, b, 260).then(() => { over = performance.now(); });
  let seen = read();
  while (!over || performance.now() - over < 120) {
    await new Promise((r) => setTimeout(r, 10));
    seen = read();
    const d = seen.arrow;
    if (d && d.visible && d.on && d.last.dir[0] < -0.5) break;
  }
  return seen;
}"""


def test_in_alyx_and_gravity_the_trigger_drags_a_far_sphere_and_a_grip_draws_its_force(xr_app):
    """In Alyx (and Gravity) a trigger held on a far sphere is the precise ray drag (the sphere
    moves with the beam and lands where it is let go); the grip is the force gesture, and while it
    is held a force vector is drawn from the sphere's centre (a nudge to the left points left),
    gone within ~200 ms of the release."""
    page = enter(xr_app)
    for mode in ("alyx", "gravity"):
        set_aim(page, mode)
        c0 = place(page, LEVEL_GID)
        o = ORIGIN
        hands(page, None, aim_pose(o, c0))
        cone_on(xr_app, LEVEL_GID)
        page.wait_for_timeout(300)  # the hover is the new pointing (the cone keeps by hysteresis)
        # the trigger: the ray turns to a spot 0.4 m to the right: the sphere follows the beam
        fire(page, 1, "selectstart")
        to = [c0[0] + 0.4, c0[1], c0[2]]
        move(page, 1, aim_pose(o, c0), aim_pose(o, to), 500)
        # on the beam, at the distance it was grabbed at (a ray drag keeps the distance; the stick
        # pushes and pulls)
        beam_dir = norm3([to[j] - o[j] for j in range(3)])
        on_beam = add(o, beam_dir, math.dist(c0, o))
        xr_app.until(
            f"(() => {{ const b = {body_of(LEVEL_GID)}; const w = {json.dumps(on_beam)};"
            " return b.held && Math.hypot(b.pos[0] - w[0], b.pos[1] - w[1], b.pos[2] - w[2])"
            " < 0.05; })()",
            timeout=4000,
        )
        page.wait_for_timeout(300)  # still: the release is not a throw
        assert page.evaluate("window.__xr.beam(1)")["visible"] is True, "the beam shows"
        fire(page, 1, "selectend")
        rest = settled(xr_app, LEVEL_GID)
        assert math.dist(rest, on_beam) < 0.1, (mode, rest, on_beam)
        pending_done(xr_app)
        # the grip: hold, shift the hand 8 cm left: a nudge arrow to the left from the centre;
        # release: it fades out
        hands(page, None, aim_pose(o, rest))
        cone_on(xr_app, LEVEL_GID)
        fire(page, 1, "squeezestart")
        left = [o[0] - 0.08, o[1], o[2]]
        nudged = [rest[0] - 0.08, rest[1], rest[2]]
        # the arrow lives as long as the hand's last 180 ms show a motion: it is read in the page,
        # at its first moment on while the hand moves
        seen = page.evaluate(ARROW_JS, [LEVEL_GID, aim_pose(o, rest), aim_pose(left, nudged)])
        d, centre = seen["arrow"], seen["centre"]
        assert d and d["visible"] and d["on"] and d["last"]["dir"][0] < -0.5, (mode, seen)
        assert math.dist(d["last"]["origin"], centre) < 0.05, (d, centre)
        fire(page, 1, "squeezeend")
        page.wait_for_timeout(350)
        assert page.evaluate("window.__xr.arrows()")["drawn"][1]["visible"] is False
        settled(xr_app, LEVEL_GID)
        pending_done(xr_app)
