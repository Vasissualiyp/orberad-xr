"""Rooms in the headset view, in an emulated immersive session with anchors: the start page, the
wizard, a relaunch, pinned chats, the menu's room row and the launch prompt."""

import json
import math

import pytest
from playwright.sync_api import expect

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    AGENT,
    BASE,
    W_POINTS,
    aligned_room_session,
    api_post,
    api_xr,
    create_room,
    dist,
    do_calibrate,
    enter_ar,
    hand_select,
    install_mock,
    leave,
    open_start,
    plugin_env,
    pose,
    room_app,
    room_ro_app,
    room_row,
    set_rooms_cfg,
    touch,
    w_of_local_place,
    w_of_room_place,
    wait_room,
    wait_wizard,
)

pytestmark = pytest.mark.e2e


def test_no_room_is_unchanged(room_app):
    install_mock(room_app)
    open_start(room_app)
    p = room_app.page
    data = p.evaluate("fetch('/api/x/xr/').then(r => r.json())")
    assert "rooms" not in data and "room" not in data and "travel" not in data
    assert not room_app.room_writes()
    enter_ar(room_app, expect_rooms=False)
    assert p.evaluate("window.__xr.rooms === undefined") is True
    assert not room_app.room_writes()
    calls = p.evaluate("window.__xrmockCalls || []")
    assert len(calls) >= 1
    opts = calls[0]["opts"]
    assert opts == {
        "requiredFeatures": ["local-floor"],
        "optionalFeatures": [
            "bounded-floor",
            "hand-tracking",
            "layers",
        ],  # `layers` is requested (and only logged)
    }, opts
    assert "anchors" not in opts.get("optionalFeatures", [])


def test_start_page_rooms(room_app):
    install_mock(room_app)
    open_start(room_app)
    p = room_app.page
    rid = create_room(room_app, "Room A")
    expect(p.get_by_test_id("xr-room-" + rid)).to_be_checked()
    data = api_xr(room_app)
    assert data["room"]["id"] == rid and data["travel"] is False
    # reload keeps the room selected
    p.reload()
    open_start(room_app)
    expect(p.get_by_test_id("xr-room-" + rid)).to_be_checked()
    # travel
    p.get_by_test_id("xr-room-travel").check()
    room_app.until(
        "fetch('/api/x/xr/').then(r => r.json()).then(d => d.travel === true && d.room === null)"
    )
    p.reload()
    open_start(room_app)
    expect(p.get_by_test_id("xr-room-travel")).to_be_checked()
    # back to the room, rename
    p.get_by_test_id("xr-room-" + rid).check()
    room_app.until(
        "fetch('/api/x/xr/').then(r => r.json()).then(d => d.travel === false && !!d.room)"
    )
    p.once("dialog", lambda d: d.accept("Room B"))
    p.get_by_test_id("xr-room-rename-" + rid).click()
    room_app.until(
        "fetch('/api/x/xr/').then(r => r.json()).then(d => d.room && d.room.name === 'Room B')"
    )
    expect(p.locator(f'label:has(input[data-testid="xr-room-{rid}"])')).to_contain_text("Room B")
    # delete
    p.once("dialog", lambda d: d.accept())
    p.get_by_test_id("xr-room-delete-" + rid).click()
    room_app.until("fetch('/api/x/xr/').then(r => r.json()).then(d => !('rooms' in d))")
    expect(p.get_by_test_id("xr-room-" + rid)).to_have_count(0)
    expect(p.get_by_test_id("xr-room-none")).to_be_visible()


def test_create_room_by_three_touches(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    room = do_calibrate(room_app, rid, "create")
    calib = room["calib"]
    assert len(calib["points"]) == 3, calib
    assert abs(calib["points"][0]["pos"][0]) < 0.005
    assert abs(calib["points"][0]["pos"][2]) < 0.005
    assert room["aligned"]["strategy"] == "calib"
    res = room["aligned"].get("residual_cm")
    assert res is not None and res < 0.1, room["aligned"]
    assert abs(room["aligned"].get("floor_dy_cm", 0)) < 0.1


def test_place_debug_objects_and_save(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    # let the calibration save settle
    room_app.page.wait_for_timeout(1300)
    before = len(room_app.room_saves())
    kinds = ["cube", "axes", "ruler", "grid", "pillar", "pin"]
    wpos = {
        "cube": [0.25, 0.75, -0.5],
        "axes": [-0.25, 1.0, -0.5],
        "ruler": [0.25, 0.25, -0.5],
        "grid": [0.5, 0.5, -0.75],
        "pillar": [0.0, 0.5, -1.25],
        "pin": [0.75, 0.75, -0.5],
    }
    room_app.page.evaluate(
        """([kinds, wpos]) => {
          for (const k of kinds) window.__xr.rooms.place(k, wpos[k]);
        }""",
        [kinds, wpos],
    )
    room = wait_room(room_app, rid, lambda r: len(r.get("objects") or []) == 6, timeout=6000)
    objs = sorted(room["objects"], key=lambda o: o["n"])
    assert [o["n"] for o in objs] == [1, 2, 3, 4, 5, 6], objs
    assert [o["kind"] for o in objs] == kinds
    by_kind = {o["kind"]: o for o in objs}
    assert abs(by_kind["grid"]["pos"][1]) < 1e-6
    assert abs(by_kind["pillar"]["pos"][1]) < 1e-6
    after = len(room_app.room_saves())
    assert after - before == 1, (before, after)


def test_relaunch_moved_origin_needs_align(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    # place one object and mark it as a reference
    room_app.page.evaluate("() => window.__xr.rooms.place('cube', [0.25, 1.0, -0.5])")
    room = wait_room(room_app, rid, lambda r: len(r.get("objects") or []) == 1)
    oid = room["objects"][0]["id"]
    room_app.page.evaluate(
        """id => {
          const r = window.__xr.rooms;
          r.press('room', 'page-objects');
          r.press('objects', 'obj-ref-' + id);
        }""",
        oid,
    )
    wait_room(room_app, rid, lambda r: r["objects"] and r["objects"][0].get("ref") is True)
    saved_room_pos = list(room["objects"][0]["pos"])
    w_before = w_of_room_place(room_app, saved_room_pos)
    # exit and reload with a moved origin
    leave(room_app)
    set_rooms_cfg(
        room_app,
        {"origin": {"yaw": 0.5, "pos": [0.5, 0.0, -0.25]}, "features": ["local-floor"]},
    )
    open_start(room_app)
    enter_ar(room_app)
    room_app.until("window.__xr.rooms.status().code === 'unaligned'", timeout=8000)
    assert room_app.page.evaluate("window.__xr.rooms.T() === null") is True
    assert any(
        "Room not aligned: Menu > Room > Align" in t
        for t in room_app.page.evaluate("window.__xr.toasts()")
    )
    # align by touching the same W points
    do_calibrate(room_app, rid, "align")
    T = room_app.page.evaluate("window.__xr.rooms.T()")
    assert T is not None
    w_after = w_of_room_place(room_app, saved_room_pos)
    assert dist(w_before, w_after) < 0.001, (w_before, w_after)
    # persistence test: re-mark at the same W spot -> ~0 drift, send report, probe carries drift
    room_app.page.evaluate(
        """id => {
          const r = window.__xr.rooms;
          r.press('room', 'page-test');
          r.press('test', 'test-restart-page');
          r.press('test', 'test-remark-' + id);
        }""",
        oid,
    )
    wait_wizard(room_app, "remark")
    touch(room_app, [0.25, 1.0, -0.5])
    room_app.until("window.__xr.rooms.driftInfo().rows.length === 1", timeout=5000)
    row = room_app.page.evaluate("window.__xr.rooms.driftInfo().rows[0]")
    assert row["cm"] < 0.5 and row["deg"] < 0.5, row
    room_app.page.evaluate("() => window.__xr.rooms.press('test', 'test-send')")
    room = wait_room(room_app, rid, lambda r: len(r.get("tests") or []) >= 1, timeout=6000)
    assert room["tests"][-1]["restart"] == "page"
    assert room["tests"][-1]["rows"][0]["cm"] < 0.5
    # exit and send the start page report: the probe's rooms block carries the drift
    leave(room_app)
    with room_app.page.expect_request(
        lambda r: r.method == "POST" and r.url.endswith("/api/x/xr/probe")
    ) as ri:
        room_app.page.get_by_test_id("xr-report").click()
    report = ri.value.post_data_json["report"]
    assert "rooms" in report and report["rooms"]["drift"], report.get("rooms")
    assert report["rooms"]["drift"][0]["n"] == 1


@pytest.mark.parametrize("via", ["menu", "prompt"])
def test_aligning_through_the_menu_or_the_prompt_ends_aligned_everywhere(room_app, via):
    """after Menu > Room > Align (the prompt not used) the prompt, the menu's Room row and the
    status all say aligned."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    leave(room_app)
    set_rooms_cfg(
        room_app,
        {"origin": {"yaw": 0.5, "pos": [0.5, 0.0, -0.25]}, "features": ["local-floor"]},
    )
    open_start(room_app)
    enter_ar(room_app)
    p = room_app.page
    room_app.until("window.__xr.rooms.status().code === 'unaligned'", timeout=8000)
    room_app.until("window.__xr.roomPrompt().id === 'xr-room-prompt'", timeout=5000)
    if via == "prompt":
        p.evaluate("window.__xr.press('xr-room-prompt', 'calibrate')")
    else:
        p.evaluate(
            "window.__xr.rooms.openPage('room'); window.__xr.rooms.press('room', 'room-align')"
        )
    do_calibrate(room_app, rid, "align")
    assert p.evaluate("window.__xr.rooms.status().code") != "unaligned"
    assert p.evaluate("window.__xr.rooms.T() !== null") is True
    room_app.until("window.__xr.roomPrompt().id === null", timeout=3000)
    row = room_row(p)
    assert (
        row["btn"]["label"] == "Room" and row["pill"]["text"] == "aligned" and not row["accent"]
    ), row


def test_launch_prompt_appears_for_an_aligned_room_with_residual_and_age(room_app):
    """the small two-button prompt shows on launch even when the stored record says aligned, with
    its residual and age"""
    aligned_room_session(room_app)
    open_start(room_app)
    enter_ar(room_app)
    p = room_app.page
    room_app.until("window.__xr.roomPrompt().id === 'xr-room-prompt'", timeout=6000)
    text = p.evaluate("window.__xr.roomPrompt().text")
    assert "Room A: align now?" in text and "aligned" in text and "cm" in text, text
    assert "not aligned" not in text, text
    # Later dismisses it and it does not come back in this session
    p.evaluate("window.__xr.press('xr-room-prompt', 'later')")
    room_app.until("window.__xr.roomPrompt().id === null", timeout=3000)
    p.wait_for_timeout(800)
    assert p.evaluate("window.__xr.roomPrompt().id") is None
    assert p.evaluate("window.__xr.rooms.wizard().active") is False


def test_launch_prompt_sits_above_the_left_wrist_and_follows_it_when_the_user_stands_turned(
    room_app,
):
    """a user who starts the session turned 180 degrees (home yaw pi). The prompt is placed from the
    wrist slot's WORLD point turned into the home frame: it stands above the left controller (not
    mirrored in front of the user) and moves the same way."""
    aligned_room_session(room_app)
    open_start(room_app)
    p = room_app.page
    p.evaluate("window.__xrmockHeadYaw = Math.PI")
    enter_ar(room_app)
    room_app.until("window.__xr.roomPrompt().id === 'xr-room-prompt'", timeout=6000)
    room_app.until(
        "window.__xr.view() && Math.abs(Math.abs(window.__xr.view().yaw) - Math.PI) < 0.1",
        timeout=4000,
    )

    def at(x):
        p.evaluate("m => { window.__xrmockPoses = [m, null]; }", pose(x, 1.1, 0.35, math.pi))
        room_app.until("(window.__xr.roomPromptWorld() || {}).slot === 0", timeout=4000)
        p.wait_for_timeout(400)
        return p.evaluate("window.__xr.roomPromptWorld()")

    a = at(0.25)
    want = [a["slotPos"][0], a["slotPos"][1] + 0.2, a["slotPos"][2]]
    assert math.dist(a["pos"], want) < 0.06, ("above the wrist", a, want)
    b = at(0.05)
    assert b["pos"][0] - a["pos"][0] < -0.15, (
        "moves with the controller, not mirrored",
        a["pos"],
        b["pos"],
    )
    p.evaluate("window.__xrmockHeadYaw = 0")


def test_launch_prompt_for_an_unaligned_room_then_align_now_starts_the_wizard(room_app):
    aligned_room_session(room_app)
    set_rooms_cfg(
        room_app, {"origin": {"yaw": 0.5, "pos": [0.5, 0.0, -0.25]}, "features": ["local-floor"]}
    )
    open_start(room_app)
    enter_ar(room_app)
    p = room_app.page
    room_app.until("window.__xr.roomPrompt().id === 'xr-room-prompt'", timeout=6000)
    assert "not aligned" in p.evaluate("window.__xr.roomPrompt().text")
    p.evaluate("window.__xr.press('xr-room-prompt', 'calibrate')")
    room_app.until("window.__xr.rooms.wizard().active === true", timeout=4000)
    assert p.evaluate("window.__xr.roomPrompt().id") is None
    p.wait_for_timeout(800)
    assert p.evaluate("window.__xr.roomPrompt().id") is None


def test_launch_prompt_closes_when_an_alignment_starts_by_other_means(room_app):
    aligned_room_session(room_app)
    open_start(room_app)
    enter_ar(room_app)
    p = room_app.page
    room_app.until("window.__xr.roomPrompt().id === 'xr-room-prompt'", timeout=6000)
    p.evaluate("window.__xr.rooms.openPage('room'); window.__xr.rooms.press('room', 'room-align')")
    room_app.until("window.__xr.roomPrompt().id === null", timeout=3000)


def test_no_launch_prompt_without_a_room(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    p = room_app.page
    p.goto(room_app.url + "/x/xr/")
    enter_ar(room_app, expect_rooms=False)
    p.wait_for_timeout(1200)
    assert p.evaluate("window.__xr.roomPrompt().id") is None


def test_relaunch_with_persistent_anchors(room_app):
    install_mock(
        room_app,
        rooms={"features": ["local-floor", "anchors"], "persist": True},
    )
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    room_app.page.evaluate("() => window.__xr.rooms.place('cube', [0.25, 0.75, -0.5])")
    room = wait_room(
        room_app,
        rid,
        lambda r: r.get("anchors") and len(r["anchors"]) >= 1 and len(r.get("objects") or []) == 1,
        timeout=8000,
    )
    handle = room["anchors"][0]["handle"]
    assert handle and isinstance(handle, str)
    stored = room_app.page.evaluate("JSON.parse(localStorage.getItem('__xrmockAnchors') || '{}')")
    assert handle in stored
    saved_room_pos = list(room["objects"][0]["pos"])
    w_before = w_of_room_place(room_app, saved_room_pos)
    leave(room_app)
    set_rooms_cfg(
        room_app,
        {
            "origin": {"yaw": 0.75, "pos": [-0.5, 0.0, 0.5]},
            "features": ["local-floor", "anchors"],
            "persist": True,
        },
    )
    open_start(room_app)
    enter_ar(room_app)
    room_app.until("window.__xr.rooms.status().code === 'anchored'", timeout=8000)
    assert room_app.page.evaluate("!window.__xr.rooms.wizard().active") is True
    w_after = w_of_room_place(room_app, saved_room_pos)
    assert dist(w_before, w_after) < 0.002, (w_before, w_after)


def test_session_anchor_follows_reset(room_app):
    install_mock(room_app, rooms={"features": ["local-floor", "anchors"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    room_app.page.evaluate("() => window.__xr.rooms.place('cube', [0.25, 0.75, -0.5])")
    room = wait_room(room_app, rid, lambda r: len(r.get("objects") or []) == 1)
    w_before = w_of_room_place(room_app, room["objects"][0]["pos"])
    room_app.page.wait_for_timeout(400)
    room_app.page.evaluate("window.__xrroomReset({ pos: [0.25, 0, -0.15], yaw: 0.2 })")
    room_app.page.wait_for_timeout(800)
    assert room_app.page.evaluate("window.__xr.rooms.status().code") == "calibrated"
    w_after = w_of_room_place(room_app, room["objects"][0]["pos"])
    assert dist(w_before, w_after) < 0.003, (w_before, w_after)
    # without anchors the same reset marks the room needs-check
    leave(room_app)
    set_rooms_cfg(
        room_app,
        {"origin": {"yaw": 0.5, "pos": [0.5, 0.0, -0.25]}, "features": ["local-floor"]},
    )
    open_start(room_app)
    rid2 = create_room(room_app, "Room B")
    enter_ar(room_app)
    do_calibrate(room_app, rid2, "create")
    room_app.page.wait_for_timeout(300)
    room_app.page.evaluate("window.__xrroomReset({ pos: [0.25, 0, -0.15], yaw: 0.2 })")
    room_app.until("window.__xr.rooms.status().code === 'needs-check'", timeout=5000)


def touch_check(app, pos, tries=3):
    """The one-point check: press again while the wizard still waits in check mode (a press lost in
    a headless frame stall). Safe: a check is evaluated once (checkDone), and a finished check
    closes the wizard."""
    for _ in range(tries):
        touch(app, pos, settle=400)
        try:
            app.until(
                "!window.__xr.rooms.wizard().active || window.__xr.rooms.wizard().mode !== 'check'",
                timeout=2500,
            )
            return
        except AssertionError:
            pass


def test_stage_hint_and_check(room_app):
    stage = {
        "yaw": 0.0,
        "pos": [0.0, 0.0, 0.0],
        "bounds": [
            {"x": -1, "z": -1},
            {"x": 1, "z": -1},
            {"x": 1, "z": 1},
            {"x": -1, "z": 1},
        ],
    }
    install_mock(room_app, rooms={"features": ["local-floor", "bounded-floor"], "stage": stage})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    room = do_calibrate(room_app, rid, "create")
    assert room["fingerprint"]["stage"] is not None
    leave(room_app)
    # moved origin, same stage in W -> stage hint, amber, one-point check
    moved = {"yaw": 0.25, "pos": [0.5, 0.0, -0.25]}
    set_rooms_cfg(
        room_app,
        {"origin": moved, "features": ["local-floor", "bounded-floor"], "stage": stage},
    )
    open_start(room_app)
    enter_ar(room_app)
    room_app.until("window.__xr.rooms.status().code === 'stage'", timeout=8000)
    assert room_app.page.evaluate("window.__xr.rooms.status().colour") == "#ffb020"
    wait_wizard(room_app, "check")
    touch_check(room_app, W_POINTS[0])
    room_app.until(
        "window.__xr.rooms.status().code !== 'stage' && window.__xr.rooms.status().code !== "
        "'unaligned'",
        timeout=5000,
    )
    room = wait_room(
        room_app,
        rid,
        lambda r: r.get("aligned") and r["aligned"].get("strategy") == "stage+check",
        timeout=6000,
    )
    assert room_app.page.evaluate("!window.__xr.rooms.wizard().active") is True
    # the stage moves by 0.3 m (recenter): a new session's hint misses, the check refuses
    leave(room_app)
    moved_stage = dict(stage, pos=[0.3, 0.0, 0.0])
    set_rooms_cfg(
        room_app,
        {
            "origin": {"yaw": 0.25, "pos": [0.25, 0.0, 0.25]},
            "features": ["local-floor", "bounded-floor"],
            "stage": moved_stage,
        },
    )
    open_start(room_app)
    enter_ar(room_app)
    room_app.until("window.__xr.rooms.status().code === 'stage'", timeout=8000)
    wait_wizard(room_app, "check")
    touch_check(room_app, W_POINTS[0])
    # toastLog, not toasts(): the headless mock can stall frames (and evaluate) for over 3 s, longer
    # than a toast lives
    room_app.until(
        "window.__xr.toastLog().some(t => t.startsWith('This does not look like'))",
        timeout=5000,
    )
    assert room_app.page.evaluate("window.__xr.rooms.status().code") == "unaligned"


def test_pin_chat_to_room(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    # a room whose pin never wrote set:true is pinned for everything (old false flags are ignored):
    # no pin toggle is needed for the chat to be saved in room space
    hand_select(room_app, AGENT)
    room_app.until(
        f"window.__xr.panels().some(p => p.kind === 'chat' && p.agent === {json.dumps(AGENT)})",
        timeout=8000,
    )
    # the panel place stored in the layout is in room coordinates
    room_app.until("window.__xr.pending() === 0", timeout=5000)
    lay = room_app.page.evaluate("window.__xr.layout()")
    panels = [p for p in lay["panels"] if p.get("type") == "chat" and p.get("agent") == AGENT]
    assert len(panels) == 1, panels
    place = panels[0]["place"]
    assert place.get("space") == {"room": rid}, place
    saved_room_place = list(place["pos"])
    w_before = w_of_room_place(room_app, saved_room_place)
    leave(room_app)
    # reload moved origin + align: the chat is back at the same W place
    set_rooms_cfg(
        room_app,
        {"origin": {"yaw": 0.5, "pos": [0.5, 0.0, -0.25]}, "features": ["local-floor"]},
    )
    open_start(room_app)
    enter_ar(room_app)
    do_calibrate(room_app, rid, "align")
    room_app.until(
        f"window.__xr.panels().some(p => p.kind === 'chat' && p.agent === {json.dumps(AGENT)})",
        timeout=8000,
    )
    room_app.until("window.__xr.pending() === 0", timeout=5000)
    room_app.page.wait_for_timeout(300)
    chat = next(
        p
        for p in room_app.page.evaluate("window.__xr.panels()")
        if p["kind"] == "chat" and p["agent"] == AGENT
    )
    w_after = w_of_local_place(room_app, chat["pos"])
    assert dist(w_before, w_after) < 0.01, (w_before, w_after, chat)
    # a different room selected: the chat takes a default slot and the stored place is unchanged
    leave(room_app)
    set_rooms_cfg(
        room_app,
        {"origin": {"yaw": 0.5, "pos": [0.5, 0.0, -0.25]}, "features": ["local-floor"]},
    )
    open_start(room_app)
    rid2 = create_room(room_app, "Room B")
    enter_ar(room_app)
    do_calibrate(room_app, rid2, "create")
    room_app.until(
        f"window.__xr.panels().some(p => p.kind === 'chat' && p.agent === {json.dumps(AGENT)})",
        timeout=8000,
    )
    room_app.until("window.__xr.pending() === 0", timeout=5000)
    chat2 = next(
        p
        for p in room_app.page.evaluate("window.__xr.panels()")
        if p["kind"] == "chat" and p["agent"] == AGENT
    )
    # default slot (not the place in Room A)
    w_slot = w_of_local_place(room_app, chat2["pos"])
    assert dist(w_slot, w_before) > 0.05, (w_slot, w_before)
    lay2 = room_app.page.evaluate("window.__xr.layout()")
    p2 = [p for p in lay2["panels"] if p.get("type") == "chat" and p.get("agent") == AGENT]
    assert len(p2) == 1 and p2[0]["place"]["space"] == {"room": rid}, p2
    assert dist(p2[0]["place"]["pos"], saved_room_place) < 1e-6, (
        p2[0]["place"]["pos"],
        saved_room_place,
    )


def test_read_only_rooms(room_ro_app):
    install_mock(room_ro_app)
    open_start(room_ro_app)
    p = room_ro_app.page
    expect(p.get_by_test_id("xr-rooms")).to_be_visible()
    expect(p.get_by_test_id("xr-room-none")).to_be_visible()
    expect(p.get_by_test_id("xr-room-travel")).to_be_disabled()
    expect(p.get_by_test_id("xr-room-new")).to_have_count(0)
    expect(p.get_by_test_id("xr-probe-ar")).to_have_count(0)
    p.wait_for_timeout(300)
    assert not room_ro_app.room_writes()


def test_room_deleted_elsewhere(room_app, open_page):
    # opened before the session: a second page loads slowly while one is drawing
    other = open_page(room_app.server, "/x/xr/")
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    # deleted by another signed-in device
    api_post(other, f"{BASE}/rooms/{rid}/delete", {})
    room_app.until("window.__xr.rooms.status().code === 'unaligned'", timeout=5000)
    assert room_app.page.evaluate("window.__xr.rooms.T() === null") is True
    assert room_app.page.evaluate("window.__xr.rooms.objects().length") == 0
    assert any("Room deleted" in t for t in room_app.page.evaluate("window.__xr.toasts()"))
