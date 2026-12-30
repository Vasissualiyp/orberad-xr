"""In the emulated session: a Tuning slider saved and kept, and a movement recording named,
attached or discarded and sent with the report."""

import json

import pytest
from agentctl_core.kernel.paths import Paths
from playwright.sync_api import expect

from actl_xr import movesets
from e2e import xrtime
from e2e.livekit import calm, live
from e2e.roomkit import aim_pose

pytestmark = pytest.mark.e2e

# Record, the right hand from one place to another with the stick pushed and the trigger held, stop
RECORD = """async ([ms, mark, from, to]) => {
  const sleep = (n) => new Promise((r) => setTimeout(r, n));
  const xr = window.__xr;
  xr.press('xr-debug', 'record');
  while (!xr.rec().active) await sleep(5);
  if (mark) { xr.recMark('it wobbled'); xr.setAim('alyx'); }
  window.__xrmockPoses = [null, from];
  await sleep(ms / 2);
  window.__xrmockPad(1, { axes: [0, 0, 0.5, -0.25], buttons: { 0: true } });
  window.__xrmockPoses = [null, to];
  await sleep(ms / 2);
  window.__xrmockPad(1, { axes: [0, 0, 0, 0], buttons: { 0: false } });
  xr.press('xr-debug', 'record');
}"""

SAVED = "fetch('/api/x/xr/').then(r => r.json()).then(d => !!d.tuning && %s)"


def test_the_tuning_panel_saves_a_slider_and_copies_its_settings_into_the_log(xr_app):
    """Menu > Debug > Tuning: a bar segment sets the value, applies it at once, saves it and it
    survives a reload; Reset puts the default back; Copy settings prints the JSON in the log."""
    page = live(xr_app, menu=True)
    page.evaluate("window.__xr.press('xr-menu', 'debug')")
    page.evaluate("window.__xr.press('xr-debug', 'tuning')")
    xr_app.until("window.__xr.tuning().open === true", timeout=4000)

    def press(button):
        page.evaluate("b => window.__xr.press('xr-tuning', b)", button)

    def values():
        return page.evaluate("window.__xr.tuning().values")

    press("t:phys.forceAmp:seg:9")
    assert values()["phys.forceAmp"] == 4
    assert page.evaluate("window.__xr.tunedTable('phys.forceAmp')") == 4
    xr_app.until(SAVED % "d.tuning.values['phys.forceAmp'] === 4", timeout=4000)
    assert ("POST", "/api/x/xr/tuning") in xr_app.writes
    press("copy")
    log = "\n".join(page.evaluate("window.__xr.log(60)"))
    assert 'copy 1/1 {"phys.forceAmp":4}' in log, log[-600:]
    press("t:phys.forceAmp:dec")
    assert values()["phys.forceAmp"] == 3.95
    # a reload keeps it (the server's copy), Reset puts the default back and saves {}
    page.evaluate("window.__xr.press('xr-menu', 'exit')")
    xrtime.goto_xr(page, xr_app.url + "/x/xr/")
    expect(page.get_by_test_id("xr-enter-vr")).to_be_enabled(timeout=15000)
    page.get_by_test_id("xr-enter-vr").click()
    xr_app.until("!!(window.__xr && window.__xr.ready && window.__xr.tuning)", timeout=15000)
    calm(page)
    assert values()["phys.forceAmp"] == 3.95
    page.evaluate("window.__xr.press('xr-menu', 'debug')")
    page.evaluate("window.__xr.press('xr-debug', 'tuning')")
    xr_app.until("window.__xr.tuning().open === true", timeout=4000)
    page.evaluate(  # a two-press ring
        "window.__xr.press('xr-tuning', 'resetAll'); window.__xr.press('xr-tuning', 'resetAll')"
    )
    calm(page)  # the first drawing of the armed button stalls the loop, and the save with it
    xr_app.until(SAVED % "Object.keys(d.tuning.values).length === 0", timeout=4000)


def test_the_movement_recorder_names_attaches_discards_and_sends_movesets(xr_app, plugin_env):
    """Debug > Record, move a hand, press again: a numbered moveset (the Sets panel opens); a
    voice transcript names it, Attach off keeps one back, Discard removes one; only the attached,
    kept ones go with the next report and the server stores them."""
    page = live(xr_app, menu=True)
    page.evaluate("window.__xr.press('xr-menu', 'debug')")
    xr_app.until("window.__xr.panels().some(x => x.kind === 'debug')", timeout=4000)

    def record(ms, mark=False):
        # the whole gesture is timed inside the page: its length is what the test asserts
        hands_at = [
            aim_pose([x, y, z], [x, y, -2]) for x, y, z in ((0.2, 1.2, -0.4), (0.5, 1.4, -0.6))
        ]
        calm(page)
        page.evaluate(RECORD, [ms, mark, *hands_at])
        xr_app.until("window.__xr.rec().active === false", timeout=4000)

    # the first recording of a page draws things for the first time, which stalls a software
    # renderer for seconds: one is made and discarded, so the sets below are numbered from 2
    record(100)
    warm = page.evaluate("window.__xr.rec().sets[0].id")
    page.evaluate(
        "id => { window.__xr.press('xr-movesets', 'discard:' + id);"
        " window.__xr.press('xr-movesets', 'discard:' + id); }",
        warm,
    )
    xr_app.until("window.__xr.rec().sets.length === 0", timeout=4000)
    record(900, mark=True)
    rec = page.evaluate("window.__xr.rec()")
    assert [s["name"] for s in rec["sets"]] == ["moveset 2"] and rec["panel"] is True, rec
    first = rec["sets"][0]
    assert first["marks"][0][1] == "it wobbled" and first["meta"]["aim"] == "ray", rec
    assert first["meta"]["aimLog"][-1][1] == "alyx" and first["meta"]["mode"] == "vr", rec
    assert 10 <= first["n"] <= 60 and 0.7 <= first["dur"] / 1000 <= 1.6, rec
    xr_app.until("window.__xr.panels().some(x => x.kind === 'movesets')", timeout=4000)
    # the transcript of Name's push to talk (the mock has no microphone, so the hook stands in)
    page.evaluate("([id, t]) => window.__xr.recVoice(id, t)", [first["id"], "calm one"])
    xr_app.until("window.__xr.rec().sets[0].name === 'calm one'", timeout=4000)
    record(700)
    record(600)
    sets = page.evaluate("window.__xr.rec().sets")
    assert [s["name"] for s in sets] == ["calm one", "moveset 3", "moveset 4"], sets
    page.evaluate("id => window.__xr.press('xr-movesets', 'attach:' + id)", sets[1]["id"])
    page.evaluate(  # discard is a two-press ring
        "id => { window.__xr.press('xr-movesets', 'discard:' + id);"
        " window.__xr.press('xr-movesets', 'discard:' + id); }",
        sets[2]["id"],
    )
    sets = page.evaluate("window.__xr.rec().sets")
    assert [(s["name"], s["attach"]) for s in sets] == [
        ("calm one", True),
        ("moveset 3", False),
    ], sets
    assert page.evaluate("window.__xr.recPayload()") == [first["id"]]
    page.evaluate("window.__xr.press('xr-menu', 'exit')")
    expect(page.get_by_test_id("xr-report")).to_be_visible(timeout=8000)

    def sends(request):
        return request.method == "POST" and request.url.endswith("/api/x/xr/probe")

    with page.expect_request(sends) as sent:
        page.get_by_test_id("xr-report").click()
    report = sent.value.post_data_json["report"]
    assert [m["name"] for m in report["movesets"]] == ["calm one"], list(report)
    movement = report["movesets"][0]
    assert movement["enc"] == "d1" and movement["rate"] == 30, movement["enc"]
    assert len(movement["frames"]) >= 10 and all(len(r) == 31 for r in movement["frames"])
    root = Paths.from_env(plugin_env).plugin_state_dir / "xr"
    stored = None
    for _ in range(50):  # the server answers after the page's fetch resolves
        stored = movesets.moveset(root, "calm one")
        if stored:
            break
        page.wait_for_timeout(100)
    assert stored, json.dumps(movesets.movesets(root))
    assert stored["marks"][0][1] == "it wobbled" and stored["meta"]["aim"] == "ray"
    assert stored["meta"]["aimLog"][-1][1] == "alyx"
    assert len(stored["frames"]) == len(movement["frames"])
    assert movesets.moveset(root, "moveset 3") is None
    # the right hand moved (its x rises from the start), its trigger was seen pressed, and the
    # stick (x 0.5, stored x100) was recorded
    rows, fields = stored["frames"], stored["fields"]
    xs = [r[fields.index("rx")] for r in rows]
    assert max(xs) - min(xs) >= 100, rows[:3]
    pressed = fields.index("rbtn")
    assert any(r[pressed] & 1 for r in rows) and not rows[0][pressed] & 1
    assert any(r[fields.index("rsx")] == 50 for r in rows)
    # sent: a second report carries nothing again
    with page.expect_request(sends) as sent:
        page.get_by_test_id("xr-report").click()
    assert "movesets" not in sent.value.post_data_json["report"]
