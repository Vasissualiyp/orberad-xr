"""What stays in the room: the menu, the panels, the group spheres and the room tip."""

import json

import pytest

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    AGENT,
    MOVED,
    api_xr,
    create_room,
    dist,
    do_calibrate,
    enter_ar,
    fetch_room,
    hand_select,
    install_mock,
    leave,
    open_start,
    plugin_env,
    pose,
    room_app,
    set_rooms_cfg,
    touch,
    w_of_local_place,
    wait_room,
    wait_wizard,
)

pytestmark = pytest.mark.e2e


def _put_menu_down(app, pos):
    """The menu is put at `pos` and dropped by a real near grab of the right hand (grip), so the
    drop path runs (savePlace)."""
    p = app.page
    app.until(
        "(window.__xr.log(300) || []).some(l => l.includes('initial yaw'))", timeout=8000
    )  # the menu is reset once at frame 8
    p.evaluate("window.__xr.menu().show()")
    p.evaluate("pl => window.__xr.menuSetPlace(pl)", {"pos": pos, "rot": [0, 0, 0, 1]})
    hand = [pos[0], pos[1], pos[2] + 0.04]
    p.evaluate("m => { window.__xrmockPoses = [null, m]; }", pose(*hand))
    app.until("(window.__xr.near().targets.right || {}).kind === 'panel'", timeout=6000)
    p.evaluate("window.__xrmockFire(1, 'squeezestart')")
    app.until("!!window.__xr.near().grabs.right", timeout=3000)
    p.wait_for_timeout(150)
    p.evaluate(
        "([a, b]) => window.__xrmockMove(1, a, b, 200)",
        [pose(*hand), pose(hand[0] + 0.05, hand[1], hand[2])],
    )
    p.evaluate("window.__xrmockFire(1, 'squeezeend')")
    p.wait_for_timeout(300)
    return p.evaluate("window.__xr.menuPlace()")["pos"]


def _aligned_room_with_a_saved_menu(app):
    install_mock(app, rooms={"features": ["local-floor"]})
    open_start(app)
    rid = create_room(app, "Room A")
    enter_ar(app)
    do_calibrate(app, rid, "create")
    local = _put_menu_down(app, [1.5, 1.25, -0.75])
    room = wait_room(app, rid, lambda r: bool((r.get("places") or {}).get("menu")), timeout=6000)
    return rid, local, room


def test_the_menu_stays_where_it_was_put_in_the_room(room_app):
    """the menu is dropped 1.5 m to the side in an aligned room; a new session (the origin moved)
    starts with the menu at the head's default and the Room page knows it has saved places; after
    Align (the same points) the menu is where it was left in the ROOM (within 1 cm), without any
    extra step."""
    rid, local, room = _aligned_room_with_a_saved_menu(room_app)
    w_before = w_of_local_place(room_app, local)
    assert room["places"]["menu"]["pos"] and "rot" in room["places"]["menu"]
    leave(room_app)
    room_app.page.wait_for_timeout(500)
    set_rooms_cfg(room_app, MOVED)
    open_start(room_app)
    enter_ar(room_app)
    room_app.until("window.__xr.rooms.status().code === 'unaligned'", timeout=8000)
    assert room_app.page.evaluate("window.__xr.rooms.hasPlaces()") is True
    room_app.page.evaluate("window.__xr.rooms.openPage('room')")
    room_app.until(
        "window.__xr.rooms.pageRows().some(t => t.includes('Align the room to see them where you "
        "left them'))",
        timeout=4000,
    )
    now = room_app.page.evaluate("window.__xr.menuPlace()")["pos"]
    assert dist(w_of_local_place(room_app, now), w_before) > 0.3, (
        "before the Align the menu is at its default"
    )
    do_calibrate(room_app, rid, "align")
    room_app.until(
        "(window.__xr.log(300) || []).some(l => l.includes('room places restored'))", timeout=6000
    )
    after = room_app.page.evaluate("window.__xr.menuPlace()")["pos"]
    assert dist(w_of_local_place(room_app, after), w_before) < 0.01, (w_before, after)


def test_reset_places_menu(room_app):
    """Room > Reset places > Reset menu: `places.menu` is gone (another saved place stays) and the
    menu is back at the head's default; Reset all then removes the last one on the server too (the
    client sends `places: {}`)."""
    rid, local, room = _aligned_room_with_a_saved_menu(room_app)
    w_before = w_of_local_place(room_app, local)
    dbg = {"pos": [-1.0, 1.25, -0.75], "rot": [0, 0, 0, 1]}
    assert room_app.page.evaluate(
        "([k, pl, w]) => window.__xr.rooms.savePlace(k, pl, w)", ["debug", dbg, 0.6]
    )
    wait_room(
        room_app, rid, lambda r: set(r.get("places") or {}) == {"menu", "debug"}, timeout=6000
    )
    room_app.page.evaluate("window.__xr.rooms.press('room', 'room-reset')")
    room_app.page.evaluate("window.__xr.rooms.press('room', 'reset-menu')")
    room = wait_room(room_app, rid, lambda r: set(r.get("places") or {}) == {"debug"}, timeout=6000)
    assert room["places"]["debug"]["w"] == 0.6
    room_app.page.wait_for_timeout(300)
    now = room_app.page.evaluate("window.__xr.menuPlace()")["pos"]
    assert dist(w_of_local_place(room_app, now), w_before) > 0.3, "back at the head's default"
    assert room_app.page.evaluate("window.__xr.rooms.hasPlaces()") is True
    room_app.page.evaluate("window.__xr.rooms.press('room', 'room-reset')")
    room_app.page.evaluate("window.__xr.rooms.press('room', 'reset-all')")
    wait_room(room_app, rid, lambda r: "places" not in r, timeout=6000)
    room_app.page.wait_for_timeout(300)
    assert room_app.page.evaluate("window.__xr.rooms.hasPlaces()") is False


def test_no_room_selected_writes_nothing_new(room_app):
    """no room selected: moving the menu writes no room op, and a layout save has exactly the usual
    keys."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    enter_ar(room_app, expect_rooms=False)
    p = room_app.page
    posts = []
    p.on("request", lambda r: posts.append(r) if r.method == "POST" else None)
    _put_menu_down(room_app, [1.5, 1.25, -0.75])
    p.evaluate(
        "([gid]) => window.__xr.layoutOp({ op: 'place-group', gid, place: { pos: [0.5, 1.6, -2], "
        "rot: [0, 0, 0, 1], space: 'local-floor' } })",
        [room_app.page.evaluate("window.__xr.model().groups[0].id")],
    )
    room_app.until("window.__xr.pending() === 0", timeout=5000)
    assert not room_app.room_writes()
    lay = [r for r in posts if "/api/x/xr/layouts/" in r.url]
    assert lay, [r.url for r in posts]
    keys = set(lay[-1].post_data_json)
    assert keys <= {
        "expect_rev",
        "home",
        "background",
        "groups",
        "agents",
        "panels",
        "pulled",
        "projects",
    }, keys
    assert "places" not in api_xr(room_app).get("layout", {})


def test_the_room_tip_is_the_ray_origin_for_a_controller_with_fingers(room_app):
    """the controllers carry an XRHand whose index-tip joint is 6 cm behind the ray origin. A point
    placed in the create wizard is at the controller's end (the ray origin + the drawn beam's start
    offset, room.tipFwd), never at the finger joint; the log has `room tip left src ray` with a dist
    value and the hook returns that line."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    create_room(room_app, "Room A")
    room_app.page.evaluate("() => { window.__xrmockHands = [true, true]; }")
    enter_ar(room_app)
    p = room_app.page
    wait_wizard(room_app, "create")
    pos = [0.25, 1.0, -0.5]
    m = pose(pos[0], pos[1], pos[2], pitch=-1.2)
    back = [m[8], m[9], m[10]]  # the pose's +Z: behind the ray
    joint = list(m)
    joint[12:15] = [pos[0] + 0.06 * back[0], pos[1] + 0.06 * back[1], pos[2] + 0.06 * back[2]]
    p.evaluate("j => { window.__xrmockJoints = [j, j]; }", joint)
    touch(room_app, pos)
    room_app.until("window.__xr.rooms.wizard().markers.length >= 1", timeout=4000)
    pt = p.evaluate("window.__xr.rooms.wizard().st.points[0].pos")
    fwd = [-back[0], -back[1], -back[2]]
    tip_fwd = p.evaluate("window.__xr.tunedTable('room.tipFwd')") or 0
    want = [pos[i] + fwd[i] * tip_fwd for i in range(3)]
    assert dist(pt, want) < 0.002, (
        "the point is at the ray origin (+ tipFwd), not at the finger",
        pt,
        want,
        tip_fwd,
    )
    assert dist(pt, joint[12:15]) > 0.05
    line = p.evaluate("window.__xr.tipLine()")
    assert line.startswith("room tip left src ray") and " dist " in line, line
    assert any("room tip left src ray" in ln for ln in p.evaluate("window.__xr.log(200)"))


def test_a_room_whose_pin_was_never_set_is_pinned(room_app):
    """a room created without `pin.set` is pinned for everything: a dropped chat is saved in room
    space; after the Pin chats button is switched off (it writes `set: true`) the next chat is saved
    local."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    assert "set" not in (fetch_pin(room_app, rid))
    hand_select(room_app, AGENT)
    room_app.until(
        f"window.__xr.panels().some(p => p.kind === 'chat' && p.agent === {json.dumps(AGENT)})",
        timeout=8000,
    )
    room_app.until("window.__xr.pending() === 0", timeout=5000)

    def chats():
        return [
            x
            for x in room_app.page.evaluate("window.__xr.layout()")["panels"]
            if x.get("type") == "chat"
        ]

    assert chats()[0]["place"].get("space") == {"room": rid}, chats()
    room_app.page.evaluate("window.__xr.rooms.press('room', 'room-pin-chats')")
    room = wait_room(room_app, rid, lambda r: (r.get("pin") or {}).get("set") is True)
    assert room["pin"]["chats"] is False
    other = next(
        a["id"] for a in room_app.page.evaluate("window.__xr.model().agents") if a["id"] != AGENT
    )
    hand_select(room_app, other)
    room_app.until(
        f"window.__xr.panels().some(p => p.kind === 'chat' && p.agent === {json.dumps(other)})",
        timeout=8000,
    )
    room_app.until("window.__xr.pending() === 0", timeout=5000)
    second = next(x for x in chats() if x.get("agent") == other)
    assert (second["place"].get("space") or "local-floor") != {"room": rid}, second


def fetch_pin(app, rid):
    return (fetch_room(app, rid) or {}).get("pin") or {}


def test_a_two_hand_scale_survives_the_room_pin_and_one_grip_letting_go(room_app):
    """in an aligned room the group places are saved in room coordinates; the two-hand scale used to
    be dropped by that conversion, so the sphere sprang back to its old size when one of two grips
    let go (the saved place had no `scale`). Scale a group 1.8x with both grips, release one: the
    drawn scale stays (0.5 %), and the room-pinned place in the layout carries it."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    p = room_app.page
    room_app.until("window.__xr.model().groups.length > 0", timeout=8000)
    g = p.evaluate(
        "window.__xr.model().groups.find(x => x.id !== '_ungrouped') || "
        "window.__xr.model().groups[0]"
    )
    gid, c = g["id"], g["pos"]
    L0 = [c[0] + g["r"], c[1], c[2]]
    R0 = [c[0] - g["r"], c[1], c[2]]
    p.evaluate("ps => { window.__xrmockPoses = ps; }", [pose(*L0), pose(*R0)])
    room_app.until(
        "(() => { const n = window.__xr.near(); return !!(n.targets.left && n.targets.right); })()",
        timeout=4000,
    )
    p.evaluate("window.__xrmockFire(0, 'squeezestart')")
    p.evaluate("window.__xrmockFire(1, 'squeezestart')")
    room_app.until("!!window.__xr.near().pinch", timeout=3000)
    # the mock's first frames after the session bind have a grip pose only now and then: a pinch
    # that begins on such a frame holds the
    # sphere (by design: a dropout never moves it) and takes the hands as they are after 30 frames
    # ("rebase"). Moving the hands inside
    # that hold left the scale at 1 (a test race, 1 run in 3): wait for the rebase, then spread the
    # hands
    p.wait_for_timeout(150)
    if p.evaluate("(window.__xr.log(12) || []).some(l => /pinch .*\\(held\\)/.test(l))"):
        room_app.until(
            "(window.__xr.log(12) || []).some(l => /pinch .*rebase/.test(l))", timeout=4000
        )
    a = [c[0] + g["r"] * 1.8, c[1], c[2]]
    b = [c[0] - g["r"] * 1.8, c[1], c[2]]
    p.evaluate(
        "([a, b, ms]) => Promise.all([window.__xrmockMove(0, window.__xrmockPoses[0], a, ms), "
        "window.__xrmockMove(1, window.__xrmockPoses[1], b, ms)])",
        [pose(*a), pose(*b), 400],
    )
    p.wait_for_timeout(250)
    big = p.evaluate("gid => window.__xr.body('group', gid)", gid)
    assert abs(big["s"] - 1.8) < 0.05, "\n".join(
        [
            json.dumps(big),
            json.dumps(p.evaluate("window.__xr.near()")),
            *p.evaluate("window.__xr.log(40)"),
        ]
    )
    p.evaluate("window.__xrmockFire(0, 'squeezeend')")
    p.wait_for_timeout(1200)
    now = p.evaluate("gid => window.__xr.body('group', gid)", gid)
    assert abs(now["s"] - big["s"]) / big["s"] < 0.005, (big, now)
    p.evaluate("window.__xrmockFire(1, 'squeezeend')")
    room_app.until("window.__xr.pending() === 0", timeout=6000)
    saved = api_xr(room_app)["layout"]["groups"][gid]
    assert abs(saved["scale"] - big["s"]) / big["s"] < 0.005, saved
