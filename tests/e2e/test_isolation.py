"""What a room mode and the alignment wizard hide: the fleet and the chats are neither drawn nor
targets, and come back. With the sample kind and mode."""

import json
import math

import pytest

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    AGENT,
    hand_select,
    plugin_env,
    room_app,
    room_press,
)
from e2e.test_input import with_room
from e2e.test_zoom import double_grip, hand_pose
from e2e.xrapp import body, gid_of, into_user_space

pytestmark = pytest.mark.e2e


def fleet_hit(app):
    """What a ray from the head through the first group's sphere meets (the real picker)."""
    g = app.page.evaluate("window.__xr.model().groups[0]")
    head = [0.0, 1.6, 0.0]
    to = [g["pos"][i] - head[i] for i in range(3)]
    return app.page.evaluate("([o, d]) => window.__xr.pickAt(o, d)", [head, to])["kind"]


def pickable(app):
    """How many of a 5 x 5 fan of rays from the head, and of the rays at each group, meet a sphere,
    an agent or a project."""
    return app.page.evaluate(
        """() => { const xr = window.__xr; let n = 0;
          const hit = (d) => { const h = xr.pickAt([0, 1.6, 0], d);
            if (h && ['group', 'agent', 'project'].includes(h.kind)) n++; };
          for (let i = -2; i <= 2; i++)
            for (let j = -2; j <= 2; j++) hit([i * 0.45, j * 0.3 - 0.1, -1]);
          for (const x of xr.model().groups) hit([x.pos[0], x.pos[1] - 1.6, x.pos[2]]);
          return n; }"""
    )


def open_chat(app):
    hand_select(app, AGENT)
    there = f"p.kind === 'chat' && p.agent === {json.dumps(AGENT)}"
    app.until(f"window.__xr.panels().some(p => {there})")
    return app.page.evaluate(f"window.__xr.panels().find(p => {there}).id")


def hide_room_panel(app):
    """The menu and the Room panel out of the way of the rays."""
    app.page.evaluate(
        "() => { window.__xr.menu().hide(); window.__xr.rooms.press('room', 'close'); }"
    )
    app.until("!window.__xr.rooms.page()")


def isolation(app):
    return app.page.evaluate("window.__xr.isolation()")


def test_a_room_mode_hides_the_fleet_and_the_chats_and_exit_restores_them(room_app):
    page = room_app.page
    with_room(room_app)
    hide_room_panel(room_app)
    chat = open_chat(room_app)
    assert isolation(room_app)["mode"] == "none"
    assert fleet_hit(room_app) in ("group", "agent")
    assert room_press(room_app, "kind-plant") is True
    room_app.until("window.__xr.rooms.mode() === 'garden'")
    room_app.until("window.__xr.isolation().mode === 'garden'")
    hide_room_panel(room_app)  # this mode keeps the Room panel open
    iso = isolation(room_app)
    assert iso["fleet"] is True and chat in iso["panels"], iso
    # the menu, the Exit pill and the room pages are never isolated
    assert not any(p in iso["panels"] for p in ("xr-menu", "xr-exit")), iso
    assert iso["scene"] and iso["scene"]["fleet"] is True and chat in iso["scene"]["panels"], iso
    assert fleet_hit(room_app) == "none", "a hidden fleet is not targetable"
    # render level: the fleet root, the hover tag and the chat mesh are not drawn
    info = iso["info"]
    assert info["fleet"] is False and info["tag"] is False and info["panels"][chat] is False, info
    assert all(k["name"] == "kind-plant" for k in info["kinds"] if k["visible"]), info["kinds"]
    assert pickable(room_app) == 0, "nothing of the fleet is pickable"
    page.evaluate("window.__xr.rooms.setMode('none')")
    room_app.until("window.__xr.rooms.mode() === 'none'")
    room_app.until("window.__xr.isolation().mode === 'none'")
    iso = isolation(room_app)
    assert iso["panels"] == [] and iso["scene"] is None, iso
    assert fleet_hit(room_app) in ("group", "agent"), "restored"
    info = iso["info"]
    assert info["fleet"] is True and info["panels"][chat] is True, info
    assert all(k["visible"] for k in info["kinds"]), info
    assert pickable(room_app) > 0
    # the chat kept its place and content: still open
    assert page.evaluate(f"window.__xr.panels().some(p => p.id === {json.dumps(chat)})")


def test_a_sphere_held_when_a_mode_starts_is_let_go_where_it_is(room_app):
    page = room_app.page
    with_room(room_app)
    hide_room_panel(room_app)
    gid = page.evaluate("window.__xr.model().groups[0].id")
    home = body(page, gid)["pos"]
    page.evaluate(
        """gid => {
          const xr = window.__xr, h = xr.hitAt('group', gid);
          xr.ev({ t: 'hover', hand: 'right', hit: h,
            ray: { origin: [0, 1.4, 0.3], dir: [0, 0, -1] } });
          xr.ev({ t: 'squeezestart', hand: 'right' });
        }""",
        gid,
    )
    assert (page.evaluate("window.__xr.drags().drag") or {}).get("right"), "the ray drag started"
    # a held sphere goes to its hand's ray on a later frame: wait for that, then read it and
    # start the mode in one call, so no frame lies between
    away = f"Math.abs(window.__xr.body('group', {json.dumps(gid)}).pos[0] - ({home[0]})) > 0.5"
    room_app.until(away)
    before = page.evaluate(
        """g => { const p = window.__xr.body('group', g).pos.slice();
          window.__xr.rooms.setMode('garden'); return p; }""",
        gid,
    )
    room_app.until("window.__xr.isolation().mode === 'garden'")
    room_app.until("!(window.__xr.drags().drag || {}).right")
    page.wait_for_timeout(300)  # a released sphere that flew off would have moved by now
    after = body(page, gid)
    assert math.dist(before, after["pos"]) < 0.3, (before, after["pos"])
    assert not after["held"]


def test_the_alignment_wizard_shows_only_points_and_debug_objects_and_restores(room_app):
    page = room_app.page
    with_room(room_app)
    hide_room_panel(room_app)
    chat = open_chat(room_app)
    assert pickable(room_app) > 0
    assert room_press(room_app, "room-align") is True
    room_app.until("window.__xr.isolation().mode === 'align'")
    iso = isolation(room_app)
    assert iso["fleet"] is True and chat in iso["panels"], iso
    assert not any(p in iso["panels"] for p in ("xr-menu", "xr-exit")), iso
    info = iso["info"]
    assert info["fleet"] is False and info["panels"][chat] is False, info
    assert not any(k["visible"] for k in info["kinds"]), info
    assert pickable(room_app) == 0
    hide_room_panel(room_app)  # the Room panel may stand in the ray's way
    assert fleet_hit(room_app) == "none"
    page.evaluate("window.__xr.rooms.press('room', 'wiz-cancel')")
    room_app.until("window.__xr.isolation().mode === 'none'")
    info = page.evaluate("window.__xr.isolation().info")
    assert info is None or info["fleet"] is True
    assert pickable(room_app) > 0
    assert page.evaluate(f"window.__xr.panels().some(p => p.id === {json.dumps(chat)})")


def test_align_by_hand_is_not_isolated_and_keeps_every_kind_layer_visible(room_app):
    page = room_app.page
    with_room(room_app)
    page.evaluate("window.__xr.rooms.place('plant', [0.5, 0.75, -1.0])")
    room_app.until("(window.__plantsDrawn() || []).length === 1")
    assert room_press(room_app, "room-hand") is True
    room_app.until("window.__xr.rooms.hand().active === true")
    page.wait_for_timeout(400)  # the isolation is applied by the frame loop
    iso = isolation(room_app)
    assert iso["mode"] == "none" and iso["fleet"] is False and iso["scene"] is None, iso
    kinds = iso["info"]["kinds"]
    assert kinds and all(k["visible"] for k in kinds), kinds
    # (the plant itself is not drawn meanwhile: its kind needs an aligned room, and a room being
    # aligned by hand does not count as one)
    # the alignment wizard, by contrast, hides them (the pseudo mode align)
    page.evaluate("window.__xr.rooms.press('hand', 'hand-cancel')")
    room_app.until("window.__xr.rooms.hand().active === false")
    assert room_press(room_app, "room-align") is True
    room_app.until("window.__xr.isolation().mode === 'align'")
    assert not any(k["visible"] for k in isolation(room_app)["info"]["kinds"])
    page.evaluate("window.__xr.rooms.press('room', 'wiz-cancel')")
    room_app.until("window.__xr.isolation().mode === 'none'")


@pytest.mark.timeout(300)
def test_inside_an_expanded_sphere_a_room_mode_grip_never_swims_and_without_the_mode_it_does(
    room_app,
):
    """Standing inside an expanded group sphere, a grip on its empty inside swims; once a room mode
    hides the fleet the same grip neither swims nor walks the hidden sphere, and leaving the mode
    gives the swim back."""
    app, page = room_app, room_app.page
    with_room(app)
    # the menu and the Room page stand where the sphere is pulled to: their panels would take grips
    hide_room_panel(app)
    gid = gid_of(page, AGENT)
    into_user_space(app, gid)
    ball = body(page, gid)
    radius = ball["r"] * ball["s"]

    def items():
        cands = page.evaluate("window.__xr.cands()")
        return [(c["pos"], c.get("r", 0.05)) for c in cands if c["kind"] in ("agent", "project")]

    def clearance(q):
        return min([math.dist(q, a) - r for a, r in found] or [9])

    found = items()
    dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
    dirs += [[0.7, 0.7, 0], [-0.7, 0.7, 0], [0.7, 0, 0.7], [-0.7, 0, 0.7]]
    spots = [[ball["pos"][i] + radius * d[i] / math.hypot(*d) for i in range(3)] for d in dirs]
    page.evaluate(
        "ps => { window.__xrmockPoses = ps; }", [None, hand_pose(max(spots, key=clearance))]
    )
    app.until(
        "(() => { const n = window.__xr.near();"
        f" return !!n.targets.right && n.targets.right.id === {json.dumps(gid)}; }})()"
    )
    page.wait_for_timeout(350)  # apart from any grip before
    double_grip(page)
    app.until("!window.__xr.immerse().busy", timeout=10000)
    app.until(f"!!(window.__xr.placeOf({json.dumps(gid)}) || {{}}).immerse")
    page.evaluate("window.__xrmockFire(1, 'squeezeend')")
    page.evaluate("() => { window.__xrmockPoses = [null, null]; }")
    app.until("!!window.__xr.immerse().inside")
    big = body(page, gid)
    # a hand inside the sphere, away from every item and the head
    head = [0.0, 1.6, 0.0]
    found = items()
    cand = [
        [head[0] + 0.15 * i, head[1] + 0.15 * j, head[2] + 0.15 * k]
        for i in range(-4, 5)
        for j in range(-3, 4)
        for k in range(-4, 5)
    ]
    cand = [
        q
        for q in cand
        if math.dist(q, head) >= 0.3 and math.dist(q, big["pos"]) < 0.7 * big["r"] * big["s"]
    ]
    hand = max(cand, key=clearance)
    page.evaluate("() => window.__xr.rooms.setMode('garden')")
    app.until("window.__xr.isolation().mode === 'garden'", timeout=10000)
    hide_room_panel(app)
    page.evaluate("ps => { window.__xrmockPoses = ps; }", [None, hand_pose(hand)])
    page.wait_for_timeout(450)
    pos0 = body(page, gid)["pos"]
    to = [hand[0], hand[1], hand[2] + 0.3]
    page.evaluate(
        "async ([a, b]) => { window.__xrmockFire(1, 'squeezestart');"
        " await window.__xrmockMove(1, a, b, 300); }",
        [hand_pose(hand), hand_pose(to)],
    )
    page.wait_for_timeout(300)  # a swim would have started
    assert page.evaluate("window.__xr.swim()") is None, "no swim while the mode hides the fleet"
    assert not page.evaluate("window.__xr.immerse().busy")
    assert math.dist(pos0, body(page, gid)["pos"]) < 0.02, "the hidden sphere did not move"
    page.evaluate("window.__xrmockFire(1, 'squeezeend')")
    # without the mode the same grip swims (the control: the hand really is on the empty inside)
    page.evaluate("window.__xr.rooms.setMode('none')")
    app.until("window.__xr.isolation().mode === 'none'")
    hide_room_panel(app)
    page.evaluate("ps => { window.__xrmockPoses = ps; }", [None, hand_pose(hand)])
    page.wait_for_timeout(450)
    page.evaluate("window.__xrmockFire(1, 'squeezestart')")
    app.until("!!window.__xr.swim()")
    page.evaluate("window.__xrmockFire(1, 'squeezeend')")
