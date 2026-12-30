"""Controller haptics in the emulated session: which actuator a session finds, what a panel press
and a grab feel like, the fallback when a pulse is refused, and Debug > Tools' tests. The mock's
gamepads record every pulse in `window.__xrmockPulses` ({hand, v, ms, t, how})."""

import pytest
from playwright.sync_api import expect

from e2e.roomkit import aim_pose, pose
from e2e.xrapp import (
    IDLE,
    at_rest,
    drawn,
    enter_live,
    gid_of,
    into_user_space,
    log,
    open_tools,
    press,
)
from e2e.xrtime import goto_xr

pytestmark = pytest.mark.e2e


def pulses(page, since=0):
    return page.evaluate("t => (window.__xrmockPulses || []).filter(x => x.t >= t)", since)


def now(page):
    return page.evaluate("performance.now()")


def feel(page):
    return page.evaluate("window.__xr.hapticStats()")


def test_each_controllers_actuator_is_logged_and_a_panel_press_pulses_the_pressing_hand(xr_app):
    """At session start the Debug log says per hand which actuator was found; the ray lighting a
    menu button and the trigger pressing it pulse the right controller only."""
    page = enter_live(xr_app)
    for hand in ("left", "right"):
        line = f"/haptic {hand}: hapticActuators\\[1\\] pulse/"
        xr_app.until(f"window.__xr.log(400).some(l => {line}.test(l))", timeout=10000)
    at = page.evaluate("window.__xr.menuButtonAt('page-room')")
    t0 = now(page)
    origin = [at[0] + 0.05, at[1] - 0.1, at[2] + 0.45]
    page.evaluate("ps => { window.__xrmockPoses = ps; }", [None, aim_pose(origin, at)])
    xr_app.until("(window.__xr.hover().right || {}).kind === 'button'", timeout=8000)
    t1 = now(page)
    page.evaluate(
        "async () => { window.__xrmockFire(1, 'selectstart');"
        " await new Promise(r => setTimeout(r, 60)); window.__xrmockFire(1, 'selectend'); }"
    )
    xr_app.until("(() => { const n = window.__xr.noRoom(); return !!n && n.open; })()")
    xr_app.until(f"(window.__xrmockPulses || []).some(x => x.t >= {t1} && x.v >= 0.2)")
    hover = [x for x in pulses(page, t0) if x["t"] < t1 + 1]
    pressed = pulses(page, t1)
    assert pressed and all(x["hand"] == "right" for x in pressed), pressed
    assert any(x["v"] >= 0.2 for x in pressed), ("the press is a real tick, not the hover", pressed)
    assert all(x["hand"] == "right" for x in hover), hover
    stats = feel(page)
    assert stats["pulses"] >= 1 and stats["none"] == 0, stats


def test_grabbing_a_sphere_pulses_the_gripping_hand_and_feels_different_from_an_agent(xr_app):
    """A near grip on a sphere gives the sphere's soft long pulse on the right hand; the hand near
    an agent's orb gets the agent's sharp double tick on hover enter; the shapes differ."""
    page = enter_live(xr_app)
    page.evaluate("window.__xr.press('xr-menu', 'hide')")
    press(page, "xr-menu", "aim-ray")
    gid = gid_of(page, IDLE)
    into_user_space(xr_app, gid)
    ball = page.evaluate("g => window.__xr.body('group', g)", gid)
    centre, radius = ball["pos"], ball["r"] * ball["s"]
    refs = page.evaluate("window.__xr.model().agents.map(x => x.id)")
    others = [drawn(page, "agent", r) for r in refs]
    # the hand on the glass where no agent is in reach
    dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0.7, 0.7, 0], [-0.7, 0.7, 0]]
    dirs += [[0.7, -0.7, 0], [-0.7, -0.7, 0]]
    u = max(
        dirs,
        key=lambda v: min(
            sum((centre[i] + v[i] * radius - q[i]) ** 2 for i in range(3)) for q in others
        ),
    )
    near = [centre[i] + u[i] * radius for i in range(3)]
    t0 = now(page)
    page.evaluate(
        "([a, b]) => { window.__xrmockGrips = [null, a]; window.__xrmockPoses = [null, b]; }",
        [pose(*near), aim_pose(near, centre)],
    )
    xr_app.until("(window.__xr.near().targets.right || {}).kind === 'group'", timeout=10000)
    page.evaluate("window.__xrmockFire(1, 'squeezestart')")
    xr_app.until("!!window.__xr.grabs().right")
    xr_app.until("window.__xr.hapticStats().last.some(x => x.name === 'grabSphere')")
    got = pulses(page, t0)
    assert got and all(x["hand"] == "right" for x in got), got
    sphere = [x for x in feel(page)["last"] if x["name"] in ("sphere", "grabSphere")]
    assert all(x["ms"] >= 35 and x["v"] <= 0.4 for x in sphere), sphere
    # the per-hand limiter drops a weaker pulse (release) while the stronger one still plays
    page.wait_for_timeout(150)
    page.evaluate("window.__xrmockFire(1, 'squeezeend')")
    xr_app.until("window.__xr.hapticStats().last.some(x => x.name === 'release')")
    # the hand at an agent's orb: the agent's double tick, on hover enter
    xr_app.until("!window.__xr.grabs().right")
    at_rest(xr_app, gid)  # the released sphere swings a little before it stands
    page.evaluate(
        "() => { window.__xrmockGrips = [null, null]; window.__xrmockPoses = [null, null]; }"
    )
    assert page.evaluate("g => window.__xr.userSpace(g)", gid), "still in the hand's reach"
    agent = drawn(page, "agent", IDLE)
    t1 = now(page)
    # inside the agent's padding, pointing at it
    at = [agent[0] + 0.02, agent[1] - 0.02, agent[2] + 0.04]
    page.evaluate(
        "ps => { window.__xrmockGrips = [null, null]; window.__xrmockPoses = ps; }",
        [None, aim_pose(at, agent)],
    )
    xr_app.until("(window.__xr.near().targets.right || {}).kind === 'agent'", timeout=10000)
    xr_app.until(
        "window.__xr.hapticStats().last.filter(x => x.name === 'agent' && x.at >= 0).length >= 2"
    )
    stats = feel(page)
    ticks = [x for x in stats["last"] if x["name"] == "agent" and x["at"] >= 0]
    assert len(ticks) >= 2, stats["last"]
    assert all(x["hand"] == "right" and x["v"] >= 0.55 and x["ms"] <= 30 for x in ticks[-2:]), (
        stats["last"]
    )
    assert any(x["hand"] == "right" for x in pulses(page, t1))


def hover_agent(page, ref):
    """The event the controller's input sends when the right ray enters an agent."""
    page.evaluate(
        "ref => window.__xr.ev({ t: 'hover', hand: 'right',"
        " hit: { kind: 'agent', id: ref, point: [0, 1.5, -1], center: [0, 1.5, -1], dist: 1 },"
        " ray: { origin: [0, 1.5, 0], dir: [0, 0, -1] } })",
        ref,
    )


def test_rumble_mode_pulses_with_the_vibration_actuator(xr_app):
    """A gamepad with only a vibrationActuator pulses through it (`how: rumble`)."""
    page = enter_live(xr_app, haptics="rumble")
    xr_app.until(
        "window.__xr.log(400).some(l => /haptic right: vibrationActuator playEffect/.test(l))",
        timeout=10000,
    )
    t0 = now(page)
    hover_agent(page, IDLE)
    xr_app.until(
        "window.__xr.hapticStats().last.some(x => x.name === 'agent' && x.how === 'rumble')"
    )
    got = [x for x in pulses(page, t0) if x.get("how") == "rumble"]
    assert got and all(x["hand"] == "right" for x in got), got
    assert any(x["ms"] >= 25 for x in got), got


def test_reject_mode_falls_back_to_rumble_on_the_next_pulse(xr_app):
    """The first pulse is rejected; the driver marks `pulse` failed and uses rumble next."""
    page = enter_live(xr_app, haptics="reject")
    xr_app.until(
        "window.__xr.log(400).some(l => /haptic (left|right): hapticActuators/.test(l))",
        timeout=10000,
    )
    page.evaluate("window.__xrmockPulses = []")
    hover_agent(page, IDLE)
    # past the limiter of one hand and event, then off the agent and onto it again
    page.wait_for_timeout(250)
    page.evaluate(
        "window.__xr.ev({ t: 'hover', hand: 'right', hit: { kind: 'none' },"
        " ray: { origin: [0, 1.5, 0], dir: [0, 0, -1] } })"
    )
    page.wait_for_timeout(150)
    hover_agent(page, IDLE)
    xr_app.until("window.__xr.log(400).some(l => /next rumble/.test(l))")
    xr_app.until("(window.__xrmockPulses || []).some(x => x.how === 'rumble')")
    every = page.evaluate("window.__xrmockPulses") or []
    assert any(x["ms"] >= 25 for x in every if x.get("how") == "rumble"), every
    assert all(x.get("how") != "pulse" for x in every)


def test_none_mode_tools_line_and_test_right_pulse(xr_app):
    """With no actuator the Tools card says `none`; on a pad with a pulse actuator Test right sends
    one 200 ms pulse at 0.8."""
    page = enter_live(xr_app, haptics="none")
    open_tools(xr_app)
    xr_app.until("window.__xr.panelSpec('xr-debug').rows.some(t => /none/.test(t))")
    press(page, "xr-debug", "close")
    page.evaluate("window.__xrmockEnd(0)")
    expect(page.locator("#xr-msg")).to_contain_text("Session closed", timeout=10000)
    goto_xr(page, xr_app.url + "/x/xr/")
    page = enter_live(xr_app, haptics="pulse")
    open_tools(xr_app)
    page.evaluate("window.__xrmockPulses = []")
    press(page, "xr-debug", "hap-test-right")
    long = "x => x.hand === 'right' && x.ms === 200"
    xr_app.until(f"(window.__xrmockPulses || []).some({long})")
    got = [x for x in page.evaluate("window.__xrmockPulses") if x["hand"] == "right"]
    got = [x for x in got if x["ms"] == 200]
    assert len(got) == 1 and abs(got[0]["v"] - 0.8) < 1e-6, got


def test_try_all_logs_the_sources_and_every_method_with_its_outcome(xr_app):
    """The session logs per source what it can vibrate with; Try all runs every method on a fresh
    source and the card says why or why not."""
    page = enter_live(xr_app, haptics="pulse")
    xr_app.until("window.__xr.log(400).some(l => /sources: .*hapticActuators 1/.test(l))", 10000)
    open_tools(xr_app)
    press(page, "xr-debug", "hap-test-all")
    own = "/haptic diag R \\(own\\) pulse\\[0\\]: (resolved|rejected|no answer)/"
    xr_app.until(f"window.__xr.log(600).some(l => {own}.test(l))", timeout=15000)
    xr_app.until("window.__xr.log(600).some(l => /haptic diag L \\(other hand\\)/.test(l))", 20000)
    text = "\n".join(log(page, 600))
    assert "haptic diag R (own)" in text and "haptic diag L (other hand)" in text, text[-1500:]
    assert " ms)" in text
    xr_app.until("window.__xr.panelSpec('xr-debug').rows.some(t => /R \\(own\\)/.test(t))", 15000)
