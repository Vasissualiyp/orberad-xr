"""Movesets drive the headset view in an emulated immersive session (xrmock.js): real controller
sources, the pads, the frame loop and the wrist pill. Checks run at the movesets' marks. Some are
made up (tests/js/gen/movesets.mjs); some are recorded here, in the preview and in the emulated
session, sent to a server without the fixture fleet, read back by the server's own code and
replayed."""

import copy
import json

import pytest
from agentctl_core.kernel.paths import Paths

from actl_xr import movesets
from e2e import replay
from e2e.roomkit import App, aim_pose, pose, turn
from e2e.test_page import until
from e2e.xrapp import LIVE, enter_live, press

pytestmark = pytest.mark.e2e


def run(server, open_page, name, **kw):
    page = open_page(server, "/x/xr/")
    return replay.run(page, until, name, **kw)


def test_replay_menu_one_stick_click(server, open_page):
    """the two short stick clicks of the fixture toggle the menu open and closed; the pushed click
    and the 1.5 s hold do not"""
    replay.assert_checks(run(server, open_page, "menu-one-stick-click"))


def test_replay_exit_pill_wrist(server, open_page):
    """the Exit pill is visible at every mark and rides the moving left wrist (one-frame dropouts,
    handedness 'none' for 1.5 s, controllers with an XRHand)"""
    replay.assert_checks(run(server, open_page, "exit-pill-wrist"))


def test_replay_hand_switch(server, open_page):
    """both sources renewed in swapped slots without handedness, pure hands, a left source reading
    'none': the Exit pill is never at the right controller and rides the left wrist whenever the
    sources tell their hands"""
    replay.assert_checks(run(server, open_page, "hand-switch"))


def test_replay_broken_expectation_fails_readably(server, open_page):
    """a deliberately wrong check fails with the check text, the mark and the value it saw"""
    exp = copy.deepcopy(replay.expectation("menu-one-stick-click"))
    # the menu is open there
    exp["checks"] = [{"at": "after-left", "js": "window.__xr.menu().hidden", "want": True}]
    results = run(server, open_page, "menu-one-stick-click", expect=exp)
    with pytest.raises(AssertionError) as e:
        replay.assert_checks(results)
    msg = str(e.value)
    assert "window.__xr.menu().hidden" in msg and "after-left" in msg
    assert "want True, got False" in msg, msg


# ---- recorded here -------------------------------------------------------------------------------

# frame lengths of a session whose frame times jitter, ms, taken in turn
JITTER = [16, 61, 23, 78, 11, 47, 34, 70]
# where the head is: position (m, to 3 mm) and turn about the vertical (to 3 mrad) in the world
HEAD_JS = """(() => {
  const h = window.__xr.headLocal(), v = window.__xr.view();
  return { pos: window.__xr.headWorld(), yaw: h.yaw + ((v && v.yaw) || 0) };
})()"""
SAME_HEAD_JS = """(() => {
  const want = WANT, got = HEAD;
  const turn = Math.atan2(Math.sin(got.yaw - want.yaw), Math.cos(got.yaw - want.yaw));
  return Math.hypot(...got.pos.map((v, i) => v - want.pos[i])) < 0.003 && Math.abs(turn) < 0.003;
})()""".replace("HEAD", HEAD_JS)


@pytest.fixture
def real_app(real_server, open_page):
    page = open_page(real_server, "/x/xr/", scheme="dark")
    page.set_default_timeout(20_000)
    return App(page, real_server)


def rows_recorded(app, more):
    """Wait until the recorder holds `more` rows more than now: what is done now is in them."""
    seen = app.page.evaluate("window.__xr.rec().count")
    app.until(f"window.__xr.rec().count >= {seen + more}", timeout=30000)


def send_and_read(app, plugin_env):
    """Send report on the Debug panel, then the moveset as the server's own code reads it."""
    page = app.page
    press(page, "xr-debug", "report")
    app.until(
        "window.__xr.report().ok === true && window.__xr.report().busy === false", timeout=30000
    )
    assert page.evaluate("window.__xr.report().text") == "1 moveset, 0 shots"
    root = Paths.from_env(plugin_env).plugin_state_dir / "xr"
    stored = movesets.moveset(root, "moveset 1")
    assert stored is not None, movesets.movesets(root)
    return stored


def test_a_preview_recording_is_sent_read_back_and_replayed_along_the_same_head_path(
    real_app, plugin_env
):
    """The outcome compared: where the head is (position to 3 mm, turn to 3 mrad) at every mark of
    the recording, in the preview while it was recorded and in the replay, with steady and with
    jittering frame times. The preview has no controllers, so its recording holds the head alone."""
    app = real_app
    page = app.page
    page.goto(app.url + "/x/xr/?preview=1")
    until(page, "!!(window.__xr && window.__xr.ready)")
    press(page, "xr-menu", "debug")
    app.until("(window.__xr.debugTab() || {}).tab === 'log'")
    press(page, "xr-debug", "record")
    app.until("window.__xr.rec().active === true")
    moves = [
        [],
        ["ArrowLeft"] * 6,
        [("look", [0.0, 1.2, -1.5], [0.5, 1.5, 1.2])],
        ["ArrowRight"] * 9,
        [("look", [-0.5, 1.4, -1.0], [-0.75, 1.75, 0.5])],
    ]
    seen = []
    for step in moves:
        for what in step:
            if isinstance(what, str):
                page.keyboard.press(what)
            else:
                page.evaluate("([at, from]) => window.__xr.lookAt(at, null, from)", what[1:])
        rows_recorded(app, 3)
        seen.append(page.evaluate(HEAD_JS))
        press(page, "xr-debug", "mark")  # the browser's question is dismissed: "mark N"
        rows_recorded(app, 6)
    press(page, "xr-debug", "record")
    stored = send_and_read(app, plugin_env)
    assert [text for _, text in stored["marks"]] == [f"mark {i + 1}" for i in range(len(moves))]
    assert stored["meta"]["mode"] == "preview"
    # the head did move: no two marks see the same pose
    assert len({json.dumps(s) for s in seen}) == len(seen), seen
    expect = {
        "mock": LIVE,
        "agents": False,
        "checks": [
            {"at": f"mark {i + 1}", "js": SAME_HEAD_JS.replace("WANT", json.dumps(s)), "want": True}
            for i, s in enumerate(seen)
        ],
    }
    page.goto(app.url + "/x/xr/")  # the replay reloads the page it is on: the start page
    for steps in (None, JITTER):
        replay.assert_checks(
            replay.run(page, until, "preview", moveset=stored, expect=expect, steps=steps)
        )


# what the menu and the aim are
MENU_JS = "({ hidden: window.__xr.menu().hidden, aim: window.__xr.aim() })"
CLICKS_JS = "window.__xr.log(300).filter(l => l.includes('menu (one stick click')).length"
REST = {0: [-0.25, 1.2, -0.35], 1: [0.25, 1.2, -0.35]}
# one press of a button of a controller, 180 ms on the replay's clock, its events as a runtime
# sends them
PRESS_JS = """async ([hand, button, event, push]) => {
  const t0 = window.__xrreplay.state().t;
  const axes = [0, 0, push, 0];
  window.__xrmockPad(hand, { buttons: { [button]: true }, axes });
  if (event) window.__xrmockFire(hand, event + 'start');
  await window.__xrreplay.runTo(t0 + 180);
  window.__xrmockPad(hand, { buttons: { [button]: false }, axes: [0, 0, 0, 0] });
  if (event) window.__xrmockFire(hand, event + 'end');
}"""


def rest_hands(app, right=None):
    app.page.evaluate(
        "ps => { window.__xrmockPoses = ps; }", [pose(*REST[0]), right or pose(*REST[1])]
    )


def test_a_recorded_session_is_sent_read_back_and_replayed_to_the_same_menu_and_aim(
    real_app, plugin_env
):
    """The outcome compared: whether the menu is shown and which aim is chosen at every mark, and
    how many stick clicks toggled the menu, recorded live and in the replay, with steady and with
    jittering frame times. The clock of the recording is the replay's virtual one (33 ms a frame),
    so the lengths of the presses do not depend on the machine."""
    app = real_app
    page = enter_live(app, agents=False)
    press(page, "xr-menu", "aim-ray")
    page.evaluate("window.__xr.menu().hide()")
    rest_hands(app)
    page.evaluate("() => { window.__xrreplay.load({ frames: [], dur: 1e9 }); }")
    page.evaluate("() => window.__xrreplay.start(1, { frameMs: 33 })")
    page.evaluate("window.__xr.recToggle()")
    seen = []

    def mark():
        rows_recorded(app, 4)
        seen.append(page.evaluate(MENU_JS))
        page.evaluate("t => window.__xr.recMark(t)", f"m{len(seen)}")
        rows_recorded(app, 4)

    mark()
    page.evaluate(PRESS_JS, [1, 3, None, 0])  # a stick click shows the menu
    mark()
    # the right hand points at "Alyx" and pulls the trigger
    button = page.evaluate("window.__xr.panelButtonAt('xr-menu', 'aim-alyx')")
    target = turn(page.evaluate("window.__xr.view()"), button)
    rest_hands(app, aim_pose(REST[1], target))
    rows_recorded(app, 6)
    page.evaluate(PRESS_JS, [1, 0, "select", 0])
    mark()
    rest_hands(app)
    rows_recorded(app, 6)
    page.evaluate(PRESS_JS, [1, 3, None, 0])  # and hides it
    mark()
    page.evaluate(PRESS_JS, [0, 3, None, 0.8])  # a click with the stick pushed does nothing
    mark()
    clicks = page.evaluate(CLICKS_JS)
    assert seen == [
        {"hidden": True, "aim": "ray"},
        {"hidden": False, "aim": "ray"},
        {"hidden": False, "aim": "alyx"},
        {"hidden": True, "aim": "alyx"},
        {"hidden": True, "aim": "alyx"},
    ]
    assert clicks == 2
    page.evaluate("window.__xr.recToggle()")
    page.evaluate("() => window.__xrreplay.stop()")
    stored = send_and_read(app, plugin_env)
    assert [text for _, text in stored["marks"]] == [f"m{i + 1}" for i in range(len(seen))]
    expect = {
        "mock": LIVE,
        "agents": False,
        "setup": [
            "window.__xr.press('xr-menu', 'aim-ray')",
            "window.__xr.menu().hide()",
            # the page keeps its log across the reload: count the clicks of this run
            f"window.__before = {CLICKS_JS}",
        ],
        "checks": [
            {
                "at": f"m{i + 1}",
                "js": f"JSON.stringify({MENU_JS})",
                "want": json.dumps(s, separators=(",", ":")),
            }
            for i, s in enumerate(seen)
        ]
        + [{"at": stored["dur"], "js": f"{CLICKS_JS} - window.__before", "want": clicks}],
    }
    for steps in (None, JITTER):
        replay.assert_checks(
            replay.run(page, until, "session", moveset=stored, expect=expect, steps=steps)
        )
