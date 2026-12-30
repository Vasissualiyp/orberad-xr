"""Replay a moveset into the live XR mock (xrmock.js), checks run at its marks.

A fixture is `tests/js/fixtures/movesets/NAME.json` (a moveset as input/rec.js stores it) plus
`NAME.expect.json`: `{"mock": {...}, "setup": [js...], "checks": [{"at": "mark text" | ms,
"js": expr, "want": value}], "quirks": {...}}`, both written by tests/js/gen/movesets.mjs. The
replay clock is virtual by default (every frame is `frame_ms` of replay time, whatever the machine
does), so a loaded host replays the same frames. `xrreplay.js` documents the quirks.
"""

import json
from pathlib import Path

HERE = Path(__file__).parent
XRMOCK = HERE / "xrmock.js"
XRREPLAY = HERE / "xrreplay.js"
FIXTURES = HERE.parent / "js" / "fixtures" / "movesets"


def load(name):
    """A moveset file -> the dict with absolute rows (every stored row is a difference)."""
    m = json.loads((FIXTURES / (name + ".json")).read_text(encoding="utf-8"))
    last = [0] * len(m["fields"])
    rows = []
    for delta in m["frames"]:
        last = [a + b for a, b in zip(last, delta, strict=True)]
        rows.append(last)
    m["frames"] = rows
    return m


def expectation(name):
    return json.loads((FIXTURES / (name + ".expect.json")).read_text(encoding="utf-8"))


def marks(m):
    """{mark text: ms}; a text used twice keeps its first time"""
    out = {}
    for ms, text in m.get("marks") or []:
        out.setdefault(text, ms)
    return out


def _at(check, mk):
    at = check["at"]
    if isinstance(at, (int, float)):
        return int(at)
    if at not in mk:
        raise KeyError(f"check {check.get('js')!r}: no mark {at!r} (marks: {', '.join(mk)})")
    return mk[at]


def install(page, cfg):
    """The mock, then the replay script, as init scripts (before the page loads)."""
    ctx = page.context
    ctx.add_init_script(script="window.__XRMOCK = " + json.dumps(cfg) + ";")
    ctx.add_init_script(path=str(XRMOCK))
    ctx.add_init_script(path=str(XRREPLAY))


def enter(page, until, cfg, quirks, agents=True):
    """Reload the signed-in headset page with the live mock and enter VR."""
    install(page, cfg)
    page.reload()
    page.get_by_test_id("xr-enter-vr").wait_for(state="visible")
    hands = quirks.get("handSources")
    if hands:
        page.evaluate("h => { window.__xrmockHands = h; }", [bool(x) for x in hands])
    page.get_by_test_id("xr-enter-vr").click()
    until(page, "!!(window.__xr && window.__xr.ready === true && window.__xrboot.ready === true)")
    page.evaluate("() => { window.__xrmockPoses = [null, null]; }")
    if agents:  # a server without the fixture has an empty fleet
        until(page, "window.__xr.model().agents.length > 0")


def run(page, until, name, speed=1, frame_ms=33, expect=None, moveset=None, steps=None):
    """Play fixture `name` to its end and evaluate every check at its mark -> [(check, value)].
    `moveset` (absolute rows, as `movesets.moveset` reads a stored one) replaces the fixture;
    `steps` are frame lengths in ms taken in turn, in place of `frame_ms`."""
    m = moveset if moveset is not None else load(name)
    exp = expect if expect is not None else expectation(name)
    quirks = dict(exp.get("quirks") or {})
    enter(page, until, dict(exp["mock"]), quirks, agents=exp.get("agents", True))
    for js in exp.get("setup") or []:
        page.evaluate(js)
    mk = marks(m)
    page.evaluate(
        "m => window.__xrreplay.load(m)",
        {"frames": m["frames"], "dur": m["dur"], "quirks": quirks},
    )
    page.evaluate(
        "([s, o]) => window.__xrreplay.start(s, o)",
        [speed, {"virtual": True, "frameMs": frame_ms, "steps": steps}],
    )
    out = []
    for c in sorted(exp.get("checks") or [], key=lambda c: _at(c, mk)):
        ms = _at(c, mk)
        page.evaluate("ms => window.__xrreplay.runTo(ms)", ms)
        value = page.evaluate(c["js"])
        out.append(({**c, "ms": ms, "mark": c["at"] if isinstance(c["at"], str) else None}, value))
    page.evaluate("() => window.__xrreplay.runTo(1e9)")
    state = page.evaluate("window.__xrreplay.state()")
    end = {"at": "end", "js": "state().done", "want": True, "ms": m["dur"], "mark": None}
    out.append((end, bool(state["done"])))
    page.evaluate("() => window.__xrreplay.stop()")
    return out


def describe(check, value):
    at = check.get("mark") or f"{check.get('ms', 0)} ms"
    return (
        f"check {check['js']!r} at {at} ({check.get('ms')} ms): "
        f"want {check['want']!r}, got {value!r}"
    )


def assert_checks(results):
    bad = [describe(c, v) for c, v in results if v != c["want"]]
    assert not bad, "replay checks failed:\n  " + "\n  ".join(bad)
