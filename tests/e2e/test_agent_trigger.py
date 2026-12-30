"""The trigger and the grip on an agent: the trigger opens its chat in every aim, the grip takes
only what its padding allows, and a new group comes only from a grip drag out of its sphere."""

import math

import pytest

from e2e.livekit import (
    NEWGROUP,
    add,
    chat_closed,
    chat_open,
    click,
    fire,
    focus_group_of,
    hands,
    hover,
    live,
    near_pose,
    norm,
    pad_reach,
    press_panel,
    ray_agent,
    set_aim,
    shifted,
    sub,
)
from e2e.roomkit import aim_pose
from e2e.xrapp import IDLE, chat_panel, gid_of

pytestmark = pytest.mark.e2e

AIMS = ("ray", "gravity", "alyx")
ORIGIN = [0.1, 1.3, -0.2]
# the right trigger pressed for `ms`; with a pose the ray moves there as soon as it is down
PRESS_AND_SLIP = """async ([ms, pose]) => {
  window.__xrmockFire(1, 'selectstart');
  if (pose) window.__xrmockPoses = [null, pose];
  await new Promise((r) => setTimeout(r, ms));
  window.__xrmockFire(1, 'selectend');
}"""


def drawn_at(page, ref=IDLE):
    return page.evaluate("r => window.__xr.drawnAt('agent', r)", ref)


def close_chat(app, ref=IDLE):
    cid = chat_panel(app, ref)["id"]
    press_panel(app.page, cid, "close")
    chat_closed(app, ref)


def test_the_trigger_on_an_agent_opens_its_chat_and_only_a_grip_drag_out_makes_a_group(xr_app):
    """In Ray, Gravity and Alyx a trigger press on an agent inside its sphere, even held 0.7 s,
    opens its chat and never the new-group flow. The grip drag released inside the sphere makes no
    new group; released well outside every sphere it does."""
    page = live(xr_app)
    # from afar the ray targets the agent's sphere; a trigger click focuses it, then its agents
    # are targets
    focus_group_of(xr_app, IDLE, ORIGIN)
    for mode in AIMS:
        set_aim(page, mode)
        a = drawn_at(page)  # the agents turn slowly with the glass's layers: aim at where it is
        # an item at the controller tip is the hand's target, so the ray starts where the tip
        # touches nothing
        for k in (1.0, 1.6, 0.7, 2.2, 0.45):
            origin = add(a, sub(ORIGIN, a), k)
            hands(page, None, aim_pose(origin, a))
            page.wait_for_timeout(350)
            if page.evaluate("window.__xr.tip('right')") is None:
                break
        page.wait_for_timeout(50)
        fire(page, 1, "selectstart")
        page.wait_for_timeout(700)
        fire(page, 1, "selectend")
        chat_open(xr_app, IDLE)
        page.wait_for_timeout(300)
        assert not page.evaluate(NEWGROUP), mode
        close_chat(xr_app)
    set_aim(page, "ray")
    # the grip drag from within the agent's grab padding, released in its own sphere (a few cm)
    start = near_pose(drawn_at(page), ORIGIN)
    hands(page, None, start)
    xr_app.until(f"(window.__xr.near().targets.right || {{}}).id === '{IDLE}'", timeout=4000)
    fire(page, 1, "squeezestart")
    page.evaluate(
        "([x, y]) => window.__xrmockMove(1, x, y, 300)", [start, shifted(start, [0.04, 0, 0])]
    )
    page.wait_for_timeout(350)
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(500)
    assert not page.evaluate(NEWGROUP)
    # released far outside every sphere: the new-group flow
    start = near_pose(drawn_at(page), ORIGIN)
    hands(page, None, start)
    xr_app.until(f"(window.__xr.near().targets.right || {{}}).id === '{IDLE}'", timeout=4000)
    fire(page, 1, "squeezestart")
    far = shifted(start, [-1.6, 0.9, 0.6])
    page.evaluate("([x, y]) => window.__xrmockMove(1, x, y, 400)", [start, far])
    page.wait_for_timeout(450)
    fire(page, 1, "squeezeend")
    xr_app.until(NEWGROUP, timeout=4000)


def test_a_quick_trigger_opens_the_chat_even_when_the_ray_slips_onto_the_sphere(xr_app):
    """The same input path as a headset trigger in every aim. Pressing jerks the controller: the
    ray leaves the small orb for its sphere before the release, and the chat opens anyway. A press
    held 0.6 s that carried the agent nowhere is still the click; nothing is dropped, no group."""
    page = live(xr_app)
    focus_group_of(xr_app, IDLE, ORIGIN)
    for mode in AIMS:
        set_aim(page, mode)
        for hold_ms, slip in ((90, 0.09), (600, 0.0)):
            a = drawn_at(page)  # it turns slowly with its layer: aim where it is now
            hands(page, None, aim_pose(ORIGIN, a))
            page.wait_for_timeout(300)
            assert ray_agent(page) == IDLE, mode
            slipped = aim_pose(ORIGIN, [a[0] + slip, a[1] - slip / 2, a[2]]) if slip else None
            # timed inside the page: a press stretched past 350 ms is a hold, not the quick one
            page.evaluate(PRESS_AND_SLIP, [hold_ms, slipped])
            chat_open(xr_app, IDLE)
            page.wait_for_timeout(200)
            assert not page.evaluate(NEWGROUP), (mode, hold_ms)
            assert page.evaluate("window.__xr.selectedGroup()") is not None, (
                "the release did not deselect or select another group"
            )
            close_chat(xr_app)


def test_an_agent_is_grabbed_only_within_its_padding_and_the_trigger_still_opens_its_chat(xr_app):
    """In the user space the ray on an agent from outside its grab padding highlights the group
    and the grip takes the group; inside the padding (0.15 m) the agent is highlighted and the
    grip takes it. The trigger from outside the padding still opens its chat and moves nothing."""
    padding = 0.15
    page = live(xr_app)
    gid = gid_of(page, IDLE)
    focus_group_of(xr_app, IDLE, ORIGIN)

    def aim_outside():
        a = drawn_at(page)
        origin = [a[0] + 0.15, a[1] - 0.15, a[2] + 0.3]
        hands(page, None, aim_pose(origin, a))
        page.wait_for_timeout(150)
        return a, origin

    # the layers keep turning slowly, so the aim is taken from where the agent is drawn now and
    # renewed until the ray is on it
    for _ in range(12):
        a, origin = aim_outside()
        if (hover(page) or {}).get("agent") == IDLE:
            break
    assert math.dist(origin, a) > padding + 0.1
    hv = hover(page)
    assert hv["kind"] == "group" and hv["id"] == gid, hv
    assert hv.get("agent") == IDLE, ("outside the padding the hit is the sphere, carrying it", hv)
    target = page.evaluate("window.__xr.grabTarget('right')")
    assert target["kind"] == "group" and target["id"] == gid, target
    assert (page.evaluate("window.__xr.near().targets.right") or {}).get("kind") != "agent"

    def rel():
        group = page.evaluate("g => window.__xr.drawnAt('group', g)", gid)
        return sub(drawn_at(page), group)

    before = rel()
    click(page, 1, 80)
    chat_panel(xr_app, IDLE)
    assert math.dist(rel(), before) < 0.04, "the agent did not move in its sphere"
    # the grip there takes the group. A single grip on a sphere in the user space waits for a
    # move or a pause (400 ms) before it takes it
    fire(page, 1, "squeezestart")
    xr_app.until("!!(window.__xr.near().grabs.right || window.__xr.drags().drag.right)", 4000)
    held = page.evaluate("window.__xr.near().grabs.right || window.__xr.drags().drag.right")
    assert held["kind"] == "group" and held["id"] == gid, held
    page.evaluate("window.__xr.ev({ t: 'cancel', hand: 'right' })")
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(1200)
    # inside the padding: 0.1 m from the centre (at most 1.5 drawn radii), pointing at it
    a = drawn_at(page)
    k = pad_reach(page, "agent", IDLE, 0.1) / 0.1
    origin = [a[0] + 0.03 * k, a[1] - 0.03 * k, a[2] + 0.09 * k]
    assert math.dist(origin, a) <= padding, norm(sub(origin, a))
    hands(page, None, aim_pose(origin, a))
    xr_app.until("(window.__xr.near().targets.right || {}).kind === 'agent'", timeout=4000)
    target = page.evaluate("window.__xr.grabTarget('right')")
    assert target["kind"] == "agent" and target["id"] == IDLE, target
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.near().grabs.right", timeout=4000)
    held = page.evaluate("window.__xr.near().grabs.right")
    assert held["kind"] == "agent" and held["id"] == IDLE, held
    page.evaluate("window.__xr.ev({ t: 'cancel', hand: 'right' })")
    fire(page, 1, "squeezeend")
