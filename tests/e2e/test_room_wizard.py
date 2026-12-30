"""The calibration wizard: refused point sets, what it does not swallow, idle and hand jitter, the
no-room page and the debug shapes."""

import pytest
from playwright.sync_api import expect

from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    api_xr,
    create_room,
    enter_ar,
    fetch_room,
    install_mock,
    leave,
    open_start,
    plugin_env,
    pose,
    press_when_ready,
    room_app,
    room_row,
    touch,
    wait_room,
    wait_wizard,
)

pytestmark = pytest.mark.e2e


def test_bad_calibration_refused(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    wait_wizard(room_app, "create")
    # two points only 0.3 m apart -> Done refuses
    touch(room_app, [0.0, 0.0, 0.0])
    room_app.until("window.__xr.rooms.wizard().markers.length === 1")
    touch(room_app, [0.3, 0.0, 0.0])
    room_app.until("window.__xr.rooms.wizard().markers.length === 2")
    room_app.page.evaluate("() => window.__xr.rooms.press('room', 'wiz-done')")
    room_app.until("window.__xr.toasts().some(t => /too close/i.test(t))", timeout=3000)
    room = fetch_room(room_app, rid)
    assert room.get("calib") is None and room.get("aligned") is None
    # undo both, capture three collinear points -> Done refuses
    room_app.page.evaluate(
        "() => { window.__xr.rooms.press('room', 'wiz-undo'); window.__xr.rooms.press('room', "
        "'wiz-undo'); }"
    )
    room_app.until("window.__xr.rooms.wizard().markers.length === 0")
    for i, pt in enumerate([[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [2.0, 0.0, 0.0]]):
        touch(room_app, pt)
        room_app.until(f"window.__xr.rooms.wizard().markers.length === {i + 1}")
    room_app.page.evaluate("() => window.__xr.rooms.press('room', 'wiz-done')")
    room_app.until("window.__xr.toasts().some(t => /line/i.test(t))", timeout=3000)
    room = fetch_room(room_app, rid)
    assert room.get("calib") is None and room.get("aligned") is None


def test_no_wizard_at_start_only_a_hint(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    create_room(room_app, "Room A")
    enter_ar(room_app)
    room_app.until(
        "window.__xr.toasts().some(t => t.includes('Menu > Room > Align'))",
        timeout=6000,
    )
    room_app.page.wait_for_timeout(600)
    assert room_app.page.evaluate("window.__xr.rooms.wizard().active") is False
    assert room_app.page.evaluate("window.__xr.rooms.status().code") == "unaligned"


def test_open_wizard_swallows_nothing(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    create_room(room_app, "Room A")
    enter_ar(room_app)
    wait_wizard(room_app, "create")
    p = room_app.page
    res = p.evaluate(
        """() => {
          const r = window.__xr.rooms, none = { kind: 'none' };
          const out = {};
          out.hover = r.onInput({ t: 'hover', hand: 'right', hit: none });
          out.squeeze = r.onInput({ t: 'squeezestart', hand: 'left', hit: none });
          out.squeezeEnd = r.onInput({ t: 'squeezeend', hand: 'left' });
          out.onAgent = r.onInput({ t: 'select', hand: 'right', hit: { kind: 'agent', id: 'x' } });
          out.onGroup = r.onInput({ t: 'select', hand: 'right', hit: { kind: 'group', id: 'g' } });
          out.onPanel = r.onInput({ t: 'select', hand: 'right', hit: { kind: 'panel', id: 'p' } });
          out.markers = r.wizard().markers.length;
          return out;
        }"""
    )
    assert res == {
        "hover": False,
        "squeeze": False,
        "squeezeEnd": False,
        "onAgent": False,
        "onGroup": False,
        "onPanel": False,
        "markers": 0,
    }, res
    # the menu still opens and answers while the wizard is open
    p.evaluate("() => window.__xr.rooms.press('room', 'close')")
    assert p.evaluate("window.__xr.rooms.wizard().active") is True
    # Cancel works; so does Esc
    p.evaluate("() => window.__xr.rooms.press('room', 'wiz-cancel')")
    assert p.evaluate("window.__xr.rooms.wizard().active") is False
    wait_wizard(room_app, "create")
    p.evaluate("() => window.__xr.ev({ t: 'cancel', hand: 'mouse' })")
    assert p.evaluate("window.__xr.rooms.wizard().active") is False


def test_wizard_cancels_itself_after_180_idle_seconds(room_app):
    # 180 s (was 60 s) with no capture and no tip movement
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    create_room(room_app, "Room A")
    enter_ar(room_app)
    wait_wizard(room_app, "create")
    room_app.page.evaluate(
        "() => { const o = Date.now.bind(Date); Date.now = () => o() + 181000; }"
    )
    room_app.until("window.__xr.rooms.wizard().active === false", timeout=5000)
    assert any("cancelled" in t for t in room_app.page.evaluate("window.__xr.toasts()"))


def test_hand_jitter_captures_and_real_motion_does_not(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    create_room(room_app, "Room A")
    enter_ar(room_app)
    wait_wizard(room_app, "create")
    p = room_app.page
    jitter = """([pose, mm]) => {
      if (window.__jit) clearInterval(window.__jit);
      let k = 0;
      window.__jit = setInterval(() => {
        k++;
        const m = pose.slice();
        m[12] += Math.sin(k * 1.7) * mm / 1000; m[13] += Math.cos(k * 2.3) * mm / 1000;
          m[14] += Math.sin(k * 3.1) * mm / 1000;
        window.__xrmockPoses = [m, null];
      }, 14);
    }"""
    p.evaluate(jitter, [pose(0.25, 0.0, -0.25, pitch=-1.2), 4])
    p.wait_for_timeout(700)
    press_when_ready(room_app)
    room_app.until("window.__xr.rooms.wizard().markers.length === 1", timeout=4000)
    # real motion: 0.5 m/s sweep -> Hold still, no marker
    p.evaluate(
        """() => {
          clearInterval(window.__jit);
          const base = performance.now();
          window.__jit = setInterval(() => {
            const z = -0.25 - 0.5 * (performance.now() - base) / 1000;
            window.__xrmockPoses = [[1,0,0,0, 0,Math.cos(-1.2),-Math.sin(-1.2),0,
              0,Math.sin(-1.2),Math.cos(-1.2),0, 0.25,0,z,1], null];
          }, 14);
        }"""
    )
    p.wait_for_timeout(700)
    p.evaluate(
        "() => { window.__xrmockFire(0, 'selectstart'); window.__xrmockFire(0, 'selectend'); }"
    )
    room_app.until("window.__xr.toasts().some(t => t === 'Hold still')", timeout=4000)
    assert p.evaluate("window.__xr.rooms.wizard().markers.length") == 1
    p.evaluate("() => clearInterval(window.__jit)")


def test_debug_objects_without_alignment(room_app):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    p = room_app.page
    assert p.evaluate("window.__xr.rooms.T()") is None
    p.evaluate("() => window.__xr.rooms.press('objects', 'obj-cube')")
    assert p.evaluate("window.__xr.rooms.placing()") == "cube"
    # the grips/menu are not blocked while placing
    res = p.evaluate(
        "() => ({ hover: window.__xr.rooms.onInput({ t: 'hover', hand: 'right', hit: { kind: "
        "'none' } }), sq: window.__xr.rooms.onInput({ t: 'squeezestart', hand: 'left', hit: { "
        "kind: 'none' } }) })"
    )
    assert res == {"hover": False, "sq": False}, res
    p.evaluate("() => window.__xr.rooms.place('cube', [0.25, 0.75, -0.5])")
    room = wait_room(room_app, rid, lambda r: len(r.get("objects") or []) == 1)
    assert room["objects"][0]["kind"] == "cube"
    assert p.evaluate("window.__xr.rooms.status().code") == "unaligned"
    assert room.get("aligned") is None
    # Esc leaves placing mode
    p.evaluate("() => window.__xr.ev({ t: 'cancel', hand: 'mouse' })")
    assert p.evaluate("window.__xr.rooms.placing()") is None


def test_menu_room_button_places_a_debug_object_from_a_fresh_store(room_app):
    """No room at all: Menu > Room opens the no-room page; one tap on Cube makes "Test room"
    (unaligned), places a cube in front of the user as a reference; after a reload the room is back
    and the Persistence test shows the cube's drift row."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    p = room_app.page
    p.goto(room_app.url + "/x/xr/")
    data = api_xr(room_app)
    assert "rooms" not in data and "room" not in data  # a fresh store
    enter_ar(room_app, expect_rooms=False)
    assert p.evaluate("window.__xr.rooms === undefined") is True
    p.evaluate("window.__xr.press('xr-menu', 'page-room')")
    room_app.until(
        "(() => { const n = window.__xr.noRoom(); return !!n && n.open; })()",
        timeout=4000,
    )
    p.evaluate("window.__xr.press('xr-noroom', 'noroom-obj-cube')")
    room_app.until("!!window.__xr.rooms && window.__xr.rooms.objects().length === 1", timeout=8000)
    obj = p.evaluate("window.__xr.rooms.objects()[0]")
    assert obj["kind"] == "cube" and obj["ref"] is True, obj
    assert p.evaluate("window.__xr.rooms.status().code") == "unaligned"
    assert p.evaluate("window.__xr.rooms.page()") == "objects"
    data = api_xr(room_app)
    assert data["room"]["name"] == "Test room" and data["travel"] is False, data.get("room")
    rid = data["room"]["id"]
    wait_room(room_app, rid, lambda r: len(r.get("objects") or []) == 1)
    # a second shape goes into the same room (no second Test room)
    p.evaluate("window.__xr.press('xr-menu', 'page-room')")
    assert p.evaluate("window.__xr.rooms.page()") == "room"
    # leave and come back: the room is selected, the cube is there, the test page has its row
    leave(room_app)
    open_start(room_app)
    enter_ar(room_app)
    assert [o["kind"] for o in p.evaluate("window.__xr.rooms.objects()")] == ["cube"]
    assert len(api_xr(room_app)["rooms"]) == 1
    p.evaluate(
        "() => { const r = window.__xr.rooms; r.press('room', 'page-test'); r.press('test', "
        "'test-restart-page'); }"
    )
    rows = p.evaluate("window.__xr.rooms.pageRows()")
    assert any(r.startswith("1   cube") for r in rows), rows
    oid = obj["id"]
    p.evaluate("id => window.__xr.rooms.press('test', 'test-remark-' + id)", oid)
    wait_wizard(room_app, "remark")
    touch(room_app, list(obj["pos"]))
    room_app.until("window.__xr.rooms.driftInfo().rows.length === 1", timeout=5000)
    row = p.evaluate("window.__xr.rooms.driftInfo().rows[0]")
    assert row["cm"] < 1.0, row
    rows = p.evaluate("window.__xr.rooms.pageRows()")
    assert any(r.startswith("1   cube") and "—" not in r for r in rows), (
        rows
    )  # the drift row is filled in


def test_a_new_room_is_selected_with_a_hint_and_the_headset_offers_calibration_without_blocking(
    room_app,
):
    """Create selects the room and the page says where calibration lives; in the headset the menu's
    Room row (a normal-size amber button above Exit) names the state, a small prompt offers
    Calibrate now / Later, Later hides it for the session, Calibrate now starts the create wizard
    (its first screen tells what to touch), and the prompt never blocks input."""
    install_mock(room_app)
    p = room_app.page
    open_start(room_app)
    rid = create_room(room_app, "Room C")
    expect(p.get_by_test_id("xr-room-hint")).to_be_visible()
    assert "Calibrate" in p.get_by_test_id("xr-room-hint").inner_text()
    assert p.get_by_test_id("xr-room-" + rid).is_checked()
    assert "Room C · not calibrated" in p.get_by_test_id("xr-rooms").inner_text()
    enter_ar(room_app)
    room_app.until("window.__xr.roomPrompt().id === 'xr-room-prompt'", timeout=5000)
    row = room_row(p)
    btn = row["btn"]
    assert (
        btn["h"] >= 80
        and btn["label"] == "Room"
        and row["accent"]
        and row["pill"] == {"text": "not calibrated", "tone": "warn"}
    ), row
    ex = next(b for b in p.evaluate("window.__xr.menuButtons()") if b["id"] == "exit")
    assert ex["y"] > btn["y"] + btn["h"], (ex, btn)
    # the prompt does not block: the menu still takes a press while it is open
    p.evaluate("window.__xr.press('xr-menu', 'motion')")
    assert p.evaluate("window.__xr.roomPrompt().id") == "xr-room-prompt"
    # Later hides it for this session
    p.evaluate("window.__xr.press('xr-room-prompt', 'later')")
    room_app.until(
        "window.__xr.roomPrompt().id === null && window.__xr.roomPrompt().later === true",
        timeout=3000,
    )
    assert p.evaluate("window.__xr.rooms.wizard().active") is False
    # leave and come back: the prompt is there again; Calibrate now starts the create wizard with
    # its first screen
    leave(room_app)
    open_start(room_app)
    enter_ar(room_app)
    room_app.until("window.__xr.roomPrompt().id === 'xr-room-prompt'", timeout=5000)
    p.evaluate("window.__xr.press('xr-room-prompt', 'calibrate')")
    room_app.until(
        "window.__xr.rooms.wizard().active === true && window.__xr.rooms.wizard().mode === "
        "'create'",
        timeout=4000,
    )
    rows = p.evaluate("window.__xr.rooms.pageRows()")
    # a long paragraph is wrapped over several rows, so look at the page's text as a whole
    text = " ".join(rows)
    assert "fixed corners" in text and "white dot" in text, rows
    assert p.evaluate("window.__xr.roomPrompt().id") is None


def test_the_menu_room_row_opens_the_no_room_page_or_the_room_page(room_app):
    """the Room row is pressable from the main menu: no room -> the no-room page; a selected room ->
    its Room page."""
    install_mock(room_app, rooms={"features": ["local-floor"]})
    p = room_app.page
    p.goto(room_app.url + "/x/xr/")
    enter_ar(room_app, expect_rooms=False)
    row = room_row(p)
    assert (
        row["btn"]["label"] == "Room"
        and row["accent"]
        and row["pill"] == {"text": "no room", "tone": "warn"}
    ), row
    p.evaluate("window.__xr.press('xr-menu', 'page-room')")
    room_app.until(
        "(() => { const n = window.__xr.noRoom(); return !!n && n.open; })()",
        timeout=4000,
    )
    leave(room_app)
    open_start(room_app)
    create_room(room_app, "Room D")
    enter_ar(room_app)
    p.evaluate("window.__xr.press('xr-room-prompt', 'later')")
    p.evaluate("window.__xr.press('xr-menu', 'page-room')")
    room_app.until("window.__xr.rooms.page() === 'room'", timeout=4000)
    main = next(b for b in p.evaluate("window.__xr.rooms.pageButtons()") if b["id"] == "room-align")
    assert main["label"] == "Calibrate room" and main["w"] >= 400 and main["style"] == "primary", (
        main
    )
