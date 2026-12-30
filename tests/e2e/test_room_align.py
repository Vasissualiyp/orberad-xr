"""Aligning a stored room: each point in order, the approximate alignment from two points, the tilt
and correction it learns, and presets."""

import math

import pytest

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    W4,
    aim_pose,
    aligned_room_session,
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
    room_press,
    touch,
    wait_frames,
    wait_room,
    wait_wizard,
)

pytestmark = pytest.mark.e2e


def test_align_asks_for_each_stored_point_and_ends_after_the_last(room_app):
    """a room with 4 stored points; Align asks for each stored point by n of total and its number
    and name; the 4th touch solves by itself (no Done); a 5th trigger adds no point and toasts
    Accept or Redo; Accept shows the new feedback toast."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    room = do_calibrate(room_app, rid, "create", points=W4)
    names = [pt["label"] for pt in room["calib"]["points"]]
    assert names == ["Point 1", "Point 2", "Point 3", "Point 4"], names
    p = room_app.page
    wait_wizard(room_app, "align")
    for i, pt in enumerate(W4):
        want = f"Align: touch point {i + 1} of 4: {i + 1}. {names[i]}"
        rows = p.evaluate("window.__xr.rooms.pageRows()")
        assert want in rows, (i, want, rows)
        touch(room_app, pt)
        room_app.until(f"window.__xr.rooms.wizard().st.points.length === {i + 1}", timeout=4000)
        if i == 1:  # the second point offers the approximate alignment; this is the old flow
            room_app.until("window.__xr.rooms.wizard().approxPrompt === true", timeout=4000)
            room_app.page.evaluate("() => window.__xr.press('xr-room-approx', 'approx-no')")
            room_app.until("window.__xr.rooms.wizard().approxPrompt === false", timeout=4000)
    # the last stored point solved by itself: a result without pressing Done, and the line says so
    room_app.until("!!window.__xr.rooms.wizard().result", timeout=4000)
    room_app.until(
        "window.__xr.rooms.pageRows().some(t => t.startsWith('All 4 points touched'))",
        timeout=4000,
    )
    # a 5th trigger adds no point and toasts Accept or Redo
    touch(room_app, W4[0])
    room_app.until(
        "window.__xr.toasts().some(t => t === 'All 4 points touched: Accept or Redo')",
        timeout=4000,
    )
    st = p.evaluate("window.__xr.rooms.wizard()")
    captured = [m for m in st["markers"] if m.get("kind") == "captured"]
    assert len(st["st"]["points"]) == 4 and len(captured) == 4, st
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-accept')")
    room_app.until("!window.__xr.rooms.wizard().active", timeout=4000)
    room_app.until(
        "window.__xr.toasts().some(t => t.startsWith('Room is aligned: 4 points, residual'))",
        timeout=4000,
    )
    wait_room(
        room_app,
        rid,
        lambda r: (r.get("aligned") or {}).get("strategy") == "calib",
    )


def test_point_names_keep_the_placement_order(room_app):
    """a type chip names the NEXT point only (one shot); typing a name on the Points page with no
    selection names the next point; empty names become Point n; uniqueNames suffixes only a real
    duplicate; the order is creation order on the Points page and in Align."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    p = room_app.page
    wait_wizard(room_app, "create")
    # chip 'Table edge' (index 3) selects the type of point 1; it clears after the capture
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-label-3')")
    assert p.evaluate("window.__xr.rooms.wizard().nextType") == 3
    touch(room_app, W4[0])
    room_app.until("window.__xr.rooms.wizard().markers.length === 1", timeout=4000)
    assert p.evaluate("window.__xr.rooms.wizard().nextType") is None
    # second point has no type: Point 2
    touch(room_app, W4[1])
    room_app.until("window.__xr.rooms.wizard().markers.length === 2", timeout=4000)

    def type_next(name):
        p.evaluate(
            """name => { window.prompt = () => name; const r = window.__xr.rooms;
              r.press('room', 'page-points'); r.press('points', 'pt-name-type');
              r.press('points', 'pt-name-apply'); r.press('points', 'pt-back'); }""",
            name,
        )

    type_next("mark x")
    touch(room_app, W4[2])
    room_app.until("window.__xr.rooms.wizard().markers.length === 3", timeout=4000)
    type_next("mark x")
    touch(room_app, W4[3])
    room_app.until("window.__xr.rooms.wizard().markers.length === 4", timeout=4000)
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-done')")
    room = wait_room(
        room_app,
        rid,
        lambda r: r.get("calib") and len(r["calib"]["points"]) == 4 and r.get("aligned"),
    )
    assert [pt["label"] for pt in room["calib"]["points"]] == [
        "Table edge",
        "Point 2",
        "mark x",
        "mark x 2",
    ], room["calib"]["points"]
    # reload: the Points rows keep the placement order with the `n.` numbers
    leave(room_app)
    open_start(room_app)
    enter_ar(room_app)
    room_app.until("window.__xr.rooms.pointsInfo().points.length === 4", timeout=8000)
    p.evaluate("() => window.__xr.rooms.press('room', 'page-points')")
    rows = p.evaluate("window.__xr.rooms.pageRows()")
    want_rows = ["1. Table edge", "2. Point 2", "3. mark x", "4. mark x 2"]
    for k, want in enumerate(want_rows):
        assert any(r.startswith(want) for r in rows), (k, want, rows)
    p.evaluate("() => window.__xr.rooms.press('points', 'pt-back')")
    # Align prompts for the same order with the numbers
    wait_wizard(room_app, "align")
    names = ["Table edge", "Point 2", "mark x", "mark x 2"]
    for i in range(4):
        want = f"Align: touch point {i + 1} of 4: {i + 1}. {names[i]}"
        rows = p.evaluate("window.__xr.rooms.pageRows()")
        assert want in rows, (i, want, rows)
        touch(room_app, W4[i])
        room_app.until(f"window.__xr.rooms.wizard().st.points.length === {i + 1}", timeout=4000)
        if i == 1:  # the second point offers the approximate alignment; answer No (the old flow)
            room_app.until("window.__xr.rooms.wizard().approxPrompt === true", timeout=4000)
            p.evaluate("() => window.__xr.press('xr-room-approx', 'approx-no')")
            room_app.until("window.__xr.rooms.wizard().approxPrompt === false", timeout=4000)


def test_room_page_help_row(room_app):
    """a calibrated room's page shows the muted Align help row."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    p = room_app.page
    p.evaluate("() => window.__xr.rooms.press('room', 'page-room')")
    rows = p.evaluate("window.__xr.rooms.pageRows()")
    assert "Room looks off? Align room, touch the points in order, Done, Accept." in " ".join(
        rows
    ), rows


def _unit(v):
    n = math.sqrt(sum(x * x for x in v))
    return [x / n for x in v]


def _align_to_second_point(room_app, rid, pts):
    """A room of four stored points; Align; touch the first two."""
    room = do_calibrate(room_app, rid, "create", points=pts)
    wait_wizard(room_app, "align")
    for i in range(2):
        touch(room_app, pts[i])
        room_app.until(f"window.__xr.rooms.wizard().st.points.length === {i + 1}", timeout=4000)
    room_app.until("window.__xr.rooms.wizard().approxPrompt === true", timeout=4000)
    return room


def _drag_ghost(room_app, i, start, real):
    """Ray + grip: pick up ghost `i` at `start`, aim at `real`, release."""
    p = room_app.page
    o = [start[0] + 0.3, 1.2, start[2] + 1.2]
    p.evaluate("m => { window.__xrmockPoses = [m, null]; }", aim_pose(o, start))
    p.wait_for_timeout(300)
    p.evaluate("window.__xrmockFire(0, 'squeezestart')")
    room_app.until(
        f"!!window.__xr.rooms.wizard().pointDrag && window.__xr.rooms.wizard().pointDrag.i === {i}",
        timeout=3000,
    )
    d0 = p.evaluate("window.__xr.rooms.wizard().pointDrag.dist")
    o2 = [real[k] + _unit([0.3, 0.2, 1.0])[k] * d0 for k in range(3)]
    p.evaluate("m => { window.__xrmockPoses = [m, null]; }", aim_pose(o2, real))
    p.wait_for_timeout(300)
    p.evaluate("window.__xrmockFire(0, 'squeezeend')")


def _ghosts(room_app):
    return {
        m["i"]: m["pos"]
        for m in room_app.page.evaluate("window.__xr.rooms.wizard().markers")
        if m["kind"] == "ghost"
    }


def test_approximate_alignment_confirms_each_point_resolves_after_each_and_aligns_after_the_last(
    room_app,
):
    """Two points touched -> the prompt; Yes: the frame is set (provisional, `approx` in the store,
    chip says so), the other two points appear as ghosts. Moving a ghost only moves it (still a
    ghost, nothing confirmed); the Confirm button takes it into the solve, the frame is solved again
    and the remaining ghost follows; the last Confirm runs the final alignment by itself (no
    Done)."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    _align_to_second_point(room_app, rid, W4)
    p = room_app.page
    p.evaluate("() => window.__xr.press('xr-room-approx', 'approx-yes')")
    room_app.until(
        "window.__xr.rooms.wizard().approx && window.__xr.rooms.wizard().approx.phase === 'on'",
        timeout=4000,
    )
    assert p.evaluate("window.__xr.rooms.wizard().approxPrompt") is False
    ghosts = _ghosts(room_app)
    assert sorted(ghosts) == [2, 3], ghosts
    for i in (2, 3):
        assert dist(ghosts[i], W4[i]) < 0.02, (i, ghosts[i], W4[i])
    assert "approximate" in p.evaluate("window.__xr.rooms.status().text")
    wait_room(room_app, rid, lambda r: (r.get("aligned") or {}).get("approx") is True)
    assert p.evaluate("window.__xr.rooms.wizard().approx.cur") == 2
    # move ghost 2 onto its real spot 4 cm off: it is only moved, still a ghost, nothing confirmed,
    # no Confirm yet taken
    real = [W4[2][0] + 0.04, W4[2][1], W4[2][2] - 0.03]
    _drag_ghost(room_app, 2, ghosts[2], real)
    room_app.until("window.__xr.rooms.wizard().approx.curMoved === true", timeout=4000)
    assert p.evaluate("window.__xr.rooms.wizard().approx.confirmed") == 0
    g2 = _ghosts(room_app)
    assert sorted(g2) == [2, 3] and dist(g2[2], real) < 0.01, g2
    # Confirm: ghost 2 becomes a captured point, the frame is solved again, ghost 3 is still to
    # place
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-approx-confirm')")
    room_app.until("window.__xr.rooms.wizard().approx.confirmed === 1", timeout=4000)
    marks = p.evaluate("window.__xr.rooms.wizard().markers")
    cap2 = [m for m in marks if m["kind"] == "captured" and m["i"] == 2]
    assert cap2 and dist(cap2[0]["pos"], real) < 0.01, (cap2, real)
    assert sorted(m["i"] for m in marks if m["kind"] == "ghost") == [3]
    assert p.evaluate("window.__xr.rooms.wizard().approx.cur") == 3
    assert not p.evaluate("!!window.__xr.rooms.wizard().result")
    # the last Confirm (as predicted): the final alignment runs by itself
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-approx-confirm')")
    room_app.until("!!window.__xr.rooms.wizard().result", timeout=4000)
    res = p.evaluate("window.__xr.rooms.wizard().result")
    assert res["residualCm"] is not None and res["quality"] in ("good", "ok")
    assert {x["label"] for x in res["per"]} >= {"Point 3", "Point 4"} or len(res["per"]) >= 3, res[
        "per"
    ]
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-accept')")
    room_app.until("!window.__xr.rooms.wizard().active", timeout=4000)
    room = wait_room(
        room_app, rid, lambda r: (r.get("aligned") or {}).get("residual_cm") is not None
    )
    assert (
        "approx" not in room["aligned"]
        and "preset" not in room["aligned"]
        and room["aligned"]["strategy"] == "calib"
    )
    assert "approximate" not in p.evaluate("window.__xr.rooms.status().text")


def test_approximate_alignment_no_keeps_the_old_flow_and_accept_predicted_is_explicit(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    _align_to_second_point(room_app, rid, W4)
    p = room_app.page
    p.evaluate("() => window.__xr.press('xr-room-approx', 'approx-no')")
    room_app.until("window.__xr.rooms.wizard().approxPrompt === false", timeout=4000)
    assert p.evaluate("window.__xr.rooms.wizard().approx") is None
    room = fetch_room(room_app, rid)
    assert not (room.get("aligned") or {}).get("approx")
    for i in (2, 3):
        touch(room_app, W4[i])
        room_app.until(f"window.__xr.rooms.wizard().st.points.length === {i + 1}", timeout=4000)
    room_app.until("!!window.__xr.rooms.wizard().result", timeout=4000)
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-redo')")
    # again, this time Yes then 'Accept predicted points'
    for i in range(2):
        touch(room_app, W4[i])
        room_app.until(f"window.__xr.rooms.wizard().st.points.length === {i + 1}", timeout=4000)
    room_app.until("window.__xr.rooms.wizard().approxPrompt === true", timeout=4000)
    p.evaluate("() => window.__xr.press('xr-room-approx', 'approx-yes')")
    room_app.until("window.__xr.rooms.wizard().approx.phase === 'on'", timeout=4000)
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-approx-accept')")
    room_app.until("!!window.__xr.rooms.wizard().result", timeout=4000)
    assert p.evaluate("window.__xr.rooms.wizard().result.residualCm") < 0.5


def _tilted(pts, deg=1.5, about=(0.6, 0.0, -0.7)):
    """The points as a session whose floor is tilted `deg` about the session's z axis through
    `about` would see them."""
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    out = []
    for x, y, z in pts:
        dx, dy = x - about[0], y - about[1]
        out.append([about[0] + c * dx - s * dy, about[1] + s * dx + c * dy, z])
    return out


def test_a_tilted_room_learns_its_tilt_and_the_next_two_point_ghosts_use_it(room_app):
    """a full alignment whose four points show a tilt (here 1.5 degrees) stores it as aligned.tilt;
    the next approximate alignment from two points predicts the other two with that tilt, so the
    ghosts sit on the real (tilted) points."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    tw = _tilted(W4)
    do_calibrate(room_app, rid, "create", points=W4)
    p = room_app.page
    wait_wizard(room_app, "align")
    for i in range(4):
        if i == 2:
            room_app.until("window.__xr.rooms.wizard().approxPrompt === true", timeout=4000)
            p.evaluate("() => window.__xr.press('xr-room-approx', 'approx-no')")
        touch(room_app, tw[i])
        room_app.until(f"window.__xr.rooms.wizard().st.points.length === {i + 1}", timeout=4000)
    room_app.until("!!window.__xr.rooms.wizard().result", timeout=4000)
    assert p.evaluate("window.__xr.rooms.wizard().result.residualCm") < 0.5
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-accept')")
    room_app.until("!window.__xr.rooms.wizard().active", timeout=4000)
    room = wait_room(
        room_app, rid, lambda r: isinstance((r.get("aligned") or {}).get("tilt"), list)
    )
    assert abs(math.hypot(*room["aligned"]["tilt"]) - 1.5) < 0.15, room["aligned"]
    # the next alignment: two points, Yes: the two ghosts land on the tilted points
    wait_wizard(room_app, "align")
    for i in range(2):
        touch(room_app, tw[i])
        room_app.until(f"window.__xr.rooms.wizard().st.points.length === {i + 1}", timeout=4000)
    room_app.until("window.__xr.rooms.wizard().approxPrompt === true", timeout=4000)
    p.evaluate("() => window.__xr.press('xr-room-approx', 'approx-yes')")
    room_app.until(
        "window.__xr.rooms.wizard().approx && window.__xr.rooms.wizard().approx.phase === 'on'",
        timeout=4000,
    )
    ghosts = _ghosts(room_app)
    assert sorted(ghosts) == [2, 3], ghosts
    for i in (2, 3):
        assert dist(ghosts[i], tw[i]) < 0.01, (i, ghosts[i], tw[i])
    wait_room(
        room_app,
        rid,
        lambda r: (
            (r.get("aligned") or {}).get("approx") is True
            and isinstance(r["aligned"].get("tilt"), list)
        ),
    )


CLOSE3 = [[0.25, 1.0, -0.5], [0.5, 1.0, -0.5], [0.375, 1.0, -0.75]]


def test_presets_add_a_close_set_switch_and_align_with_it(room_app):
    """An aligned room gets a second preset (three points 0.25-0.3 m apart, which a default
    calibration would refuse), the person picks it, aligns with it (the stored alignment says which
    preset produced it), switches back to the default in the middle of an alignment, and the room's
    JSON has no preset keys until the first preset exists."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    room = do_calibrate(room_app, rid, "create", points=W4)
    assert "presets" not in room and "preset" not in room
    p = room_app.page
    # Room > Presets lists only the default; New preset captures through the aligned frame
    room_press(room_app, "page-presets")
    info = p.evaluate("window.__xr.rooms.presetsInfo()")
    assert [x["id"] for x in info["list"]] == ["default"] and info["canCapture"] is True
    room_press(room_app, "preset-new")
    room_app.until(
        "window.__xr.rooms.wizard().active === true && window.__xr.rooms.wizard().presetCap === "
        "true",
        timeout=4000,
    )
    for i, pt in enumerate(CLOSE3):
        touch(room_app, pt)
        room_app.until(f"window.__xr.rooms.wizard().markers.length >= {i + 1}", timeout=4000)
    room_press(room_app, "wiz-done")
    room_app.until("!window.__xr.rooms.wizard().active", timeout=4000)
    room = wait_room(room_app, rid, lambda r: len(r.get("presets") or []) == 1)
    pr = room["presets"][0]
    assert pr["id"] == "p1" and pr["name"] == "Preset 2" and len(pr["points"]) == 3
    assert "preset" not in room, "the default stays in use until the person picks the new one"
    assert room["aligned"].get("preset") is None
    # pick it and align with it
    room_press(room_app, "page-presets")
    room_press(room_app, "preset-sel-p1")
    room_press(room_app, "preset-use")
    room = wait_room(room_app, rid, lambda r: r.get("preset") == "p1")
    assert p.evaluate("window.__xr.rooms.presetsInfo().active") == "p1"
    room_press(room_app, "preset-align")
    room_app.until(
        "window.__xr.rooms.wizard().active === true && window.__xr.rooms.wizard().mode === "
        "'align' && window.__xr.rooms.wizard().st.preset === 'p1'",
        timeout=4000,
    )
    for i, pt in enumerate(CLOSE3):
        touch(room_app, pt)
        room_app.until(f"window.__xr.rooms.wizard().markers.length >= {i + 1}", timeout=4000)
    room_app.until("!!window.__xr.rooms.wizard().result", timeout=4000)
    assert p.evaluate("window.__xr.rooms.wizard().result.residualCm") < 5
    room_press(room_app, "wiz-accept")
    room_app.until("!window.__xr.rooms.wizard().active", timeout=4000)
    room = wait_room(room_app, rid, lambda r: (r.get("aligned") or {}).get("preset") == "p1")
    assert room["aligned"]["strategy"] == "calib"
    # switch back to the default in the middle of an alignment: the wizard starts again with the
    # default's points
    room_press(room_app, "room-align")
    room_app.until(
        "window.__xr.rooms.wizard().active === true && window.__xr.rooms.wizard().st.preset === "
        "'p1'",
        timeout=4000,
    )
    room_press(room_app, "wiz-preset")
    room_press(room_app, "preset-sel-default")
    room_press(room_app, "preset-use")
    room_app.until(
        "window.__xr.rooms.wizard().active === true && window.__xr.rooms.wizard().st.preset === "
        "null && window.__xr.rooms.wizard().total === 4",
        timeout=4000,
    )
    room = wait_room(room_app, rid, lambda r: "preset" not in r)
    assert [x["id"] for x in room["presets"]] == ["p1"]
    room_press(room_app, "wiz-cancel")
    # delete a point, then the preset (two presses); the room is back to the byte-identical shape
    room_press(room_app, "page-presets")
    room_press(room_app, "preset-sel-p1")
    room_press(room_app, "preset-pt-del-2")
    room = wait_room(room_app, rid, lambda r: len(r["presets"][0]["points"]) == 2)
    room_press(room_app, "preset-pt-del-0")
    assert len(fetch_room(room_app, rid)["presets"][0]["points"]) == 2, (
        "a preset keeps at least two points"
    )
    room_press(room_app, "preset-delete")
    assert len(fetch_room(room_app, rid).get("presets") or []) == 1
    room_press(room_app, "preset-delete")
    room = wait_room(room_app, rid, lambda r: "presets" not in r)
    assert "preset" not in room


def test_launch_prompt_follows_the_left_wrist_when_the_local_frame_is_turned_half_round(room_app):
    """the small [Align now] [Later] prompt sits just above the LEFT controller (over the Exit pill)
    and moves with it, also when the local frame (the world group: home yaw from the session's first
    head pose, recenter, room) is turned by 180 degrees: the slot pose (scene space) is turned into
    the local frame it is drawn in. Before the fix it was drawn mirrored (in front of the user,
    moving right when the controller moved left). It is never pinned to the room (UI_SKIP)."""
    aligned_room_session(room_app)
    open_start(room_app)
    p = room_app.page
    p.evaluate(
        "window.__xrmockHeadYaw = Math.PI"
    )  # the user looks down +Z when the session starts: home yaw = pi
    enter_ar(room_app)
    room_app.until("window.__xr.roomPrompt().id === 'xr-room-prompt'", timeout=6000)
    room_app.until("!!window.__xr.view()", timeout=4000)
    view = p.evaluate("window.__xr.view()")
    assert abs(abs(float(view.get("yaw") or 0)) - math.pi) < 0.2, (
        "the local frame is turned",
        view,
    )
    for x in (0.15, 0.35):
        left = [x, 1.1, 0.3]
        p.evaluate("ps => { window.__xrmockPoses = ps; }", [pose(*left), pose(-0.3, 1.1, 0.3)])
        p.wait_for_timeout(350)
        wait_frames(room_app)
        rp = p.evaluate("window.__xr.roomPrompt()")
        w = rp["world"]
        assert w is not None, rp
        assert (
            abs(w[0] - left[0]) < 0.03
            and abs(w[2] - left[2]) < 0.03
            and abs(w[1] - (left[1] + 0.2)) < 0.03
        ), ("above the left wrist", left, rp, view)
    assert "room-prompt" in p.evaluate(
        """() => import(performance.getEntriesByType('resource').map((e) => e.name)
          .find((n) => n.split('?')[0].endsWith('/rooms/layout.js'))).then((m) => [...m.UI_SKIP])"""
    )
    p.evaluate("window.__xrmockHeadYaw = 0")
