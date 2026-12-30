"""Calibration points: edited from afar, named, held and moved with the stick, asked for in
order."""

import json
import time

import pytest

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    NAMES4,
    W4,
    W_POINTS,
    aim_pose,
    aligned_room_session,
    create_room,
    dist,
    do_calibrate,
    enter_ar,
    install_mock,
    leave,
    open_start,
    plugin_env,
    pose,
    press_when_ready,
    room_app,
    room_press,
    set_tip,
    touch,
    wait_room,
    wait_wizard,
)

pytestmark = pytest.mark.e2e


def test_points_are_edited_from_afar_with_the_stick_the_residual_updates_and_the_alignment_is_saved(
    room_app,
):
    """Calibrate 3 points; align with point 2 touched 4 cm off (a poor residual); Room > Points:
    select point 2, From afar, aim the ray at the right spot from 1.5 m away, set the distance with
    the stick, trigger: the point is re-placed, the frame is solved again (the residual drops),
    Accept saves the alignment. A named reference point is added and renamed; the names are kept."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    wait_wizard(room_app, "align")
    off = [W_POINTS[1][0] + 0.04, W_POINTS[1][1], W_POINTS[1][2]]
    for i, pt in enumerate([W_POINTS[0], off, W_POINTS[2]]):
        touch(room_app, pt)
        room_app.until(f"window.__xr.rooms.wizard().markers.length >= {i + 1}", timeout=4000)
    room_app.page.evaluate("() => window.__xr.rooms.press('room', 'wiz-done')")
    room_app.until("!!window.__xr.rooms.wizard().result", timeout=4000)
    r0 = room_app.page.evaluate("window.__xr.rooms.wizard().result.residualCm")
    assert r0 > 1.0, r0
    info = room_app.page.evaluate(
        "() => { const r = window.__xr.rooms; r.press('room', 'page-points'); r.press('points', "
        "'pt-sel-1'); r.press('points', 'pt-replace'); r.press('points', 'pt-far'); return "
        "r.pointsInfo(); }"
    )
    assert info["sel"] == 1 and info["far"]["on"] is True and abs(info["points"][1]["moved"]) < 1e-9
    # from 1.5 m away: aim at the right spot, the stick sets the distance (full push: 1 m/s)
    o = [W_POINTS[1][0] - 0.3, 1.4, W_POINTS[1][2] + 1.3]
    room_app.page.evaluate("m => { window.__xrmockPoses = [m, null]; }", aim_pose(o, W_POINTS[1]))
    room_app.page.wait_for_timeout(300)
    want = dist(o, W_POINTS[1])
    d0 = room_app.page.evaluate("window.__xr.rooms.pointsInfo().far.dist")
    room_app.page.evaluate(
        "dd => window.__xr.ev({ t: 'stick', hand: 'left', x: 0, y: dd > 0 ? -1 : 1, dt: "
        "Math.abs(dd) })",
        want - d0,
    )
    d1 = room_app.page.evaluate("window.__xr.rooms.pointsInfo().far.dist")
    assert abs(d1 - want) < 0.003, (d1, want)
    room_app.page.wait_for_timeout(500)
    press_when_ready(room_app)
    room_app.until(
        "window.__xr.rooms.wizard().result && window.__xr.rooms.wizard().result.residualCm < 0.5",
        timeout=5000,
    )
    info = room_app.page.evaluate("window.__xr.rooms.pointsInfo()")
    assert 3.0 < info["points"][1]["moved"] < 5.0, info["points"][1]
    room_app.page.evaluate("() => window.__xr.rooms.press('points', 'pt-back')")
    room_app.page.evaluate("() => window.__xr.rooms.press('room', 'wiz-accept')")
    room_app.until("!window.__xr.rooms.wizard().active", timeout=4000)
    room = wait_room(
        room_app,
        rid,
        lambda r: (
            r.get("aligned")
            and r["aligned"].get("residual_cm") is not None
            and r["aligned"]["residual_cm"] < 0.5
        ),
    )
    assert room["aligned"]["strategy"] == "calib"
    # Room > Points outside the wizard: rename point 3 (a typed name), keep it as a frame point; the
    # store keeps the name
    room_app.page.evaluate("""() => { window.prompt = () => 'Mark D\u0007';
      const r = window.__xr.rooms;
      r.press('room', 'page-points'); r.press('points', 'pt-sel-2');
        r.press('points', 'pt-name-type'); r.press('points', 'pt-name-apply'); }""")
    room = wait_room(room_app, rid, lambda r: r["calib"]["points"][2]["label"] == "Mark D")
    assert [p.get("use", True) for p in room["calib"]["points"]] == [True, True, True]


def test_four_named_points_are_all_kept_shown_and_used_and_survive_a_reload(room_app):
    """The usual flow: place a point, name it on Room > Points (select, type, apply, back), place
    the next. It once kept the selection, which re-placed the named point on every later trigger:
    four placements left one point. Now: 4 markers, 4 stored points (all frame points), the frame
    solved over all 4 with a residual per name; Edit points lists 4; Align asks for them in order; a
    reload keeps 4."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    wait_wizard(room_app, "create")
    p = room_app.page
    for i, (pt, name) in enumerate(zip(W4, NAMES4, strict=True)):
        touch(room_app, pt)
        room_app.until(f"window.__xr.rooms.wizard().markers.length === {i + 1}", timeout=4000)
        p.evaluate(
            """([i, name]) => { window.prompt = () => name; const r = window.__xr.rooms;
              r.press('room', 'page-points'); r.press('points', 'pt-sel-' + i);
                r.press('points', 'pt-name-type');
              r.press('points', 'pt-name-apply'); r.press('points', 'pt-back'); }""",
            [i, name],
        )
        info = p.evaluate("window.__xr.rooms.pointsInfo()")
        assert len(info["points"]) == i + 1, info["points"]
        assert info["points"][i]["label"] == name
    marks = p.evaluate("window.__xr.rooms.wizard().markers")
    assert sorted(m["i"] for m in marks if m["kind"] == "captured") == [0, 1, 2, 3], marks
    assert [x["label"] for x in p.evaluate("window.__xr.rooms.pointsInfo()")["points"]] == NAMES4
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-done')")
    room = wait_room(
        room_app,
        rid,
        lambda r: r.get("calib") and len(r["calib"]["points"]) == 4 and r.get("aligned"),
    )
    assert [x["label"] for x in room["calib"]["points"]] == NAMES4
    assert [x.get("use", True) for x in room["calib"]["points"]] == [True] * 4, room["calib"][
        "points"
    ]
    for got, want in zip(room["calib"]["points"], W4, strict=True):
        assert abs(got["pos"][1] - want[1]) < 0.01, (got, want)
    # Edit points (outside the wizard) lists all 4
    info = p.evaluate(
        "() => { const r = window.__xr.rooms; r.press('room', 'page-points'); return "
        "r.pointsInfo(); }"
    )
    assert [x["label"] for x in info["points"]] == NAMES4 and all(x["use"] for x in info["points"])
    p.evaluate("() => window.__xr.rooms.press('points', 'pt-back')")
    # Align asks for all 4, in order, and solves over all 4 (a residual per name)
    wait_wizard(room_app, "align")
    for i, pt in enumerate(W4):
        lab = p.evaluate("window.__xr.rooms.wizard().label")
        assert lab == NAMES4[i], (i, lab)
        touch(room_app, pt)
        room_app.until(
            "window.__xr.rooms.wizard().markers.filter(m => m.kind === 'captured')"
            f".length >= {i + 1}",
            timeout=4000,
        )
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-done')")
    room_app.until("!!window.__xr.rooms.wizard().result", timeout=4000)
    res = p.evaluate("window.__xr.rooms.wizard().result")
    assert res["residualCm"] is not None and res["residualCm"] < 0.5, res
    assert [x["label"] for x in res["per"]] == NAMES4 and all(x["cm"] < 0.5 for x in res["per"]), (
        res
    )
    info = p.evaluate("window.__xr.rooms.pointsInfo()")
    assert [x["label"] for x in info["points"]] == NAMES4
    assert all(x["resid"] is not None and x["resid"] < 0.5 for x in info["points"]), info["points"]
    used = p.evaluate("window.__xr.rooms.wizard().st.points.length")
    assert used == 4
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-accept')")
    room_app.until("!window.__xr.rooms.wizard().active", timeout=4000)
    # a reload keeps the 4 points
    leave(room_app)
    open_start(room_app)
    enter_ar(room_app)
    room_app.until("window.__xr.rooms.pointsInfo().points.length === 4", timeout=8000)
    info = p.evaluate(
        "() => { const r = window.__xr.rooms; r.press('room', 'page-points'); return "
        "r.pointsInfo(); }"
    )
    assert [x["label"] for x in info["points"]] == NAMES4


def test_a_grip_tap_after_a_capture_does_not_turn_the_next_captures_into_re_places(
    room_app,
):
    """A just-captured marker sits at the controller tip, on the ray; a grip press
    there started the ray + grip point drag, which SELECTED that point and never let go of the
    selection; it re-placed the selected point on every later trigger, so four placements left one
    marker moving about. Now the grip tap changes nothing and every trigger adds a point."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    wait_wizard(room_app, "create")
    p = room_app.page
    for i, pt in enumerate(W4):
        touch(room_app, pt)
        room_app.until(f"window.__xr.rooms.wizard().st.points.length === {i + 1}", timeout=4000)
        p.evaluate("window.__xrmockFire(0, 'squeezestart')")
        p.wait_for_timeout(80)
        p.evaluate("window.__xrmockFire(0, 'squeezeend')")
        p.wait_for_timeout(150)
    st = p.evaluate("window.__xr.rooms.wizard()")
    assert len(st["st"]["points"]) == 4, st["st"]["points"]
    assert len([m for m in st["markers"] if m["kind"] == "captured"]) == 4, st["markers"]
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-done')")
    room = wait_room(room_app, rid, lambda r: r.get("calib") and r.get("aligned"))
    assert len(room["calib"]["points"]) == 4, room["calib"]


def _menu_stick_works(app, tag, near=False):
    """Grip the menu by its ray (left controller), or with the hand at it (near), and push the stick
    through the mock gamepad: the held panel must move away (grip + stick) and grow (grip + trigger
    + stick)."""
    p = app.page
    if near:
        mp = p.evaluate("window.__xr.panelPose('xr-menu')")
        at = [mp["pos"][0] + 0.05, mp["pos"][1] + 0.1, mp["pos"][2] + 0.03]
        p.evaluate(
            "m => { window.__xrmockPoses = [m, null]; }",
            aim_pose([at[0], at[1], at[2] + 0.3], [at[0], at[1], at[2] - 1]),
        )
        p.wait_for_timeout(100)
        p.evaluate("m => { window.__xrmockPoses = [m, null]; }", pose(at[0], at[1], at[2]))
        app.until("(window.__xr.near().targets.left || {}).kind === 'panel'", timeout=3000)
        p.evaluate("window.__xrmockFire(0, 'squeezestart')")
        app.until("!!window.__xr.panelGrabs().left", timeout=3000)
        return _stick_on_held(app, tag)
    if p.evaluate("window.__xr.menu().hidden"):
        p.evaluate("window.__xr.menu().show()")
    mp = p.evaluate("window.__xr.panelPose('xr-menu')")
    assert mp, tag
    o = [mp["pos"][0] + 0.1, mp["pos"][1] - 0.2, mp["pos"][2] + 0.8]
    ok = False
    for dy in (
        0.5,
        0.45,
        0.4,
        0.55,
        0.35,
        -0.45,
        -0.5,
    ):  # the header or a bare spot (a grip on a button grabs nothing)
        p.evaluate(
            "m => { window.__xrmockPoses = [m, null]; }",
            aim_pose(o, [mp["pos"][0], mp["pos"][1] + dy * mp["width"], mp["pos"][2]]),
        )
        p.wait_for_timeout(200)
        h = (p.evaluate("window.__xr.hover()") or {}).get("left") or {}
        if h.get("kind") == "panel" or (h.get("kind") == "button" and str(h.get("id")) == "header"):
            ok = True
            break
    assert ok, (tag, "no grabbable spot on the menu", h)
    p.evaluate("window.__xrmockFire(0, 'squeezestart')")
    app.until("!!window.__xr.panelGrabs().left", timeout=3000)
    return _stick_on_held(app, tag)


def _stick_on_held(app, tag):
    p = app.page
    g0 = p.evaluate("window.__xr.panelGrabs().left")
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, -1] })")
    p.wait_for_timeout(300)
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, 0] })")
    g1 = p.evaluate("window.__xr.panelGrabs().left")
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, -1], buttons: { 0: true } })")
    p.wait_for_timeout(300)
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, 0], buttons: { 0: false } })")
    g2 = p.evaluate("window.__xr.panelGrabs().left")
    p.evaluate("window.__xrmockFire(0, 'squeezeend')")
    p.wait_for_timeout(300)
    assert g1["push"] > g0["push"] + 0.1, (
        tag,
        "grip + stick moves the held panel",
        g0,
        g1,
    )
    assert g2["width"] > g1["width"] * 1.03, (
        tag,
        "grip + trigger + stick scales it",
        g1,
        g2,
    )


@pytest.mark.parametrize("close", ["done", "cancel", "menu", "mid"])
def test_the_held_panel_stick_works_after_the_calibration_is_closed(room_app, close):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    create_room(room_app, "Room A")
    enter_ar(room_app)
    p = room_app.page
    _menu_stick_works(room_app, "before")
    wait_wizard(room_app, "create")
    # place from afar with the stick, then the points
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-far')")
    set_tip(room_app, W_POINTS[0])
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, -1] })")
    p.wait_for_timeout(300)
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, 0] })")
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-far')")
    n = 1 if close == "mid" else 3
    for pt in W_POINTS[:n]:
        touch(room_app, pt)
    if close == "done":
        p.evaluate("() => window.__xr.rooms.press('room', 'wiz-done')")
    elif close == "cancel":
        p.evaluate("() => window.__xr.rooms.press('room', 'wiz-cancel')")
    elif close == "menu":
        p.evaluate("window.__xr.press('xr-menu', 'hide')")
        p.evaluate("window.__xr.ev({ t: 'cancel' })")
    else:
        p.evaluate("window.__xr.ev({ t: 'cancel' })")
    room_app.until("!window.__xr.rooms.wizard().active", timeout=4000)
    assert p.evaluate("window.__xr.stickOwner('left')") in (
        "panel",
        "scroll",
        "drag",
    ), p.evaluate("window.__xr.stickOwner('left')")
    _menu_stick_works(room_app, "after " + close)
    _menu_stick_works(room_app, "after " + close + ", held by the hand", near=True)


def test_a_held_calibration_point_moves_along_the_ray_with_the_stick_and_is_re_solved_on_release(
    room_app,
):
    """ray + grip on a just-placed point (not confirmed yet), the stick through the gamepad: forward
    = farther along the ray (speed with the distance), with the trigger 1 cm steps (no capture); the
    hand still aims it; the release drops it there (re-placed, not added), and the stick goes back
    to its normal owner."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    create_room(room_app, "Room A")
    enter_ar(room_app)
    wait_wizard(room_app, "create")
    p = room_app.page
    touch(room_app, W_POINTS[0])
    room_app.until("window.__xr.rooms.wizard().st.points.length === 1", timeout=4000)
    o = [W_POINTS[0][0] + 0.3, 1.2, W_POINTS[0][2] + 1.2]
    p.evaluate("m => { window.__xrmockPoses = [m, null]; }", aim_pose(o, W_POINTS[0]))
    p.wait_for_timeout(300)
    p.evaluate("window.__xrmockFire(0, 'squeezestart')")
    room_app.until("!!window.__xr.rooms.wizard().pointDrag", timeout=3000)
    d0 = p.evaluate("window.__xr.rooms.wizard().pointDrag.dist")
    assert abs(d0 - dist(o, W_POINTS[0])) < 0.05, (d0, dist(o, W_POINTS[0]))
    assert p.evaluate("window.__xr.stickOwner('left')") == "room-point"
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, -1] })")
    p.wait_for_timeout(400)
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, 0] })")
    d1 = p.evaluate("window.__xr.rooms.wizard().pointDrag.dist")
    assert d1 > d0 + 0.15, (d0, d1)
    # the trigger held: whole centimetres, and no capture
    p.evaluate("window.__xrmockFire(0, 'selectstart')")
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, 1], buttons: { 0: true } })")
    p.wait_for_timeout(500)
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, 0], buttons: { 0: false } })")
    p.evaluate("window.__xrmockFire(0, 'selectend')")
    d2 = p.evaluate("window.__xr.rooms.wizard().pointDrag.dist")
    steps = (d1 - d2) / 0.01
    assert 0.9 < steps < 6.1 and abs(steps - round(steps)) < 1e-3, (d1, d2)
    assert p.evaluate("window.__xr.rooms.wizard().st.points.length") == 1, (
        "the trigger did not capture"
    )
    p.evaluate("window.__xrmockFire(0, 'squeezeend')")
    p.wait_for_timeout(200)
    st = p.evaluate("window.__xr.rooms.wizard()")
    assert st["pointDrag"] is None and len(st["st"]["points"]) == 1
    pos = st["st"]["points"][0]["pos"]
    assert dist(pos, W_POINTS[0]) > 0.1, "moved along the ray"
    # on the ray from the controller, at the held distance (session coordinates = the mock's here)
    assert abs(dist(pos, o) - d2) < 0.02, (dist(pos, o), d2)
    assert any("point stick dist" in ln for ln in p.evaluate("window.__xr.log(80)"))
    assert any("stick owner left room-point" in ln for ln in p.evaluate("window.__xr.log(80)"))
    assert p.evaluate("window.__xr.stickOwner('left')") != "room-point"


def test_the_stick_moves_a_held_point_in_alyx_with_a_sphere_behind_and_the_hand_near(
    room_app,
):
    """the room tools get first refusal on every grip. In Alyx, with the menu left up and a sphere
    in the cone behind a placed point, the hand 0.25 m from the point: the grip starts the point
    drag (not the Alyx hold), the stick forward moves it away along the ray, back reaches the 0.05 m
    minimum, every stick event is logged, and the release re-places it on the ray. Both stick axis
    layouts ([2]/[3] and [0]/[1]) work."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    create_room(room_app, "Room A")
    enter_ar(room_app)
    p = room_app.page
    wait_wizard(room_app, "create")
    pt = [0.5, 1.0, -0.5]
    # the [0]/[1] layout first (once a 4-axis pad's stick was seen on [2]/[3], [0]/[1] are its D-pad
    # / touchpad)
    for case, (fwd, back) in enumerate(
        (([0, -1, 0, 0], [0, 1, 0, 0]), ([0, 0, 0, -1], [0, 0, 0, 1]))
    ):
        if case > 0:
            p.evaluate("() => window.__xr.rooms.press('room', 'wiz-cancel')")
            room_app.until("!window.__xr.rooms.wizard().active", timeout=3000)
            p.evaluate("() => window.__xr.rooms.press('room', 'room-recal')")
            room_app.until(
                "window.__xr.rooms.wizard().active === true && window.__xr.rooms.wizard().mode "
                "=== 'create'",
                timeout=3000,
            )
        touch(room_app, pt)
        room_app.until("window.__xr.rooms.wizard().st.points.length === 1", timeout=4000)
        p.evaluate("window.__xr.setAim('alyx')")
        assert p.evaluate("!window.__xr.menu().hidden"), "the menu stays visible"
        # the controller 0.25 m before the point on the line from a group through it; pick one with
        # the sphere in the cone and
        # the ray clear of the menu
        cands = p.evaluate(
            """pt => {
              const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1;
                return a.map(x => x / l); };
              return window.__xr.bodies().filter(b => b.kind === 'group' && !b.fade &&
                b.r > 0.08).map(g => {
                const d = norm([pt[0] - g.pos[0], pt[1] - g.pos[1], pt[2] - g.pos[2]]);
                return { id: g.id, gpos: g.pos, r: g.r, o: [pt[0] + d[0] * 0.25,
                  pt[1] + d[1] * 0.25, pt[2] + d[2] * 0.25] };
              });
            }""",
            pt,
        )
        # while the calibration runs the fleet is hidden and untargetable (alignment isolation), so
        # the sphere behind the point
        # never even becomes the cone target; the hand still stands 0.25 m before the point on that
        # line
        assert cands
        chosen = cands[0]
        o = chosen["o"]
        p.evaluate("m => { window.__xrmockPoses = [m, null]; }", aim_pose(o, pt))
        p.wait_for_timeout(300)
        assert not p.evaluate("window.__xr.grav().targets.left"), (
            "no sphere is a target while aligning"
        )
        # a grip on the placed point is the point drag, never the Alyx hold of the sphere behind it
        p.evaluate("window.__xrmockFire(0, 'squeezestart')")
        room_app.until("!!window.__xr.rooms.wizard().pointDrag", timeout=3000)
        assert not p.evaluate("window.__xr.alyx().holds.left"), (
            "the grip did not start an Alyx hold"
        )
        d0 = p.evaluate("window.__xr.rooms.wizard().pointDrag.dist")
        assert abs(d0 - dist(o, pt)) < 0.05, (d0, dist(o, pt))
        assert p.evaluate("window.__xr.stickOwner('left')") == "room-point"
        # stick forward: farther along the ray (from 0.25 m at 0.6/s, 0.1 m takes ~0.56 s)
        p.evaluate(f"window.__xrmockPad(0, {{ axes: {json.dumps(fwd)} }})")
        p.wait_for_timeout(400)
        d1 = p.evaluate("window.__xr.rooms.wizard().pointDrag.dist")
        if d1 <= d0 + 0.1:
            p.wait_for_timeout(400)
            d1 = p.evaluate("window.__xr.rooms.wizard().pointDrag.dist")
        p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, 0] })")
        assert d1 > d0 + 0.1, (case, d0, d1)
        log = p.evaluate("window.__xr.log(160)")
        assert any("point grab left" in ln for ln in log), log
        assert any("point stick dist" in ln and "moved 1" in ln for ln in log), log
        assert any("stick owner left room-point" in ln for ln in log), log
        # stick back: below 0.2 m and down to the 0.05 m minimum (not the old 0.2 jump)
        p.evaluate(f"window.__xrmockPad(0, {{ axes: {json.dumps(back)} }})")
        end = time.time() + 7
        d2 = d1
        while time.time() < end:
            p.wait_for_timeout(100)
            d2 = p.evaluate("window.__xr.rooms.wizard().pointDrag.dist")
            if d2 is not None and d2 <= 0.05 + 1e-9:
                break
        p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, 0] })")
        assert d2 is not None and abs(d2 - 0.05) < 1e-6, (case, d2)
        log = p.evaluate("window.__xr.log(160)")
        assert any("point stick dist 0.050" in ln and "moved 1" in ln for ln in log), log
        # release: the point is re-placed on the ray at the held distance
        p.wait_for_timeout(140)
        p.evaluate("window.__xrmockFire(0, 'squeezeend')")
        room_app.until("!window.__xr.rooms.wizard().pointDrag", timeout=3000)
        p.wait_for_timeout(150)
        st = p.evaluate("window.__xr.rooms.wizard()")
        assert st["pointDrag"] is None and len(st["st"]["points"]) == 1, st
        pos = st["st"]["points"][0]["pos"]
        assert abs(dist(pos, o) - d2) < 0.03, (case, dist(pos, o), d2)
        assert dist(pos, pt) > 0.15, (case, pos, pt)
        assert p.evaluate("window.__xr.stickOwner('left')") != "room-point"


FINGER_SOURCES_JS = """() => {
  window.__xrmockJoints = true;
  for (const s of window.__xrmockSessions || []) for (const src of (s.inputSources || []))
    src.hand = new Map(['wrist', 'index-finger-tip', 'thumb-tip'].map(n => [n, { jointName: n,
      h: src.handedness }]));
}"""


def finger_sources(app):
    """The controllers report fingers, as a headset with finger tracking does: every source
    carries an XRHand whose joints are tracked."""
    app.page.evaluate(FINGER_SOURCES_JS)
    app.page.wait_for_timeout(200)


def test_fingers_on_a_controller_leave_the_grip_pose_and_the_stick_on_a_held_point(
    room_app,
):
    """with sources that carry fingers the grab pose is never the fingertip (three was asked for the
    hand every frame, which turned the source into a hand for three: its grip pose was never updated
    again and the fingertip became the grab pose), and the stick through the gamepad moves a held
    calibration point along the ray; the 'stick owner ... axes ...' line comes every second while
    the stick is pushed."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    create_room(room_app, "Room A")
    enter_ar(room_app)
    finger_sources(room_app)
    p = room_app.page
    wait_wizard(room_app, "create")
    touch(room_app, W_POINTS[0])
    room_app.until("window.__xr.rooms.wizard().st.points.length === 1", timeout=4000)
    o = [W_POINTS[0][0] + 0.3, 1.2, W_POINTS[0][2] + 1.2]
    p.evaluate("m => { window.__xrmockPoses = [m, null]; }", aim_pose(o, W_POINTS[0]))
    p.wait_for_timeout(300)
    p.evaluate("window.__xrmockFire(0, 'squeezestart')")
    room_app.until("!!window.__xr.rooms.wizard().pointDrag", timeout=3000)
    assert p.evaluate("window.__xr.gripFrom()")[0] in ("grip", "ray"), p.evaluate(
        "window.__xr.gripFrom()"
    )  # never the fingertip of a controller
    d0 = p.evaluate("window.__xr.rooms.wizard().pointDrag.dist")
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, -0.5] })")
    p.wait_for_timeout(2300)
    p.evaluate("window.__xrmockPad(0, { axes: [0, 0, 0, 0] })")
    d1 = p.evaluate("window.__xr.rooms.wizard().pointDrag.dist")
    assert d1 > d0 + 0.3, (d0, d1)
    lines = [
        ln
        for ln in p.evaluate("window.__xr.log(400)")
        if "stick owner left room-point axes 2" in ln
    ]
    assert len(lines) >= 2, lines
    p.evaluate("window.__xrmockFire(0, 'squeezeend')")
    p.wait_for_timeout(200)
    assert p.evaluate("window.__xr.gripFrom()")[0] in ("grip", "ray")


def test_with_fingers_on_a_controller_the_stick_moves_the_menu_held_by_the_ray_and_by_the_hand(
    room_app,
):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    create_room(room_app, "Room A")
    enter_ar(room_app)
    finger_sources(room_app)
    _menu_stick_works(room_app, "fingers, ray")
    _menu_stick_works(room_app, "fingers, hand", near=True)
    assert any(
        "stick owner left panel axes 2" in ln
        for ln in room_app.page.evaluate("window.__xr.log(400)")
    )


PIVOT_OFF = [0.03, -0.02, -0.05]

# turns the left controller about a fixed tip: its origin is always tip - R * off
TURN_ABOUT_TIP_JS = """([off, tip]) => {
  const qrot = (q, v) => {
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]),
      tz = 2 * (x * v[1] - y * v[0]);
    return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz),
      v[2] + w * tz + (x * ty - y * tx)];
  };
  const axis = (ax, ang) => {
    const s = Math.sin(ang / 2) / (Math.hypot(...ax) || 1);
    return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(ang / 2)];
  };
  const qmul = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
  const start = performance.now();
  window.__tipCalStop = false;
  const poseAt = () => {
    if (window.__tipCalStop) return;
    const t = Math.min(1, (performance.now() - start) / 1000 / 5.4);
    const q = qmul(
      axis([0.3, 1, 0.2], Math.sin(t * Math.PI * 2) * 0.75 + 0.05),
      axis([1, 0.2, 0.1], Math.sin(t * Math.PI) * 0.7));
    const ro = qrot(q, off);
    const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(a => qrot(q, a));
    window.__xrmockPoses = [
      [...x, 0, ...y, 0, ...z, 0, tip[0] - ro[0], tip[1] - ro[1], tip[2] - ro[2], 1], null];
  };
  poseAt();
  window.__tipCalTimer = setInterval(poseAt, 10);
}"""


def test_points_page_calibrates_the_tip_from_a_turn_about_it(room_app):
    aligned_room_session(room_app)
    enter_ar(room_app)
    p = room_app.page
    p.evaluate("window.__xr.rooms.openPage('room')")
    room_app.until("window.__xr.rooms.page() === 'room'", timeout=4000)
    room_press(room_app, "page-points")
    room_app.until("window.__xr.rooms.page() === 'points'", timeout=4000)
    ids = [b["id"] for b in p.evaluate("window.__xr.rooms.pageButtons()")]
    assert "pt-tipcal-left" in ids, ids
    p.evaluate(TURN_ABOUT_TIP_JS, [PIVOT_OFF, [0.25, 1.25, -0.5]])
    p.wait_for_timeout(350)
    room_press(room_app, "pt-tipcal-left", "points")
    room_app.until("window.__xr.toasts().some(t => /Tip calibrated/.test(t))", timeout=20000)
    p.evaluate("""() => {
      window.__tipCalStop = true;
      clearInterval(window.__tipCalTimer);
      window.__xrmockPoses = [null, null];
    }""")
    prefs = p.evaluate("JSON.parse(localStorage.getItem('xr-prefs') || '{}')")
    tc = (prefs or {}).get("tipCal") or {}
    got = (tc.get("left") or {}).get("off")
    assert got and len(got) == 3, tc
    for i in range(3):
        assert abs(got[i] - PIVOT_OFF[i]) <= 0.01, (got, PIVOT_OFF)
