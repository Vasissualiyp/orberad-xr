"""The start page's "Probe AR features": one short session, its `rooms` block in the report, and
what the server keeps of it."""

import pytest
from agentctl_core.kernel.paths import Paths

from actl_xr import probes
from e2e.roomkit import (  # noqa: F401  (the fixtures are used by name)
    install_mock,
    open_start,
    plugin_env,
    room_app,
)

pytestmark = pytest.mark.e2e

FEATURES = [
    "anchors",
    "hit-test",
    "plane-detection",
    "mesh-detection",
    "depth-sensing",
    "bounded-floor",
    "unbounded",
    "hand-tracking",
]


def stored(plugin_env):
    return probes.probes(Paths.from_env(plugin_env).plugin_state_dir / "xr")


def run_probe(app):
    p = app.page
    with p.expect_response(
        lambda r: r.request.method == "POST" and r.url.endswith("/api/x/xr/probe"),
        timeout=15000,
    ) as ri:
        p.get_by_test_id("xr-probe-ar").click()
    resp = ri.value
    assert resp.status == 200, (resp.status, resp.text())
    return resp.request.post_data_json["report"]


def test_runtime_without_anchors(room_app, plugin_env):
    install_mock(room_app, rooms={"features": ["local-floor"]})
    open_start(room_app)
    report = run_probe(room_app)
    assert "rooms" in report
    assert report["rooms"]["api"]["createAnchor"] is False
    absent = [t for t in report["rooms"]["tried"] if t["call"] == "frame.createAnchor"]
    assert absent and absent[0]["ok"] is False and absent[0]["err"] == "absent", absent
    rows = stored(plugin_env)
    assert rows and rows[-1]["rooms"]["api"]["createAnchor"] is False
    kept = [t for t in rows[-1]["rooms"]["tried"] if t["call"] == "frame.createAnchor"]
    assert kept[0]["err"] == "absent"


def test_probe_ar_features(room_app, plugin_env):
    install_mock(room_app, rooms={"features": ["local-floor", "anchors", "bounded-floor"]})
    open_start(room_app)
    report = run_probe(room_app)
    calls = room_app.page.evaluate("window.__xrmockCalls || []")
    assert len(calls) == 1, calls
    opts = calls[0]["opts"]
    assert opts["requiredFeatures"] == ["local-floor"]
    assert opts["optionalFeatures"] == FEATURES, opts
    assert opts.get("depthSensing", {}).get("usagePreference") == [
        "cpu-optimized",
        "gpu-optimized",
    ]
    rooms = report["rooms"]
    assert rooms["requested"] == FEATURES
    assert set(rooms["granted"]) <= set(FEATURES)
    assert "anchors" in rooms["granted"] and "bounded-floor" in rooms["granted"]
    assert isinstance(rooms["tried"], list) and len(rooms["tried"]) >= 3
    rows = stored(plugin_env)
    assert rows
    assert set(rows[-1]["rooms"]) == {
        "requested",
        "granted",
        "api",
        "tried",
        "stage",
        "resets",
        "emulated",
        "tip",
        "room",
        "drift",
        "restart",
    }, set(rows[-1]["rooms"])
    assert rows[-1]["mode"] == "ar"
