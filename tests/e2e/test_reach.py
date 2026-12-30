"""What can be reached in a live session: a sphere crowded out to a faint symbol, agents inside a
sphere from afar and in the user space, the agent size cap in a big sphere and the padding of a tiny
sphere's agent."""

import json
import math

import pytest

from e2e.livekit import (
    add,
    chat_closed,
    chat_open,
    click,
    fire,
    hands,
    hover,
    move,
    move_both,
    near_pose,
    norm,
    press_panel,
    ray_agent,
    set_aim,
    still,
)
from e2e.roomkit import aim_pose, pose
from e2e.spherekit import (
    GID,
    coast,
    drags,
    enter,
    group_of,
    model,
    opposite,
    settled,
    shell_spot,
    two_hands_on,
    two_move,
)
from e2e.test_immerse import group_in_the_user_space
from e2e.xrapp import IDLE, body, chat_panel, drawn, gid_of

pytestmark = pytest.mark.e2e

# agent.maxM 0.14 m over the fixture's agent radius of 0.05 m
CAP = 0.14 / 0.05
MENU_HIDE = "window.__xr.press('xr-menu', 'hide')"


def scale_of(page, gid=GID):
    return body(page, gid)["s"]


def test_a_faint_symbol_can_still_be_pointed_at_and_pulled(xr_app):
    """A group crowded out by a scaled-up sphere is a faint symbol: the ray still finds it and a
    flick brings it close."""
    page = enter(xr_app, menu=True)
    m = model(page)
    g = group_of(m, GID)
    victim = next(x for x in m["groups"] if x["id"] != GID)
    # grow the sphere of GID until it touches the victim, with both hands, released at that scale
    need = (math.dist(g["pos"], victim["pos"]) - victim["r"] + 0.1) / g["r"]
    _c, left, right = two_hands_on(xr_app, GID)
    far_left = add(g["pos"], [left[i] - g["pos"][i] for i in range(3)], need)
    far_right = add(g["pos"], [right[i] - g["pos"][i] for i in range(3)], need)
    two_move(page, far_left, far_right, 200)
    page.wait_for_timeout(300)
    fire(page, 1, "squeezeend")
    fire(page, 0, "squeezeend")
    vid = victim["id"]
    xr_app.until(f"window.__xr.faded().includes({json.dumps(vid)})", timeout=3000)
    # the left hand out of the way, the menu hidden; the right ray points at the symbol from beside
    # the head
    page.evaluate(MENU_HIDE)
    at = body(page, vid)["pos"]
    spot = start = None
    for cand in (
        [0.15, 1.45, -0.1],
        [0.0, 1.2, 0.15],
        [-0.25, 1.3, 0.2],
        [0.3, 1.0, 0.25],
        [0.0, 1.7, 0.3],
    ):
        to = [at[i] - cand[i] for i in range(3)]
        first = aim_pose(cand, at)
        hands(page, None, first)
        page.wait_for_timeout(250)
        found = page.evaluate(
            "([o, d, v]) => { const h = window.__xr.pickAt(o, d);"
            " return !window.__xr.near().targets.right && h.kind === 'group' && h.id === v; }",
            [cand, to, vid],
        )
        if found:
            spot, start = cand, first
            break
    assert spot is not None, "no spot where the ray finds the symbol and the hand touches nothing"
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(120)
    toward = norm([0 - spot[0], 1.6 - spot[1], 0 - spot[2]])
    end = add(spot, toward, 0.3)
    move(page, 1, start, aim_pose(end, at), 110)
    xr_app.until(f"!!window.__xr.pulled()[{json.dumps(vid)}]", timeout=4000)
    fire(page, 1, "squeezeend")
    # pulled: its full look is back
    xr_app.until(f"!window.__xr.faded().includes({json.dumps(vid)})", timeout=3000)


def test_from_afar_agents_inside_a_sphere_are_never_targets_and_in_the_user_space_they_win(
    xr_app,
):
    """Through the headset input path in Ray, Gravity and Alyx. From about 3 m an agent inside its
    sphere is never the hover, never opened, never dragged: trigger and grip both take the sphere.
    Pulled into the user space: the ray on the agent opens it (trigger) or drags it (grip), the ray
    on the glass beside it is the group. Sent away again: the agents are unreachable at once, and
    the sphere is grabbable by its glass right away."""
    page = enter(xr_app)
    gid = gid_of(page, IDLE)
    origin = [0.1, 1.3, -0.2]
    agent_js = f"window.__xr.agentOpen({json.dumps(IDLE)})"
    chat_of = f"window.__xr.panels().some(x => x.kind === 'chat' && x.agent === '{IDLE}')"
    for mode in ("ray", "gravity", "alyx"):
        set_aim(page, mode)
        at = drawn(page, "agent", IDLE)
        assert not page.evaluate("g => window.__xr.userSpace(g)", gid)
        hands(page, None, aim_pose(origin, at))
        page.wait_for_timeout(400)
        assert hover(page)["kind"] == "group", mode
        assert not page.evaluate(agent_js)
        if mode != "ray":
            target = page.evaluate("window.__xr.grav().targets.right") or {}
            assert target.get("kind") != "agent", mode
        click(page, 1)
        page.wait_for_timeout(200)
        assert not page.evaluate(chat_of), mode
        # the grip takes the sphere (a drag of the group, or the lock of the group), never the
        # agent
        fire(page, 1, "squeezestart")
        page.wait_for_timeout(150)
        kinds = [d["kind"] for d in drags(page).values()]
        for holds in ("grav", "alyx"):
            kinds += [h["kind"] for h in page.evaluate(f"window.__xr.{holds}().holds").values()]
        assert kinds and all(k == "group" for k in kinds), (mode, kinds)
        fire(page, 1, "squeezeend")
        page.wait_for_timeout(400)
    # into the user space: the agent wins over the glass
    set_aim(page, "ray")
    page.evaluate("g => window.__xr.pull('group', g)", gid)
    xr_app.until(f"window.__xr.userSpace({json.dumps(gid)})", timeout=6000)
    coast(page, 1500)
    still(xr_app, gid)  # a pulled sphere swings back and forth before it stays
    for mode in ("ray", "gravity", "alyx"):
        set_aim(page, mode)
        at = drawn(page, "agent", IDLE)
        hands(page, None, aim_pose(origin, at))
        page.wait_for_timeout(400)
        assert ray_agent(page) == IDLE, mode
        click(page, 1)
        chat_open(xr_app, IDLE)
        press_panel(page, chat_panel(xr_app, IDLE)["id"], "close")
        chat_closed(xr_app, IDLE)
        at = drawn(page, "agent", IDLE)  # an opened chat may have spread the group
        # from outside the agent's padding the grip takes the sphere; within it, the agent
        hands(page, None, aim_pose(origin, at))
        page.wait_for_timeout(300)
        grab = page.evaluate("window.__xr.grabTarget('right')") or {}
        assert grab.get("kind") == "group", ("grip from afar", mode)
        hands(page, None, near_pose(at, origin))
        xr_app.until(f"(window.__xr.near().targets.right || {{}}).id === '{IDLE}'", timeout=3000)
        fire(page, 1, "squeezestart")
        page.wait_for_timeout(200)
        near = page.evaluate("window.__xr.near()")
        assert (near["grabs"].get("right") or {}).get("kind") == "agent", (mode, near)
        page.evaluate("window.__xr.ev({ t: 'cancel', hand: 'right' })")
        fire(page, 1, "squeezeend")
        page.wait_for_timeout(300)
        # the glass beside the agent (no agent on the ray): the group
        b = body(page, gid)
        r = b["r"] * b["s"]
        side = [b["pos"][0] + r * 0.9, b["pos"][1] - r * 0.3, b["pos"][2]]
        hands(page, None, aim_pose(origin, side))
        page.wait_for_timeout(400)
        hv = hover(page)
        assert hv["kind"] == "group" and hv["id"] == gid, (mode, hv)
    # sent away: the agents are unreachable at once, the sphere is a target again
    set_aim(page, "ray")
    page.evaluate("g => window.__xr.unpull('group', g)", gid)
    xr_app.until(f"!window.__xr.userSpace({json.dumps(gid)})", timeout=6000)
    assert not page.evaluate(agent_js)
    settled(xr_app, gid, timeout=25000)  # the weak home spring takes a while
    at = drawn(page, "agent", IDLE)
    hands(page, None, aim_pose(origin, at))
    page.wait_for_timeout(400)
    assert hover(page)["kind"] == "group"
    fire(page, 1, "squeezestart")
    xr_app.until("Object.values(window.__xr.drags().drag).some(d => d.kind === 'group')", 3000)
    fire(page, 1, "squeezeend")


def test_the_agent_size_is_capped_inside_a_big_sphere_and_unchanged_below_the_cap(xr_app):
    """The sphere scales without bound, an agent's own drawn and hit radius stops at
    sphere.agentMaxM."""
    page, m, g = group_in_the_user_space(xr_app)
    model_r = {a["id"]: a["r"] for a in m["agents"] if a["gid"] == GID}
    assert model_r

    def radii():
        return {
            c["id"]: c["r"]
            for c in page.evaluate("window.__xr.cands()")
            if c["kind"] == "agent" and c["id"] in model_r
        }

    s0 = scale_of(page)  # a pulled sphere sits at its workspace scale
    for ref, r in radii().items():
        assert abs(r - model_r[ref] * s0) < 1e-3, (ref, r, model_r[ref], s0)  # nothing changed
    c = g["pos"]
    left = shell_spot(m, g)
    right = opposite(c, left)
    hands(page, pose(*left), pose(*right))
    xr_app.until(
        "(() => { const n = window.__xr.near(); return !!(n.targets.left && n.targets.right); })()",
        timeout=4000,
    )
    fire(page, 0, "squeezestart")
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.near().pinch", timeout=3000)

    def spread(k, ms=200):
        a = [c[i] + (left[i] - c[i]) * k for i in range(3)]
        b = [c[i] + (right[i] - c[i]) * k for i in range(3)]
        two_move(page, a, b, ms)
        page.wait_for_timeout(250)

    spread(max(1.15, 0.8 * CAP / s0))  # below the cap: the drawn radius follows the sphere
    s4 = scale_of(page)
    assert s0 < s4 < CAP, (s0, s4)
    for ref, r in radii().items():
        assert abs(r - model_r[ref] * s4) < 2e-3, (ref, r, model_r[ref] * s4)
    spread(12)  # above it: the sphere is about 10x, the agents are not
    s10 = scale_of(page)
    assert s10 > CAP + 1, s10
    for ref, r in radii().items():
        assert abs(r - model_r[ref] * CAP) < 2e-3, (ref, r, model_r[ref] * CAP)
        assert r < model_r[ref] * s10 - 0.05  # capped, not the 10x it would be
    fire(page, 1, "squeezeend")
    fire(page, 0, "squeezeend")


def test_a_tiny_spheres_agent_is_taken_when_touched_not_from_3_cm(xr_app):
    """The tip and grab padding is relative to the drawn agent radius: in a sphere pinched down to
    its smallest size an agent 3 cm off its orb is not the tip's target; touching it is."""
    page, m, g = group_in_the_user_space(xr_app)
    c = g["pos"]
    left = shell_spot(m, g)
    right = opposite(c, left)
    hands(page, pose(*left), pose(*right))
    xr_app.until(
        "(() => { const n = window.__xr.near(); return !!(n.targets.left && n.targets.right); })()",
        timeout=4000,
    )
    fire(page, 0, "squeezestart")
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.near().pinch", timeout=3000)
    k = 0.12
    a = [c[i] + (left[i] - c[i]) * k for i in range(3)]
    b = [c[i] + (right[i] - c[i]) * k for i in range(3)]
    move_both(page, pose(*left), pose(*a), pose(*right), pose(*b), 400)
    page.wait_for_timeout(300)
    fire(page, 1, "squeezeend")
    fire(page, 0, "squeezeend")
    hands(page, None, None)
    page.wait_for_timeout(600)
    ball = body(page, GID)
    assert ball["s"] < 0.5, ball["s"]
    mine = {x["id"] for x in model(page)["agents"] if x["gid"] == GID}
    target = next(
        x for x in page.evaluate("window.__xr.cands()") if x["kind"] == "agent" and x["id"] in mine
    )
    assert target["r"] < 0.03, target
    # radially out of the sphere (no neighbour there)
    out = norm([target["pos"][i] - ball["pos"][i] for i in range(3)])

    def put(off):
        q = add(target["pos"], out, target["r"] + off)
        hands(page, None, aim_pose(q, [q[0], q[1] + 1, q[2]]))

    put(0.03)
    page.wait_for_timeout(500)
    t = page.evaluate("window.__xr.tip('right')")
    assert not (t and t.get("kind") == "agent"), ("3 cm off a tiny agent: not selected", t, target)
    put(0.002)
    xr_app.until(f"(window.__xr.tip('right') || {{}}).id === {json.dumps(target['id'])}", 4000)
