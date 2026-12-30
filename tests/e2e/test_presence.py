"""What keeps working while the person or the controllers come and go: a walk out of the play space
and back, the Exit pill on a moving wrist with imperfect sources, and the one-stick-click menu."""

import math
import time

import pytest

from e2e.livekit import both_sticks, buttons, frames_run, hands, log_has, one_stick
from e2e.roomkit import aim_pose
from e2e.spherekit import enter

pytestmark = pytest.mark.e2e

HIDE_PAGE_JS = """() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
}"""
SHOW_PAGE_JS = """() => {
  delete document.visibilityState;
  document.dispatchEvent(new Event('visibilitychange'));
}"""
# the left controller moves in a circle, set before every session frame; one frame in 40 has no
# pose
MOVING_JS = """() => {
  window.__mv = { t0: performance.now(), n: 0 };
  window.__xrmockBeforeFrame = () => {
    const m = window.__mv, t = (performance.now() - m.t0) / 1000;
    const x = -0.25 + 0.1 * Math.cos(t * 2), z = -0.3 + 0.1 * Math.sin(t * 2);
    const y = 1.1 + 0.05 * Math.sin(t * 3);
    m.last = [x, y, z];
    m.n += 1;
    const drop = m.n % 40 === 13;
    window.__xrmockPoses = [drop ? null : [1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1],
      [1,0,0,0, 0,1,0,0, 0,0,1,0, 0.25,1.1,-0.3,1]];
  };
}"""
ENDED = "window.__xrmockSessions[window.__xrmockSessions.length - 1].ended"


def test_a_walk_out_of_the_play_space_keeps_the_session_and_resyncs_on_return(xr_app):
    """The runtime takes the view (the room view outside the play space): the session goes
    'hidden' (no frames), the page may be hidden too and the viewer pose is lost. Nothing is torn
    down: the session outlives the 2 s hidden-page rule, the scene keeps its agents, and on
    'visible' the frames come back and the controller re-syncs. Every step is in the Debug log."""
    page = enter(xr_app, menu=True)
    agents = len(page.evaluate("window.__xr.model()")["agents"])
    page.evaluate("window.__xrmockViewer = 'lost'")
    xr_app.until("window.__xr.log(200).some(l => /tracking lost/.test(l))", timeout=6000)
    page.evaluate("window.__xrmockVis('hidden')")
    # the page is hidden as well (the compositor stops showing the browser window)
    page.evaluate(HIDE_PAGE_JS)
    frames = page.evaluate("window.__xrmockStats().frames")
    page.wait_for_timeout(3000)  # past HIDDEN_END_MS
    assert page.evaluate(ENDED) == 0, "the session is kept while the runtime has the view"
    assert page.evaluate("window.__xrmockStats().frames") - frames <= 1, "no frames while hidden"
    lines = page.evaluate("window.__xr.log(200)")
    assert any("session visible -> hidden" in ln for ln in lines), lines[-20:]
    assert any("page hidden (session hidden): session kept" in ln for ln in lines), lines[-20:]
    # back inside: the runtime shows the session again, the page is visible, tracking returns
    page.evaluate(SHOW_PAGE_JS)
    page.evaluate("window.__xrmockViewer = undefined")
    page.evaluate("window.__xrmockVis('visible')")
    xr_app.until(f"window.__xrmockStats().frames > {frames + 5}", timeout=6000)
    xr_app.until(
        "window.__xr.log(200).some(l => /resume after \\d+\\.\\d s hidden: re-sync/.test(l))",
        timeout=4000,
    )
    xr_app.until("window.__xr.log(200).some(l => /tracking back after/.test(l))", timeout=4000)
    assert len(page.evaluate("window.__xr.model()")["agents"]) == agents, "the agents are kept"
    line = page.evaluate("window.__xr.visLine()")
    assert line.startswith("session visible changes 2 "), line
    assert "page hidden 1 kept 1" in line and "lost 1" in line, line
    assert "bounds none" in line, line  # the mock grants no bounded-floor
    # a page hidden while the session itself is visible still ends it (a page left in the
    # background gives it back)
    page.evaluate(HIDE_PAGE_JS)
    xr_app.until(f"{ENDED} === 1", timeout=6000)
    page.evaluate("() => { delete document.visibilityState; }")


def test_the_exit_pill_is_visible_on_a_moving_wrist_with_hand_sources_for_10_s(xr_app):
    """Controllers that carry an XRHand, the left one moving; one-frame dropouts, a source list
    swap and 1.5 s of handedness 'none' on the left source: the pill is visible at every sample for
    10 s and rides the wrist (the binder's hand carries it while the source reads 'none')."""
    page = enter(xr_app, hands=[True, True])
    page.evaluate(MOVING_JS)
    xr_app.until("(window.__xr.wrist() || {}).attached === true", timeout=6000)
    bad, on, n = [], 0, 0
    t0 = time.monotonic()
    for k in range(60):  # about 10 s of samples (their spacing varies with the software renderer)
        if k == 15:
            page.evaluate("window.__xrmockSwap()")
        if k == 25:
            page.evaluate("window.__xrmockNone(0, true)")
        if k == 35:
            page.evaluate("window.__xrmockNone(0, false)")
        w, c = page.evaluate("[window.__xr.wrist(), window.__mv.last]")
        n += 1
        if not w["visible"]:
            bad.append((k, w))
        elif w["attached"] and math.dist([w["pos"][0], w["pos"][1] - 0.06, w["pos"][2]], c) < 0.2:
            on += 1
        page.wait_for_timeout(max(0, int(1000 * (t0 + (k + 1) * 10 / 60 - time.monotonic()))))
    assert not bad, ("the pill is never hidden", bad[:5], page.evaluate("window.__xr.log(60)"))
    assert on >= 0.9 * n, ("it rides the moving wrist", on, n, page.evaluate("window.__xr.log(60)"))


def test_one_stick_click_toggles_the_menu_ten_times_and_a_pushed_or_long_one_does_not(xr_app):
    """A single short click of either thumbstick opens and closes the menu (10 cycles, alternating
    sticks); a click with the stick pushed does nothing; a long hold keeps recentring; a grip down
    blocks it; both sticks held 1.2 s still rescue."""
    page = enter(xr_app, menu=True, hands=[True, True])
    hands(
        page,
        aim_pose([-0.25, 1.2, -0.3], [0, 1.4, -1.0]),
        aim_pose([0.25, 1.2, -0.3], [0, 1.4, -1.0]),
    )
    # the software renderer runs at a few fps: a click takes one frame, so the 'short' limit is
    # raised to its largest (800 ms) for the test
    page.evaluate("window.__xr.press('xr-menu', 'debug')")
    page.evaluate("window.__xr.press('xr-debug', 'tuning')")
    xr_app.until("window.__xr.tuning().open === true", timeout=3000)
    page.evaluate("window.__xr.press('xr-tuning', 't:menu.clickMaxMs:seg:9')")
    assert page.evaluate("window.__xr.tuning().values")["menu.clickMaxMs"] == 800
    page.evaluate("window.__xr.press('xr-tuning', 'close')")
    page.evaluate("window.__xr.menu().hide()")
    frames_run(page, 8)  # past the panel paints (a repaint frame can take seconds in software)
    hidden = "window.__xr.menu().hidden"
    assert page.evaluate(hidden)

    def fires():
        return sum("menu (one stick click" in ln for ln in page.evaluate("window.__xr.log(500)"))

    for i in range(10):
        want = fires() + 1
        for _attempt in range(
            6
        ):  # a frame longer than 800 ms makes a click 'long': only then again
            one_stick(page, i % 2, 120)
            frames_run(page, 4)
            if fires() >= want:
                break
        assert fires() == want, ("one click, one toggle", i, fires(), want)
        assert page.evaluate(hidden) == (i % 2 == 1), ("cycle", i)
    assert page.evaluate(hidden)
    # pushed stick while clicking: nothing
    one_stick(page, 1, 120, pushed=[0, 0, 0.0, -0.9])
    assert page.evaluate(hidden), "a click with the stick deflected does nothing"
    # a long hold: nothing, and the recentre still runs
    one_stick(page, 0, 1500)
    assert page.evaluate(hidden), "a long hold is not a toggle"
    assert log_has(page, "recenter", 200)
    # a grip down blocks it
    buttons(page, 1, b1=True)
    page.wait_for_timeout(100)
    one_stick(page, 0, 120)
    buttons(page, 1, b1=False)
    assert page.evaluate(hidden), "a held grip blocks the single click"
    # the rescue still works
    buttons(page, 1, b1=True)
    page.wait_for_timeout(100)
    both_sticks(page, 1400)
    buttons(page, 1, b1=False)
    assert not page.evaluate(hidden)
    assert log_has(page, "menu (one stick click", 300)
