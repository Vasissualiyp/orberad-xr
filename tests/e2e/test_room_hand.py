"""Aligning a room by hand: one object, the whole frame, and what is kept."""

import math

import pytest

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    BASE,
    api_post,
    create_room,
    dist,
    do_calibrate,
    enter_ar,
    fetch_room,
    install_mock,
    leave,
    open_start,
    plugin_env,
    pose,
    room_app,
    room_ro_app,
    set_poses,
    set_rooms_cfg,
    touch,
    w_of_room_place,
    wait_room,
    wait_wizard,
)

pytestmark = pytest.mark.e2e


def _enter_hand(app):
    app.page.evaluate("() => window.__xr.rooms.press('room', 'room-hand')")
    app.until("window.__xr.rooms.hand().active === true", timeout=5000)


def _done_hand(app):
    app.page.evaluate("() => window.__xr.rooms.press('hand', 'hand-done')")
    app.until("window.__xr.rooms.hand().active === false", timeout=5000)


def _rot_y(v, yaw):
    c, s = math.cos(yaw), math.sin(yaw)
    return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]


def _rigid_delta(p, p0, p1, yaw):
    v = [p[0] - p0[0], p[1] - p0[1], p[2] - p0[2]]
    r = _rot_y(v, yaw)
    return [r[0] + p1[0], r[1] + p1[1], r[2] + p1[2]]


def _t_diff(a, b):
    return max(abs(x - y) for k in "qt" for x, y in zip(a[k], b[k], strict=True))


def _place_cube(app, rid, wpos):
    app.page.evaluate("p => window.__xr.rooms.place('cube', p)", wpos)
    room = wait_room(app, rid, lambda r: len(r.get("objects") or []) == 1, timeout=6000)
    return room["objects"][0]


def _manual_frame_move(app, rid, wpos):
    """Create + calibrate a room, place a cube and drag the whole frame by hand; returns (room, obj,
    old T)."""
    install_mock(app, rooms={"features": ["local-floor"]})
    open_start(app)
    rid = create_room(app, rid)
    enter_ar(app)
    do_calibrate(app, rid, "create")
    ob = _place_cube(app, rid, wpos)
    app.page.wait_for_timeout(300)
    _enter_hand(app)
    p0 = [1.0, 1.0, -1.0]
    set_poses(app, pose(*p0, yaw=0.0), None)
    app.page.wait_for_timeout(150)
    app.page.evaluate("window.__xrmockFire(0, 'squeezestart')")
    app.until("window.__xr.rooms.hand().grabs.left === 'frame'", timeout=4000)
    p1 = [1.1, 1.0, -1.0]
    set_poses(app, pose(*p1, yaw=math.radians(8)), None)
    app.page.wait_for_timeout(200)
    app.page.evaluate("window.__xrmockFire(0, 'squeezeend')")
    app.until("window.__xr.rooms.hand().grabs.left === null", timeout=4000)
    _done_hand(app)
    room = wait_room(
        app,
        rid,
        lambda r: (
            r.get("manual") is not None and (r.get("aligned") or {}).get("strategy") == "manual"
        ),
        timeout=8000,
    )
    return room, ob, p0, p1


def test_hand_moves_one_object(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    wpos = [0.5, 0.75, -0.5]
    before = _place_cube(room_app, rid, wpos)
    old_pos = list(before["pos"])
    old_strategy = (fetch_room(room_app, rid).get("aligned") or {}).get("strategy")
    room_app.page.wait_for_timeout(300)
    _enter_hand(room_app)
    set_poses(room_app, pose(*wpos, yaw=0.0), None)
    room_app.page.wait_for_timeout(150)
    room_app.page.evaluate("window.__xrmockFire(0, 'squeezestart')")
    room_app.until("window.__xr.rooms.hand().grabs.left === 'object'", timeout=4000)
    moved = [wpos[0] + 0.2, wpos[1], wpos[2]]
    set_poses(room_app, pose(*moved, yaw=0.0), None)
    room_app.page.wait_for_timeout(200)
    room_app.page.evaluate("window.__xrmockFire(0, 'squeezeend')")
    room_app.until("window.__xr.rooms.hand().grabs.left === null", timeout=4000)
    _done_hand(room_app)
    room = wait_room(
        room_app,
        rid,
        lambda r: abs((r["objects"][0]["pos"][0]) - old_pos[0]) > 0.01,
        timeout=8000,
    )
    new_pos = room["objects"][0]["pos"]
    assert abs((new_pos[0] - old_pos[0]) - 0.2) <= 0.001, (old_pos, new_pos)
    assert abs(new_pos[1] - old_pos[1]) <= 0.001 and abs(new_pos[2] - old_pos[2]) <= 0.001, (
        old_pos,
        new_pos,
    )
    assert room.get("manual") is None
    assert room["aligned"]["strategy"] == old_strategy == "calib"


def test_hand_moves_the_whole_room_with_continuity(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    _place_cube(room_app, rid, [0.5, 0.75, -0.5])
    room_app.page.evaluate("p => window.__xr.rooms.place('pin', p)", [-0.25, 1.0, -0.5])
    room = wait_room(room_app, rid, lambda r: len(r.get("objects") or []) == 2, timeout=6000)
    room_app.page.wait_for_timeout(300)
    objs_by_id = {o["id"]: o for o in room["objects"]}
    w_before = {oid: w_of_room_place(room_app, objs_by_id[oid]["pos"]) for oid in objs_by_id}
    _enter_hand(room_app)
    T0 = room_app.page.evaluate("window.__xr.rooms.T()")
    p0 = [1.0, 1.0, -1.0]
    set_poses(room_app, pose(*p0, yaw=0.0), None)
    room_app.page.wait_for_timeout(150)
    room_app.page.evaluate("window.__xrmockFire(0, 'squeezestart')")
    room_app.until("window.__xr.rooms.hand().grabs.left === 'frame'", timeout=4000)
    # no motion at the grab: no jump
    T_grab = room_app.page.evaluate("window.__xr.rooms.T()")
    assert _t_diff(T_grab, T0) <= 1e-6, (T0, T_grab)
    # translate 0.1 m + yaw 10 deg: every object moves by the controller's rigid motion
    dyaw = math.radians(10)
    p1 = [p0[0] + 0.1, p0[1], p0[2]]
    set_poses(room_app, pose(*p1, yaw=dyaw), None)
    room_app.page.wait_for_timeout(200)
    T1 = room_app.page.evaluate("window.__xr.rooms.T()")
    assert _t_diff(T1, T0) > 1e-4
    for oid, o in objs_by_id.items():
        new_w = w_of_room_place(room_app, o["pos"])
        expected = _rigid_delta(w_before[oid], p0, p1, dyaw)
        assert dist(new_w, expected) <= 0.002, (oid, w_before[oid], new_w, expected)
    # a second grip joins: nothing jumps
    right_pose = pose(1.25, 0.5, -0.75, yaw=0.0)  # nothing under this ray
    set_poses(room_app, pose(*p1, yaw=dyaw), right_pose)
    room_app.page.wait_for_timeout(150)
    T_pre_join = room_app.page.evaluate("window.__xr.rooms.T()")
    room_app.page.evaluate("window.__xrmockFire(1, 'squeezestart')")
    room_app.until(
        "window.__xr.rooms.hand().grabs.right === 'frame' && window.__xr.rooms.hand().grabs.left "
        "=== 'frame'",
        timeout=4000,
    )
    T_joined = room_app.page.evaluate("window.__xr.rooms.T()")
    assert _t_diff(T_joined, T_pre_join) <= 1e-6, (T_pre_join, T_joined)
    room_app.page.evaluate("window.__xrmockFire(1, 'squeezeend')")
    room_app.until("window.__xr.rooms.hand().grabs.right === null", timeout=4000)
    assert _t_diff(room_app.page.evaluate("window.__xr.rooms.T()"), T_pre_join) <= 1e-6
    room_app.page.evaluate("window.__xrmockFire(0, 'squeezeend')")
    room_app.until("window.__xr.rooms.hand().grabs.left === null", timeout=4000)
    _done_hand(room_app)
    room = wait_room(
        room_app,
        rid,
        lambda r: (
            r.get("manual") is not None and (r.get("aligned") or {}).get("strategy") == "manual"
        ),
        timeout=8000,
    )
    manual = room["manual"]
    assert set(manual) == {"pos", "yaw", "at", "device"}, manual
    assert room["aligned"]["strategy"] == "manual"
    assert room_app.page.evaluate("window.__xr.rooms.status().code") == "manual"


def test_manual_offset_survives_relaunch(room_app):
    room, ob, _, _ = _manual_frame_move(room_app, "Room A", [0.5, 0.75, -0.5])
    rid = room["id"]
    saved_pos = list(next(o for o in room["objects"] if o["id"] == ob["id"])["pos"])
    old_w = w_of_room_place(room_app, saved_pos)
    leave(room_app)
    set_rooms_cfg(
        room_app,
        {"origin": {"yaw": 0.5, "pos": [0.5, 0.0, -0.25]}, "features": ["local-floor"]},
    )
    open_start(room_app)
    enter_ar(room_app)
    do_calibrate(room_app, rid, "align")
    new_w = w_of_room_place(room_app, saved_pos)
    assert dist(old_w, new_w) <= 0.002, (old_w, new_w)


def test_second_hand_alignment_keeps_the_first_offset(room_app):
    """A later Align by hand starts from T_base o M: the saved offset is the sum, not just the new
    delta."""
    room, ob, _, _ = _manual_frame_move(room_app, "Room A", [0.5, 0.75, -0.5])
    rid = room["id"]
    first = dict(room["manual"])
    saved_pos = list(next(o for o in room["objects"] if o["id"] == ob["id"])["pos"])
    w1 = w_of_room_place(room_app, saved_pos)
    _enter_hand(room_app)
    q0 = [1.0, 1.0, -1.0]
    set_poses(room_app, pose(*q0, yaw=0.0), None)
    room_app.page.wait_for_timeout(150)
    room_app.page.evaluate("window.__xrmockFire(0, 'squeezestart')")
    room_app.until("window.__xr.rooms.hand().grabs.left === 'frame'", timeout=4000)
    set_poses(room_app, pose(q0[0] + 0.1, q0[1], q0[2], yaw=0.0), None)
    room_app.page.wait_for_timeout(200)
    room_app.page.evaluate("window.__xrmockFire(0, 'squeezeend')")
    room_app.until("window.__xr.rooms.hand().grabs.left === null", timeout=4000)
    _done_hand(room_app)
    wait_room(
        room_app,
        rid,
        lambda r: (r.get("manual") or {}).get("at") != first["at"] or r["manual"] != first,
        timeout=8000,
    )
    w2 = w_of_room_place(room_app, saved_pos)
    assert dist(w2, [w1[0] + 0.1, w1[1], w1[2]]) <= 0.002, (w1, w2)
    leave(room_app)
    set_rooms_cfg(
        room_app,
        {"origin": {"yaw": 0.5, "pos": [0.5, 0.0, -0.25]}, "features": ["local-floor"]},
    )
    open_start(room_app)
    enter_ar(room_app)
    do_calibrate(room_app, rid, "align")
    w3 = w_of_room_place(room_app, saved_pos)
    assert dist(w2, w3) <= 0.002, (w2, w3)


def test_hand_cancel_restores(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    wpos = [0.5, 0.75, -0.5]
    ob = _place_cube(room_app, rid, wpos)
    old_pos = list(ob["pos"])
    room_app.page.wait_for_timeout(1300)
    before_posts = len(room_app.room_saves())
    _enter_hand(room_app)
    T_before = room_app.page.evaluate("window.__xr.rooms.T()")
    set_poses(room_app, pose(*wpos, yaw=0.0), None)
    room_app.page.wait_for_timeout(150)
    room_app.page.evaluate("window.__xrmockFire(0, 'squeezestart')")
    room_app.until("window.__xr.rooms.hand().grabs.left === 'object'", timeout=4000)
    set_poses(room_app, pose(wpos[0] + 0.12, wpos[1], wpos[2], yaw=0.0), None)
    room_app.page.wait_for_timeout(200)
    room_app.page.evaluate("window.__xrmockFire(0, 'squeezeend')")
    room_app.until("window.__xr.rooms.hand().grabs.left === null", timeout=4000)
    room_app.until("window.__xr.rooms.hand().moved === 1", timeout=4000)
    room_app.page.evaluate("() => window.__xr.rooms.press('hand', 'hand-cancel')")
    room_app.until("window.__xr.rooms.hand().active === false", timeout=4000)
    T_after = room_app.page.evaluate("window.__xr.rooms.T()")
    assert _t_diff(T_after, T_before) <= 1e-9
    assert room_app.page.evaluate("window.__xr.rooms.hand().moved") == 0
    room_app.page.wait_for_timeout(1400)
    room = fetch_room(room_app, rid)
    assert room["objects"][0]["pos"] == old_pos, (old_pos, room["objects"][0]["pos"])
    after_posts = len(room_app.room_saves())
    assert after_posts == before_posts, (before_posts, after_posts)


def test_unaligned_room_aligned_by_hand(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    wpos = [0.5, 0.75, -0.5]
    ob = _place_cube(room_app, rid, wpos)
    oid = ob["id"]
    room_app.page.evaluate(
        """id => {
          const r = window.__xr.rooms;
          r.press('room', 'page-objects');
          r.press('objects', 'obj-ref-' + id);
        }""",
        oid,
    )
    room = wait_room(
        room_app,
        rid,
        lambda r: (r.get("objects") or []) and r["objects"][0].get("ref") is True,
        timeout=6000,
    )
    saved_pos = list(room["objects"][0]["pos"])
    assert room.get("manual") is None
    leave(room_app)
    set_rooms_cfg(
        room_app,
        {"origin": {"yaw": 0.25, "pos": [0.5, 0.0, -0.25]}, "features": ["local-floor"]},
    )
    open_start(room_app)
    enter_ar(room_app)
    room_app.until("window.__xr.rooms.status().code === 'unaligned'", timeout=8000)
    # (the toast lives ~4 s and the first frames of a session can stall for 3 s on a loaded machine,
    # so the hint's own log line is the signal)
    room_app.until("window.__xr.log().some(l => l.includes('hand hint shown'))", timeout=6000)
    # the hint panel is shown; hint-hand enters hand mode (poll until the panel is built and
    # registered)
    room_app.until(
        "(() => { if (window.__xr.rooms.hand().active) return true; "
        "window.__xr.press('xr-room-hint', 'hint-hand'); return window.__xr.rooms.hand().active; "
        "})()",
        timeout=6000,
    )
    assert room_app.page.evaluate("window.__xr.rooms.page()") == "hand"
    info = room_app.page.evaluate("window.__xr.rooms.hand()")
    assert info["unaligned"] is True
    # empty space below the windows
    p0 = [1.0, 0.75, -1.0]
    set_poses(room_app, pose(*p0, yaw=0.0), None)
    room_app.page.wait_for_timeout(150)
    room_app.page.evaluate("window.__xrmockFire(0, 'squeezestart')")
    room_app.until("window.__xr.rooms.hand().grabs.left === 'frame'", timeout=4000)
    set_poses(room_app, pose(p0[0] + 0.06, p0[1], p0[2], yaw=math.radians(5)), None)
    room_app.page.wait_for_timeout(200)
    room_app.page.evaluate("window.__xrmockFire(0, 'squeezeend')")
    room_app.until("window.__xr.rooms.hand().grabs.left === null", timeout=4000)
    _done_hand(room_app)
    room = wait_room(
        room_app,
        rid,
        lambda r: (r.get("aligned") or {}).get("strategy") == "manual",
        timeout=8000,
    )
    assert room.get("manual") is None, room.get("manual")
    assert room_app.page.evaluate("window.__xr.rooms.status().code") == "manual"
    # re-mark a reference: the drift row says via manual
    room_app.page.evaluate(
        """id => {
          const r = window.__xr.rooms;
          r.press('room', 'page-test');
          r.press('test', 'test-remark-' + id);
        }""",
        oid,
    )
    wait_wizard(room_app, "remark")
    cur_w = w_of_room_place(room_app, saved_pos)
    touch(room_app, cur_w)
    room_app.until("window.__xr.rooms.driftInfo().rows.length === 1", timeout=5000)
    row = room_app.page.evaluate("window.__xr.rooms.driftInfo().rows[0]")
    assert row["via"] == "manual", row


def test_new_calibration_clears_manual(room_app):
    room, _, _, _ = _manual_frame_move(room_app, "Room A", [0.5, 0.75, -0.5])
    rid = room["id"]
    assert room.get("manual") is not None
    room_app.page.wait_for_timeout(300)
    do_calibrate(room_app, rid, "create")
    room = wait_room(
        room_app,
        rid,
        lambda r: r.get("manual") is None and (r.get("aligned") or {}).get("strategy") == "calib",
        timeout=8000,
    )
    assert room.get("manual") is None
    assert room["aligned"]["strategy"] == "calib"


def test_read_only_no_hand(room_ro_app, open_page):
    owner = open_page(room_ro_app.server, "/x/xr/")
    made = api_post(owner, BASE + "/rooms", {"name": "Room A"})
    rid = made["id"]
    api_post(
        owner,
        f"{BASE}/rooms/{rid}",
        {
            "expect_rev": 1,
            "calib": {
                "points": [
                    {"label": "Mark A", "pos": [0.0, 0.0, 0.0]},
                    {"label": "Mark B", "pos": [1.0, 0.0, 0.0]},
                ],
                "created": "2030-01-05T10:00:00Z",
            },
            "aligned": {
                "at": "2030-01-05T10:00:00Z",
                "strategy": "calib",
                "residual_cm": 0.5,
                "floor_dy_cm": 0.0,
                "device": "dev1",
            },
            "objects": [
                {
                    "id": "o-0000a1",
                    "kind": "cube",
                    "n": 1,
                    "pos": [0.25, 1.0, -0.5],
                    "rot": [0, 0, 0, 1],
                    "created": "2030-01-05T10:00:00Z",
                    "label": "",
                    "ref": False,
                }
            ],
        },
    )
    install_mock(room_ro_app, rooms={"features": ["local-floor"]})
    open_start(room_ro_app)
    enter_ar(room_ro_app)
    p = room_ro_app.page
    assert p.evaluate("window.__xr.rooms.T()") is None
    room_ro_app.page.wait_for_timeout(300)
    posts_before = len(room_ro_app.writes)
    # the Align by hand button is disabled: pressing it does nothing
    assert p.evaluate("() => window.__xr.rooms.press('room', 'room-hand')") is False
    assert p.evaluate("window.__xr.rooms.hand().active") is False
    # a grip on the cube moves nothing and saves nothing
    set_poses(room_ro_app, pose(0.2, 0.9, -0.5, yaw=0.0), None)
    room_ro_app.page.wait_for_timeout(150)
    p.evaluate("window.__xrmockFire(0, 'squeezestart')")
    p.evaluate("window.__xrmockFire(0, 'squeezeend')")
    room_ro_app.page.wait_for_timeout(300)
    assert p.evaluate("window.__xr.rooms.hand().active") is False
    room = fetch_room(room_ro_app, rid)
    assert room["objects"][0]["pos"] == [0.25, 1.0, -0.5]
    posts_after = len(room_ro_app.writes)
    assert posts_after == posts_before, (posts_before, posts_after)


def test_no_room_unchanged_with_kinds(room_app):
    install_mock(room_app)
    open_start(room_app)
    enter_ar(room_app, expect_rooms=False)
    p = room_app.page
    assert p.evaluate("window.__xr.rooms === undefined") is True
    bad = p.evaluate(
        """() => performance.getEntriesByType('resource').map((e) => e.name)
          .filter((n) => n.includes('/rooms/ctl.js') || n.includes('/rooms/handctl.js'))"""
    )
    assert not bad, bad


def test_debug_objects_are_hidden_after_the_wizard_ends_and_come_back_on_request(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    p = room_app.page
    p.evaluate("() => window.__xr.rooms.place('cube', [0.25, 0.75, -0.5])")
    wait_room(room_app, rid, lambda r: len(r.get("objects") or []) == 1)
    p.wait_for_timeout(300)
    assert p.evaluate("window.__xr.rooms.debugShown()") is True
    assert p.evaluate("window.__xr.rooms.layerObjects()") == 1
    do_calibrate(room_app, rid, "create")
    p.wait_for_timeout(400)
    assert p.evaluate("window.__xr.rooms.debugShown()") is False, (
        "the wizard ended: the debug shapes are cleaned off"
    )
    assert p.evaluate("window.__xr.rooms.layerObjects()") == 0
    assert len(fetch_room(room_app, rid)["objects"]) == 1, "hidden, never deleted"
    # the wizard runs again: they show while it is open, and go again when it ends
    p.evaluate("() => window.__xr.rooms.press('room', 'room-align')")
    p.wait_for_timeout(300)
    assert p.evaluate("window.__xr.rooms.layerObjects()") == 1, "shown while a wizard is active"
    p.evaluate("() => window.__xr.ev({ t: 'cancel', hand: 'mouse' })")
    p.wait_for_timeout(300)
    assert p.evaluate("window.__xr.rooms.layerObjects()") == 0
    # the Show debug objects button on the Objects and Test pages
    p.evaluate("() => window.__xr.rooms.press('objects', 'obj-debug')")
    p.wait_for_timeout(300)
    assert p.evaluate("window.__xr.rooms.layerObjects()") == 1
    p.evaluate("() => window.__xr.rooms.press('test', 'obj-debug')")
    p.wait_for_timeout(300)
    assert p.evaluate("window.__xr.rooms.layerObjects()") == 0
    # a newly dropped debug shape shows (it is for looking at)
    p.evaluate("() => window.__xr.rooms.place('pin', [0.5, 0.75, -0.5])")
    wait_room(room_app, rid, lambda r: len(r.get("objects") or []) == 2)
    p.wait_for_timeout(300)
    assert p.evaluate("window.__xr.rooms.layerObjects()") == 2
    assert p.evaluate("window.__xr.rooms.debugShown()") is True


def test_a_two_metre_beam_is_grabbed_by_hand_anywhere_along_it_without_a_jump(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    p = room_app.page
    base = [0.5, 0.0, -0.5]
    p.evaluate("p => window.__xr.rooms.place('pillar', p)", base)
    room = wait_room(room_app, rid, lambda r: len(r.get("objects") or []) == 1, timeout=6000)
    pos = list(room["objects"][0]["pos"])
    for y in (0.2, 1.0, 1.9):
        room_app.page.wait_for_timeout(300)
        _enter_hand(room_app)
        w = w_of_room_place(room_app, [pos[0] + 0.03, pos[1] + y, pos[2]])
        set_poses(room_app, pose(*w, yaw=0.0), None)
        room_app.page.wait_for_timeout(150)
        p.evaluate("window.__xrmockFire(0, 'squeezestart')")
        room_app.until("window.__xr.rooms.hand().grabs.left === 'object'", timeout=4000)
        moved = [w[0] + 0.2, w[1], w[2]]
        set_poses(room_app, pose(*moved, yaw=0.0), None)
        room_app.page.wait_for_timeout(200)
        p.evaluate("window.__xrmockFire(0, 'squeezeend')")
        room_app.until("window.__xr.rooms.hand().grabs.left === null", timeout=4000)
        _done_hand(room_app)
        want = pos[0] + 0.2
        room = wait_room(
            room_app,
            rid,
            lambda r, x=want: abs(r["objects"][0]["pos"][0] - x) < 0.003,
            timeout=8000,
        )
        new = room["objects"][0]["pos"]
        assert (
            abs(new[0] - want) <= 0.003
            and abs(new[1] - pos[1]) <= 0.003
            and abs(new[2] - pos[2]) <= 0.003
        ), (y, pos, new)
        pos = list(new)
