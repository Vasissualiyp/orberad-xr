"""The widget gallery in the desktop preview (`?preview=1&gallery=1`): a switch press slides its
knob without a static repaint, a hover sweep repaints nothing, a segmented press moves the pill,
a slider drag is ONE call, the two-press ring disarms after 3 s, the ray slop and hysteresis,
the tooltip, and the haptics (a stub actuator counts the pulses of the real feedback module;
ui.haptics 0 silences them). The audit of every page is in test_gallery_pages.py."""

import pytest

from e2e.test_page import until

pytestmark = pytest.mark.e2e


def open_gallery(app):
    app.page.goto(app.url + "/x/xr/?preview=1&gallery=1")
    until(app.page, "!!(window.__xrboot?.ready && window.__xr?.gallery)")
    return app.page


def pid(name):
    return f"xr-gallery-{name}"


def state(app):
    return app.page.evaluate("() => window.__xr.state()")


def paints(app, name):
    return app.page.evaluate("id => window.__xr.stats(id).staticPaints", pid(name))


def test_a_switch_press_slides_the_knob_and_repaints_the_static_layer_once(xr_app):
    page = open_gallery(xr_app)
    p = pid("switches")
    before = paints(xr_app, "switches")
    assert state(xr_app)["sw"]["motion"] is True
    page.evaluate("([p, b]) => window.__xr.press(p, b)", [p, "gx-sw-motion"])
    assert state(xr_app)["sw"]["motion"] is False
    assert page.evaluate("id => window.__xr.stats(id).knobStarts", p) == 1, (
        "the knob slide started once"
    )
    xr_app.until(
        "window.__xr.stats('xr-gallery-switches').knob === false", timeout=5000
    )  # and is gone after 140 ms
    assert paints(xr_app, "switches") == before + 1, (
        "one static repaint for the new state, none for the slide"
    )


def test_a_hover_sweep_paints_nothing_and_shows_a_glow(xr_app):
    page = open_gallery(xr_app)
    p = pid("buttons")
    n = paints(xr_app, "buttons")
    ids = page.evaluate(
        "id => window.__xr.panels().find(q => q.id === id).buttons"
        ".filter(b => !b.includes('pill') && !b.includes('dis'))",
        p,
    )
    assert len(ids) > 8
    for b in ids:
        page.evaluate("([p, b]) => window.__xr.hover(p, b)", [p, b])
        page.wait_for_timeout(20)
    assert page.evaluate("id => window.__xr.stats(id).hover", p) == ids[-1]
    assert paints(xr_app, "buttons") == n, "a hover sweep never repaints the static layer"
    page.evaluate("([p]) => window.__xr.hover(p, null)", [p])


def test_a_segmented_press_moves_the_selected_pill(xr_app):
    page = open_gallery(xr_app)
    assert state(xr_app)["seg"] == "ray"
    n = paints(xr_app, "choices")
    page.evaluate("() => window.__xr.press('xr-gallery-choices', 'gx-seg-alyx')")
    assert state(xr_app)["seg"] == "alyx"
    assert paints(xr_app, "choices") == n + 1
    page.evaluate("() => window.__xr.press('xr-gallery-choices', 'gx-segi-up')")
    assert state(xr_app)["segi"] == "up"


def test_a_slider_drag_by_the_mouse_is_one_call_at_the_release(xr_app):
    page = open_gallery(xr_app)
    p = pid("switches")
    box = page.evaluate("([p, b]) => window.__xr.box(p, b)", [p, "gx-glass"])
    assert box
    c = page.evaluate("([p, b]) => window.__xr.screenOf(p, b)", [p, "gx-glass"])
    page.mouse.move(c["x"] - 5, c["y"])
    page.mouse.down()
    for dx in (0, 8, 20, 30):
        page.mouse.move(c["x"] + dx, c["y"])
        page.wait_for_timeout(40)
    assert state(xr_app)["calls"] == [], "no call while dragging"
    mid = state(xr_app)["glass"]
    page.mouse.up()
    page.wait_for_timeout(100)
    calls = state(xr_app)["calls"]
    assert len(calls) == 1 and calls[0]["id"] == "gx-glass", calls
    assert abs(calls[0]["value"] * 10 - round(calls[0]["value"] * 10)) < 1e-6, (
        "quantised to the 10 steps"
    )
    assert mid is not None


def test_the_two_press_ring_arms_for_three_seconds_and_a_second_press_confirms(xr_app):
    page = open_gallery(xr_app)
    p = pid("buttons")
    page.evaluate("([p]) => window.__xr.press(p, 'gx-del')", [p])
    xr_app.until("window.__xr.stats('xr-gallery-buttons').arm === 'gx-del'", timeout=5000)
    btn = page.evaluate(
        "id => window.__xr.handle(id)._spec.buttons.find(b => b.id === 'gx-del')", p
    )
    assert btn["label"] == "Delete?" and btn["style"] == "danger"
    # drained after 3 s
    xr_app.until(
        "window.__xr.state().armed !== null && Date.now() > window.__xr.state().armed.until"
        " && window.__xr.stats('xr-gallery-buttons').arm === null",
        timeout=9000,
    )
    page.evaluate("([p]) => window.__xr.press(p, 'gx-del')", [p])
    page.evaluate("([p]) => window.__xr.press(p, 'gx-del')", [p])
    assert state(xr_app)["deleted"] == 1
    assert page.evaluate("id => window.__xr.stats(id).arm", p) is None


def test_a_busy_button_shimmers_and_recovers(xr_app):
    page = open_gallery(xr_app)
    p = pid("buttons")
    page.evaluate("([p]) => window.__xr.press(p, 'gx-send')", [p])
    xr_app.until("window.__xr.stats('xr-gallery-buttons').busy === 'gx-send'", timeout=5000)
    assert (
        page.evaluate(
            "id => window.__xr.handle(id)._spec.buttons.find(b => b.id === 'gx-send').label", p
        )
        == "Sending…"
    )
    xr_app.until("window.__xr.stats('xr-gallery-buttons').busy === null", timeout=8000)
    assert (
        page.evaluate(
            "id => window.__xr.handle(id)._spec.buttons.find(b => b.id === 'gx-send').label", p
        )
        == "Send"
    )


def test_ray_slop_enters_one_cm_out_and_holds_until_one_point_two(xr_app):
    page = open_gallery(xr_app)
    p = pid("buttons")
    box = page.evaluate("([p, b]) => window.__xr.box(p, b)", [p, "gx-go"])
    unit = 1024 / 80.0  # units per cm of a 0.8 m panel
    y = box["y"] + box["h"] / 2
    assert (
        page.evaluate("([p, x, y]) => window.__xr.hitAt(p, x, y, 'h1')", [p, box["x"] + 5, y])
        == "gx-go"
    )
    left_of_all = page.evaluate(
        "([p]) => window.__xr.handle(p)._spec.buttons.reduce((a, b) => Math.min(a, b.x), 1e9)", [p]
    )
    boxes = page.evaluate(
        "id => window.__xr.handle(id)._spec.buttons"
        ".map(b => ({id: b.id, x: b.x, y: b.y, w: b.w, h: b.h}))",
        p,
    )
    edge = {b["id"]: b for b in boxes}["gx-go"]
    assert edge["x"] >= left_of_all
    # a point 0.8 cm left of the first control of a row, over no other control, counts as it;
    # 1.6 cm does not
    px = edge["x"] - 0.8 * unit
    assert (
        page.evaluate(
            "([p, x, y]) => window.__xr.hitAt(p, x, y, 'a')", [p, px, edge["y"] + edge["h"] / 2]
        )
        == "gx-go"
    )
    assert page.evaluate(
        "([p, x, y]) => window.__xr.hitAt(p, x, y, 'b')",
        [p, edge["x"] - 1.6 * unit, edge["y"] + edge["h"] / 2],
    ) in (None, "header")
    # hysteresis: hand c is inside, then 1.1 cm out: still the control; 1.4 cm out: gone
    cy = edge["y"] + edge["h"] / 2
    assert (
        page.evaluate("([p, x, y]) => window.__xr.hitAt(p, x, y, 'c')", [p, edge["x"] + 5, cy])
        == "gx-go"
    )
    assert (
        page.evaluate(
            "([p, x, y]) => window.__xr.hitAt(p, x, y, 'c')", [p, edge["x"] - 1.1 * unit, cy]
        )
        == "gx-go"
    )
    assert page.evaluate(
        "([p, x, y]) => window.__xr.hitAt(p, x, y, 'c')", [p, edge["x"] - 1.4 * unit, cy]
    ) in (None, "header")


def test_a_tooltip_shows_after_450_ms_of_hover_and_goes_with_the_hover(xr_app):
    page = open_gallery(xr_app)
    p = pid("buttons")
    page.evaluate("([p, b]) => window.__xr.hover(p, b)", [p, "gx-ic-2"])
    assert page.evaluate("id => window.__xr.stats(id).tip", p) is None, "not at once"
    xr_app.until("window.__xr.stats('xr-gallery-buttons').tip === 'gx-ic-2'", timeout=5000)
    n = paints(xr_app, "buttons")
    # gone with the hover; the next tip waits its 450 ms. Timed in the page: on a busy machine the
    # moment with no tip is over before a second call from here can read it
    moved = page.evaluate(
        """async ([p, b]) => {
          const t0 = Date.now();
          window.__xr.hover(p, b);
          while (window.__xr.stats(p).tip === 'gx-ic-2') await new Promise(requestAnimationFrame);
          return { tip: window.__xr.stats(p).tip, ms: Date.now() - t0 };
        }""",
        [p, "gx-ic-3"],
    )
    assert moved["tip"] is None or (moved["tip"] == "gx-ic-3" and moved["ms"] >= 450), moved
    page.evaluate("([p]) => window.__xr.hover(p, null)", [p])
    assert paints(xr_app, "buttons") == n, "a tooltip never repaints the panel"


def test_haptics_pulse_on_hover_press_detent_and_refuse_and_ui_haptics_zero_silences_them(xr_app):
    page = open_gallery(xr_app)
    p, q = pid("buttons"), pid("switches")
    assert page.evaluate("() => window.__xr.prefs()") == {"haptics": 1, "haptic": 1, "sound": 0}, (
        "haptics on, sound off by default"
    )
    page.evaluate("([p]) => window.__xr.aim(p, 'gx-go', 'right')", [p])
    assert [x["hand"] for x in page.evaluate("() => window.__xr.pulses()")] == ["right"]
    page.evaluate("([p]) => window.__xr.aim(p, 'gx-go', 'right')", [p])
    assert len(page.evaluate("() => window.__xr.pulses()")) == 1, "the same control: no new pulse"
    page.wait_for_timeout(100)
    page.evaluate("([p]) => window.__xr.handPress(p, 'gx-go', 'right')", [p])
    pul = page.evaluate("() => window.__xr.pulses()")
    assert len(pul) == 2 and pul[1]["v"] == 0.3
    page.evaluate("([p]) => window.__xr.handPress(p, 'gx-dis', 'left')", [p])
    xr_app.until(
        "window.__xr.pulses().length >= 4", timeout=5000
    )  # the second pulse is 60 ms later
    pul = page.evaluate("() => window.__xr.pulses()")
    assert len(pul) == 4 and {x["hand"] for x in pul[2:]} == {"left"}, (
        "a press on a disabled control is the refuse double pulse"
    )
    page.evaluate("() => window.__xr.clearPulses()")
    box = page.evaluate("([p, b]) => window.__xr.box(p, b)", [q, "gx-glass"])
    x0 = box["x"] + box["w"] * 0.3
    for f in (0.0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.6):
        x = box["x"] + box["w"] * 0.25 + (box["w"] * 0.7 - box["w"] * 0.25) * f / 0.6
        page.evaluate("([q, x]) => window.__xr.handSlide(q, 'gx-glass', x, 'right')", [q, x])
    assert len(page.evaluate("() => window.__xr.pulses()")) >= 3, (
        "detent ticks while a bar crosses steps"
    )
    page.evaluate("() => window.__xr.clearPulses()")
    page.evaluate("() => window.__xr.setPref('haptics', 0)")
    page.wait_for_timeout(100)
    page.evaluate("([p]) => window.__xr.handPress(p, 'gx-go', 'right')", [p])
    page.evaluate("([p]) => window.__xr.aim(p, 'gx-del', 'right')", [p])
    assert page.evaluate("() => window.__xr.pulses()") == [], "ui.haptics 0 silences everything"
    assert x0 > 0
