"""The emulated session itself: the controller beam, the Exit pill, leaving and entering again, a
floor offset, a crash that is reported on the next load, and what comes over the event stream."""

import json
import math

import pytest
from agentctl_core.kernel.paths import Paths
from playwright.sync_api import expect

from actl_xr import probes
from e2e import xrtime
from e2e.livekit import hands, live
from e2e.roomkit import api_post, pose
from e2e.xrapp import IDLE, open_preview

pytestmark = pytest.mark.e2e


def reports(app):
    return [p for m, p in app.writes if (m, p) == ("POST", "/api/x/xr/probe")]


def sends_report(request):
    return request.method == "POST" and request.url.endswith("/api/x/xr/probe")


def enter_vr(app):
    """Enter from the start page and wait for a session that is a keeper (past the 1.5 s in which
    an end counts as a refusal)."""
    app.page.get_by_test_id("xr-enter-vr").click()
    app.until(
        "!!(window.__xr && window.__xr.ready === true && window.__xrboot.ready === true)",
        timeout=15000,
    )
    app.page.wait_for_timeout(1700)


def closed(page):
    expect(page.locator("#xr-msg")).to_contain_text("Session closed", timeout=5000)


def test_a_change_of_an_agent_comes_over_the_event_stream(xr_app):
    page = open_preview(xr_app)
    state = f"window.__xr.model().agents.find(a => a.id === {json.dumps(IDLE)}).state"
    assert page.evaluate(state) == "idle"
    api_post(page, f"/api/agents/{IDLE}/send", {"text": "carry on"})
    xr_app.until(f"{state} === 'working'", timeout=8000)


def test_the_scene_draws_a_ray_for_a_controller_without_a_connected_event(xr_app):
    page = open_preview(xr_app)
    out = page.evaluate(
        """async () => {
          const at = performance.getEntriesByType('resource').map((e) => e.name)
            .find((n) => n.split('?')[0].endsWith('/page/probe.js'));
          const { createScene } = await import(at.replace('/page/probe.js', '/scene/scene.js'));
          const cv = document.createElement('canvas');
          cv.width = 200; cv.height = 200;
          document.body.append(cv);
          const sc = createScene({ canvas: cv, xr: true });
          sc.addRays();
          const c0 = sc.renderer.xr.getController(0);
          c0.visible = true;
          // three drives a controller's matrix from the XR pose (matrixAutoUpdate is off)
          c0.matrix.makeTranslation(0.3, 1.2, -0.2);
          c0.matrixWorldNeedsUpdate = true;
          sc.setHover('left', { kind: 'group', id: 'g', point: [0.3, 1.2, -2.2], dist: 2 });
          await new Promise(r => { sc.frame(() => r()); });
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const r0 = sc.rays()[0], r1 = sc.rays()[1];
          const res = {
            live0: r0.live, live1: r1.live, beam0: r0.beam.visible, beam1: r1.beam.visible,
            marker0: r0.marker.visible, len: r0.beam.scale.z, dot: r0.dot.visible,
            slots: sc.slots().map(s => s.live),
          };
          sc.dispose();
          cv.remove();
          return res;
        }"""
    )
    assert out["live0"] is True and out["beam0"] is True and out["marker0"] is True, out
    assert abs(out["len"] - 2.0) < 0.05, out
    assert out["dot"] is True, out
    assert out["live1"] is False and out["beam1"] is False, out  # no pose, no ray
    assert out["slots"] == [True, False], out


def test_a_session_has_a_beam_and_a_wrist_pill_and_exit_or_a_runtime_end_allow_entering_again(
    xr_app,
):
    """The beam hangs off the target-ray space and points where the picker looks, the Exit pill
    rides the left hand, Exit and a runtime end both leave a page whose Enter works again (three
    sessions, three canvases)."""
    page = live(xr_app, menu=True)
    page.evaluate("() => { window.__cv1 = document.getElementById('xr-canvas'); }")
    hands(page, pose(-0.2, 1.3, -0.3), pose(0.25, 1.25, -0.35, yaw=0.35, pitch=0.2))
    xr_app.until(
        "(() => { const b = window.__xr.beam(1); return !!(b && b.visible && b.len > 0); })()"
    )
    beam = page.evaluate("window.__xr.beam(1)")
    ray = page.evaluate("window.__xr.pickRayOf(1)")
    assert beam["parentIsTargetRay"] is True and beam["depthTest"] is False, beam
    assert beam["additive"] is True and beam["width"] >= 0.004 and beam["marker"] is True, beam
    for name in ("dir", "origin"):
        assert all(abs(u - v) < 1e-4 for u, v in zip(beam[name], ray[name], strict=True)), (
            beam,
            ray,
        )
    # -sin(yaw) * cos(pitch): the pose's -Z, not the default forward
    assert abs(beam["dir"][0] + math.sin(0.35) * math.cos(0.2)) < 0.02, beam
    wrist = page.evaluate("window.__xr.wrist()")
    assert wrist["attached"] is True and abs(wrist["pos"][1] - 1.36) < 0.01, wrist
    assert abs(wrist["pos"][0] + 0.2) < 0.01, wrist
    # the debug panel lists what the session reports and the buttons pressed in the last second
    page.evaluate(
        "() => { window.__xrmockSessions[0].inputSources[1].gamepad.buttons[0].pressed = true; }"
    )
    xr_app.until(
        "(() => { const i = window.__xr.debugInfo().inputs;"
        " return i.length === 2 && (i[1].pressed || []).includes(0); })()",
        timeout=4000,
    )
    info = page.evaluate("window.__xr.debugInfo()")
    assert info["inputs"][0]["profiles"] == ["mock-controller"] and info["build"], info
    # the wrist pill ends the session; the page says so and Enter works at once
    page.evaluate("window.__xr.press('xr-exit', 'exit')")
    closed(page)
    expect(page.locator("#xr-canvas")).to_be_hidden()
    with page.expect_request(sends_report) as sent:
        page.get_by_test_id("xr-report").click()
    body = sent.value.post_data_json["report"]
    assert len(body["inputs"]) == 2, body["inputs"]
    assert body["inputs"][0]["profiles"] == ["mock-controller"], body["inputs"]
    assert body["note"].startswith("build ") and isinstance(body["log"], list) and body["log"], body
    enter_vr(xr_app)
    assert page.evaluate("document.getElementById('xr-canvas') !== window.__cv1")
    page.evaluate("() => { window.__cv2 = document.getElementById('xr-canvas'); }")
    # the runtime ends it (its own menu, headset off): the same clean state
    page.evaluate("window.__xrmockEnd(1)")
    closed(page)
    enter_vr(xr_app)
    assert page.evaluate("document.getElementById('xr-canvas') !== window.__cv2")
    assert page.evaluate("window.__xrmockCalls.length") == 3
    ended = page.evaluate("window.__xrmockSessions.map(s => s.ended)")
    assert ended[:2] == [1, 1] and ended[2] == 0, ended
    assert page.evaluate("window.__xrmockSessions[2].frames") > 10
    page.evaluate("window.__xr.press('xr-menu', 'exit')")
    closed(page)


def test_the_floor_offset_lowers_the_scene_through_an_offset_reference_space(xr_app):
    """The Tuning slider "Floor: too high by" (here 1 m, saved on this device) applies at the next
    session start: the session uses an offset reference space 1 m below the runtime's floor (the
    mock's poses come back 1 m higher), and logs it."""
    page = xr_app.page
    page.add_init_script(
        "try { if (!sessionStorage.getItem('offset-set')) {"
        " localStorage.setItem('xr-tune', JSON.stringify({ 'floor.offset': 1 }));"
        " sessionStorage.setItem('offset-set', '1'); } } catch (e) {}"
    )
    live(xr_app, menu=True, agents=False)
    log = "\n".join(page.evaluate("window.__xr.log(200)"))
    assert "floor offset 1.00 m (space" in log, log[-800:]
    xr_app.until("Math.abs(window.__xr.headWorld()[1] - 2.6) < 0.01", timeout=3000)
    page.evaluate("window.__xr.press('xr-menu', 'exit')")
    page.evaluate("localStorage.setItem('xr-tune', '{}')")
    expect(page.get_by_test_id("xr-enter-vr")).to_be_enabled(timeout=8000)
    enter_vr(xr_app)
    xr_app.until("Math.abs(window.__xr.headWorld()[1] - 1.6) < 0.01", timeout=3000)


def test_a_crash_is_reported_on_the_next_load_with_its_whole_error(xr_app, plugin_env):
    """An uncaught error is kept whole and mirrored with the log; when the page dies without a
    clean end (simulated: the mirror is put back after the page went away) the next load uploads
    it as a probe report and forgets it; a clean exit leaves nothing to report."""
    page = live(xr_app, menu=True)
    page.console_watch.allow(".")  # the simulated crash is an uncaught page error on purpose
    page.evaluate("setTimeout(() => { const o = null; o.pos[0] = 1; }, 0)")
    xr_app.until("JSON.parse(localStorage.getItem('xr-crash') || 'null') !== null")
    crash = page.evaluate("JSON.parse(localStorage.getItem('xr-crash'))")
    assert crash["clean"] is False and crash["err"]["stack"], crash
    assert "Cannot" in crash["err"]["message"] and len(crash["err"]["message"]) > 40, crash
    page.evaluate("window.__xr.press('xr-menu', 'exit')")  # a clean end clears the marker
    xr_app.until("localStorage.getItem('xr-crash') === null", timeout=4000)
    page.evaluate("r => localStorage.setItem('xr-crash', JSON.stringify(r))", crash)  # a crash's
    before = len(reports(xr_app))
    xrtime.goto_xr(page, xr_app.url + "/x/xr/")
    xr_app.until("localStorage.getItem('xr-crash') === null", timeout=8000)
    assert len(reports(xr_app)) == before + 1
    row = probes.probes(Paths.from_env(plugin_env).plugin_state_dir / "xr", 1)[-1]
    assert "without a clean exit" in row["note"], row
    assert "Cannot" in row["crash"]["message"] and row["crash"]["stack"], row
    # a load with nothing left: no report
    page.goto(xr_app.url + "/x/xr/")
    expect(page.get_by_test_id("xr-enter-vr")).to_be_enabled(timeout=8000)
    assert len(reports(xr_app)) == before + 1
