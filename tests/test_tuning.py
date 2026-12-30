"""The Tuning sliders: saved per device, checked against the ranges of the browser's table."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from agentctl_core.kernel.errors import PointError
from agentctl_core.kernel.store import JsonStore
from agentctl_core.testing import plugins
from agentctl_core.testing.web import pair

from actl_xr import points, settings, tuning
from actl_xr.store import XrError

TREE = Path(__file__).resolve().parents[1]
BASE = "/api/x/xr"
ADAPTERS = {"plants.leafCm": (1, 20)}


@pytest.fixture
def js(tmp_path):
    return JsonStore(tmp_path / "web-xr.json")


@pytest.fixture
def server(tmp_path):
    with plugins.fixture_server(TREE, home=tmp_path / "actl-home") as running:
        yield running


def save(js, rev, values, device="device-aaaa", adapters=None):
    return tuning.tuning_save(js, {"expect_rev": rev, "values": values}, device, adapters)


def test_the_server_and_the_browser_name_the_same_keys_and_ranges():
    table = (TREE / "src/actl_xr/static/tuning/tune.js").as_uri()
    script = (
        f"const T = await import({json.dumps(table)});"
        "console.log(JSON.stringify(T.KEYS.map((k) => [k, T.TUNE[k].min, T.TUNE[k].max])))"
    )
    node = shutil.which("node")
    out = subprocess.run(
        [node, "--input-type=module", "-e", script], capture_output=True, text=True, check=True
    )
    browser = {k: (lo, hi) for k, lo, hi in json.loads(out.stdout)}
    assert browser == tuning.TUNING


def test_the_shot_and_quality_keys_exist():
    assert tuning.TUNING["shot.delay"] == (0, 10) and tuning.TUNING["shot.size"] == (512, 2048)
    assert tuning.TUNING["shot.quality"] == (0.5, 0.95)
    assert tuning.TUNING["raster.ppd"] == (24, 64) and tuning.TUNING["raster.arLite"] == (0, 1)
    assert tuning.TUNING["raster.fbScaleAr"] == (1, 2)
    assert tuning.TUNING["raster.uploadMpx"] == (1, 16)
    assert tuning.TUNING["panel.fullRot"] == (0, 1)
    assert tuning.norm_tuning({"panel.fullRot": 0}) == {"panel.fullRot": 0}


def test_the_clue_position_keys_exist_and_unknown_controls_do_not():
    assert tuning.TUNING["cp.left.trig.x"] == (-0.08, 0.08)
    assert tuning.TUNING["cp.right.face.s"] == (0.3, 3)
    assert tuning.TUNING["cp.left.dpad.rz"] == (-180, 180)
    assert "cp.right.dpad.s" not in tuning.TUNING
    assert len([k for k in tuning.TUNING if k.startswith("cp.")]) == 3 * 4 * 2 + 7 * 3


def test_saved_per_device_and_guarded_by_expect_rev(js):
    assert "tuning" not in settings.listing(js, "device-aaaa", False, {})
    got = save(js, 0, {"phys.forceAmp": 1.5, "alyx.coneDeg": 35})
    assert got == {"rev": 1, "values": {"phys.forceAmp": 1.5, "alyx.coneDeg": 35}}
    assert settings.listing(js, "device-aaaa", False, {})["tuning"] == got
    assert "tuning" not in settings.listing(js, "other-bbbb", False, {})
    with pytest.raises(XrError) as stale:
        save(js, 0, {})
    assert stale.value.status == 409 and stale.value.extra["tuning"]["rev"] == 1
    assert save(js, 1, {}) == {"rev": 2, "values": {}}
    assert set(js.read()["tuning"]) == {"device-a"}
    assert js.path.stat().st_mode & 0o777 == 0o600


@pytest.mark.parametrize(
    "bad",
    [{"phys.forceAmp": 99}, {"phys.forceAmp": "2"}, {"phys.forceAmp": True},
     {"phys.forceAmp": float("nan")}, [1]],
)  # fmt: skip
def test_a_bad_value_is_400(js, bad):
    with pytest.raises(XrError) as err:
        save(js, 0, bad)
    assert err.value.status == 400


def test_a_body_without_expect_rev_is_400(js):
    with pytest.raises(XrError) as err:
        tuning.tuning_save(js, {"values": {}}, "device-aaaa")
    assert err.value.status == 400


def test_another_plugins_slider_is_clamped_and_an_unknown_key_dropped(js):
    got = save(js, 0, {"plants.leafCm": 50, "nope.key": 1}, adapters=ADAPTERS)
    assert got["values"] == {"plants.leafCm": 20}
    # the plugin is gone: its key is left out, the others stay
    save(js, 1, {"plants.leafCm": 2, "relax.on": 1}, adapters=ADAPTERS)
    assert tuning.of_device(js, "device-aaaa")["values"] == {"relax.on": 1}


@pytest.mark.parametrize("key", ["alyx.nope", "cp.right.dpad.s", "relax"])
def test_a_wrong_key_of_the_headset_itself_is_400(js, key):
    with pytest.raises(XrError) as err:
        save(js, 0, {key: 1, "relax.on": 1}, adapters=ADAPTERS)
    assert err.value.status == 400 and str(err.value) == "unknown tuning key"
    assert tuning.of_device(js, "device-aaaa") is None


@pytest.mark.parametrize(
    ("item", "owner"),
    [
        (points.TuningRange("other", "plants.leafCm", 1, 2), "plants"),
        (points.TuningRange("plants", "relax.on", 0, 1), "plants"),
        (points.TuningRange("plants", "relax.leaf", 0, 1), "plants"),
        (points.TuningRange("plants", "leaf", 0, 1), "plants"),
        (points.TuningRange("plants", "plants.leafCm", 2, 1), "plants"),
    ],
)
def test_a_bad_range_item_is_refused(item, owner):
    with pytest.raises(PointError):
        points.check_range(item, owner)


def test_the_route_saves_for_the_owner_and_refuses_a_viewer(server):
    owner = server.session
    reply = owner.post(BASE + "/tuning", {"expect_rev": 0, "values": {"phys.throwForce": 2}})
    assert reply.status == 200 and reply.json() == {"rev": 1, "values": {"phys.throwForce": 2}}
    assert owner.get(BASE + "/").json()["tuning"] == reply.json()
    late = owner.post(BASE + "/tuning", {"expect_rev": 0, "values": {}})
    assert late.status == 409 and late.json()["tuning"]["rev"] == 1
    over = owner.post(BASE + "/tuning", {"expect_rev": 1, "values": {"phys.throwForce": 4}})
    assert over.status == 400 and over.json()["error"] == "tuning value out of range"
    extra = owner.post(BASE + "/tuning", {"expect_rev": 1, "values": {}, "x": 1})
    assert extra.status == 400
    made = owner.post("/api/pair", {"via": "click", "viewer": True})
    viewer = pair(server.url, made.json()["link"])
    no = viewer.post(BASE + "/tuning", {"expect_rev": 1, "values": {}})
    assert no.status == 403 and no.json()["code"] == "viewer"
