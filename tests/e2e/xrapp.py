"""Steps of a person in the desktop preview, and into the emulated immersive session, on an app of
the `xr_app` fixtures (conftest.py)."""

import json

from playwright.sync_api import expect

from e2e.replay import install
from e2e.test_page import until

ASKS = "box1/claude-fx02"  # waits for a permission
QUESTION = "box1/codex-fx03"  # waits for an answer to a question
IDLE = "box1/claude-fx18"  # idle, with a long transcript

LIVE = {"xr": True, "vr": True, "ar": False, "live": True}


def press(page, panel, button):
    page.evaluate("([p, b]) => window.__xr.press(p, b)", [panel, button])


def open_preview(app, query="preview=1"):
    app.page.goto(f"{app.url}/x/xr/?{query}")
    until(app.page, "!!(window.__xrboot && window.__xrboot.ready)")
    until(app.page, "!!(window.__xr && window.__xr.ready)")
    until(app.page, "window.__xr.model().agents.length > 0")
    return app.page


def chat_panel(app, ref):
    there = f"x.kind === 'chat' && x.agent === {json.dumps(ref)}"
    app.until(f"window.__xr.panels().some(x => {there} && x.rows > 0)", timeout=15000)
    return next(
        x
        for x in app.page.evaluate("window.__xr.panels()")
        if x["kind"] == "chat" and x["agent"] == ref
    )


def click_agent(app, ref):
    app.page.wait_for_timeout(1500)  # the spheres come to rest
    at = app.page.evaluate("r => window.__xr.screenOf(r)", ref)
    assert at and "x" in at, at
    app.page.mouse.move(at["x"], at["y"])
    app.page.wait_for_timeout(300)
    app.page.mouse.click(at["x"], at["y"])
    return chat_panel(app, ref)


def enter_live(app, hands=None, agents=True, haptics=None):
    """The signed-in page with the live mock, in an emulated VR session, both controllers without
    a pose."""
    page = app.page
    install(page, LIVE)
    page.goto(app.url + "/x/xr/")
    expect(page.get_by_test_id("xr-enter-vr")).to_be_enabled(timeout=15000)
    if hands:  # the sources carry an XRHand (some controllers do), read when the session starts
        page.evaluate("h => { window.__xrmockHands = h; }", hands)
    if haptics:  # the shape of the gamepads' actuators (xrmock.js), read when the session starts
        page.evaluate("m => { window.__xrmockHapticMode = m; }", haptics)
    page.get_by_test_id("xr-enter-vr").click()
    until(page, "!!(window.__xr && window.__xr.ready === true && window.__xrboot.ready === true)")
    page.evaluate("() => { window.__xrmockPoses = [null, null]; }")
    if agents:
        app.until("window.__xr.model().agents.length > 0")
    return page


def on_tab(app, tab):
    app.until(f"(window.__xr.debugTab() || {{}}).tab === {json.dumps(tab)}", timeout=4000)


def debug_family(page):
    """The panels of the Debug family that exist (only `xr-debug`: tabs are its pages)."""
    return page.evaluate(
        "[...globalThis.__xrPanelAudit().keys()]"
        ".filter(k => /^xr-(debug|tuning|movesets|shots)$/.test(k))"
    )


def open_tools(app):
    """Debug > Tools, from the menu."""
    press(app.page, "xr-menu", "debug")
    on_tab(app, "log")
    press(app.page, "xr-debug", "tools")
    on_tab(app, "tools")


# One press of controller buttons or a push of its axes, timed in the page: the value goes in, at
# least two session frames see it (the input is read once a frame) and `ms` pass, it goes out, and
# two frames see that.
_PAD_JS = """async ([hand, buttons, axes, ms]) => {
  const sleep = (n) => new Promise((r) => setTimeout(r, n));
  const frames = () => window.__xrmockStats().frames;
  const seen = async (since, t0, hold) => {
    while (frames() < since + 2 || performance.now() - t0 < hold) await sleep(5);
  };
  const off = Object.fromEntries(Object.keys(buttons).map((k) => [k, false]));
  window.__xrmockPad(hand, { buttons, ...(axes ? { axes } : {}) });
  await seen(frames(), performance.now(), ms);
  window.__xrmockPad(hand, { buttons: off, ...(axes ? { axes: [0, 0, 0, 0] } : {}) });
  await seen(frames(), performance.now(), 0);
}"""


def pad(page, hand, buttons=(), axes=None, ms=120):
    """Press the buttons (gamepad indices) and/or push the stick axes of a controller for `ms`."""
    at = [1 if hand == "right" else 0, {str(b): True for b in buttons}, axes, ms]
    page.evaluate(_PAD_JS, at)


def log(page, n=400):
    return page.evaluate("n => window.__xr.log(n)", n)


def drawn(page, kind, ref):
    """Where the page draws an agent or a group (not the model's home place)."""
    return page.evaluate("([k, r]) => window.__xr.drawnAt(k, r)", [kind, ref])


def gid_of(page, ref):
    return next(a for a in page.evaluate("window.__xr.model().agents") if a["id"] == ref)["gid"]


def body(page, gid):
    return page.evaluate("g => window.__xr.body('group', g)", gid)


def into_user_space(app, gid):
    """Pull a group's sphere to the hand's reach and wait until it is at rest."""
    app.page.evaluate("g => window.__xr.pull('group', g)", gid)
    app.until(f"window.__xr.userSpace({json.dumps(gid)})", timeout=10000)
    at_rest(app, gid)


def at_rest(app, gid):
    app.until(
        f"(() => {{ const b = window.__xr.body('group', {json.dumps(gid)});"
        " return !!b && !b.held && !b.flying && Math.hypot(...b.v) < 0.005; })()",
        timeout=20000,
    )
