"""Probe reports: what is kept of them, the caps, the file."""

import json
import stat

import pytest

from orberad_xr import probes
from orberad_xr.store import LIMITS, XrError
from probedata import report, rooms_block


def add(root, made, device="d1", **more):
    return probes.add_probe(root, made, device, **more)


def test_probes_keep_allowed_keys_trim_and_limit(tmp_path):
    row = add(
        tmp_path,
        {
            "ua": "U" * 400,
            "xr": True,
            "vr": True,
            "ar": False,
            "webgl2": True,
            "mode": None,
            "blend": "opaque",
            "spaces": {"local": True, "local-floor": False, "bogus": True},
            "features": [f"f{i}" for i in range(20)],
            "inputs": [
                {
                    "profiles": ["p" * 70],
                    "hand": True,
                    "handedness": "right-handed",
                    "buttons": 4,
                    "axes": 2,
                    "extra": 9,
                },
                {"buttons": 99, "axes": -1},
            ],
            "fps": 72,
            "frame_ms_p95": 12.5,
            "mic": "granted",
            "note": "N" * 250,
            "evil": "SECRET",
            "ts": "made up",
            "device": "made up",
        },
        "headset-b-spare",
    )
    assert row["device"] == "headset-" and row["ts"] != "made up"
    assert "evil" not in row
    assert len(row["ua"]) == 300
    assert row["xr"] is True and row["vr"] is True and row["ar"] is False
    assert row["webgl2"] is True and row["mode"] is None
    assert row["blend"] == "opaque" and row["mic"] == "granted"
    assert row["spaces"] == {"local": True, "local-floor": False}
    assert len(row["features"]) == 12 and all(len(f) <= 40 for f in row["features"])
    assert row["inputs"][0]["profiles"] == ["p" * 60]
    assert row["inputs"][0]["handedness"] == "right-ha"
    assert row["inputs"][0]["buttons"] == 4 and row["inputs"][0]["axes"] == 2
    assert "extra" not in row["inputs"][0]
    assert row["inputs"][1] == {}
    assert row["fps"] == 72 and row["frame_ms_p95"] == 12.5
    assert len(row["note"]) == 200
    assert "log" not in row

    bad = add(
        tmp_path,
        {
            "fps": "fast",
            "frame_ms_p95": True,
            "vr": "yes",
            "mode": "walk",
            "blend": "dark",
            "mic": "loud",
            "features": "x",
            "inputs": "x",
            "spaces": "x",
            "ua": 5,
            "note": 5,
            "webgl2": 1,
            "log": "not a list",
        },
        "d2",
    )
    assert set(bad) == {"ts", "device"}

    with pytest.raises(XrError) as ei:
        add(tmp_path, {"junk": "y" * 33000})
    assert ei.value.status == 413 and str(ei.value) == "report too large"
    for wrong in ([], "x", None, 5):
        with pytest.raises(XrError) as ei:
            add(tmp_path, wrong)
        assert ei.value.status == 400, wrong


def test_only_the_last_reports_stay_in_a_0600_file(tmp_path):
    for i in range(25):
        add(tmp_path, {"note": f"n{i}"})
    rows = probes.probes(tmp_path)
    assert len(rows) == LIMITS["probes"] == 20
    assert rows[0]["note"] == "n5" and rows[-1]["note"] == "n24"
    path = tmp_path / probes.PROBES
    assert len([x for x in path.read_text().splitlines() if x.strip()]) == 20
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert [r["note"] for r in probes.probes(tmp_path, 5)] == ["n20", "n21", "n22", "n23", "n24"]
    with path.open("a") as f:
        f.write("not json\n" + "[" * 100_000 + "\n[1]\n")
    assert len(probes.probes(tmp_path)) == 20
    assert probes.probes(tmp_path, 0) == []
    add(tmp_path, {"note": "kept two"}, keep=2)
    assert len(path.read_text().splitlines()) == 2


def test_a_broken_or_foreign_probe_file_is_no_reports(tmp_path):
    path = tmp_path / probes.PROBES
    path.write_bytes(b"\xff\xfe\x00junk")
    assert probes.probes(tmp_path) == []
    path.unlink()
    path.mkdir()
    assert probes.probes(tmp_path) == []


@pytest.mark.parametrize("sep", ["\u2028", "\u2029", "\x85"])
def test_a_line_separator_in_a_text_does_not_split_a_report(tmp_path, sep):
    path = tmp_path / probes.PROBES
    path.write_text(json.dumps({"note": f"one{sep}two"}, ensure_ascii=False) + "\n", "utf-8")
    add(tmp_path, {"note": f"three{sep}four", "ua": f"a{sep}b"})
    add(tmp_path, report(5))
    found = probes.probes(tmp_path)
    assert [r["note"].split()[0][:3] for r in found] == ["one", "thr", "mad"]
    assert found[0]["note"] == f"one{sep}two"
    assert path.read_text("utf-8").count("\n") == 3


def test_a_byte_that_is_not_utf_8_costs_its_own_line_at_most(tmp_path):
    path = tmp_path / probes.PROBES
    add(tmp_path, report(1))
    with path.open("ab") as f:
        f.write(b'\xff\xfe{"note"\n')
    add(tmp_path, report(2))
    assert [r["note"] for r in probes.probes(tmp_path)] == ["made 1", "made 2"]


def test_nan_and_infinity_are_refused(tmp_path):
    for value in (float("nan"), float("inf")):
        with pytest.raises(XrError) as ei:
            add(tmp_path, {"fps": value})
        assert ei.value.status == 400
    assert probes.probes(tmp_path) == []


def test_probe_log_is_capped_and_cleaned(tmp_path):
    lines = [f"line {i}" for i in range(70)]
    lines[-1] = (
        "err \x07\x1b[31m at https://example.com/api/x?token=abc#f and "
        + "Q" * 40
        + " "
        + "y" * 400
    )
    log = add(tmp_path, {"log": [*lines, 5, None]})["log"]
    assert len(log) == 60 and log[0] == "line 10"
    last = log[-1]
    assert len(last) <= 160
    assert not any(ord(c) < 32 or 127 <= ord(c) < 160 for c in last)
    assert "https://example.com/api/x" in last and "token" not in last and "#f" not in last
    assert "Q" * 40 not in last
    assert probes.probes(tmp_path)[-1]["log"] == log
    # a full report with a 60-line log fits the body limit
    words = ("a line of made-up words, 1 " * 8)[:160]
    big = {"log": [words] * 60, "note": "n" * 200, "ua": "u" * 300}
    assert add(tmp_path, big)["log"][0] == words


def test_crash_layers_fb_and_floor_blocks_are_cleaned(tmp_path):
    secret = "A" * 40
    stack = (
        "RangeError: y\n    at grow (https://example.com/files/plant.js?t="
        + secret
        + ":1:2)\n    at water (garden.js:4:4)"
    )
    row = add(
        tmp_path,
        {
            "crash": {
                "message": "The plant has no pot (made up) " + "word " * 50,
                "stack": stack,
                "build": "0abc",
                "lines": 200,
                "last": 5,
                "junk": 1,
            },
            "layers": {
                "binding": True,
                "create_quad": False,
                "quad_layer": True,
                "feature": False,
                "render_layers": False,
                "x": True,
            },
            "fb": {"scale": 1.5, "w": 2000, "h": 2000, "bad": "x"},
            "floor": {"offset": 1.25, "how": "space"},
            "perf": {"update": 1.5, "panels": 3.5, "render": 9.5, "frame": 14.5, "bad": "x"},
        },
    )
    assert row["crash"]["message"].startswith("The plant has no pot (made up)")
    assert len(row["crash"]["message"]) > 200
    assert "at water (garden.js:4:4)" in row["crash"]["stack"]
    assert secret not in row["crash"]["stack"] and "?t=" not in row["crash"]["stack"]
    assert "junk" not in row["crash"] and row["crash"]["lines"] == 200
    assert row["layers"] == {
        "binding": True,
        "create_quad": False,
        "quad_layer": True,
        "feature": False,
        "render_layers": False,
    }
    assert row["fb"] == {"scale": 1.5, "w": 2000, "h": 2000}
    assert row["floor"] == {"offset": 1.25, "how": "space"}
    assert row["perf"]["render"] == 9.5 and "bad" not in row["perf"]


def test_perf_keeps_gpu_upload_deferred_and_layers_cleaned(tmp_path):
    perf = {
        "render": 3.5,
        "gpu": 1.5,
        "upload": 0.5,
        "deferredPerS": 2.0,
        "bare": 1,
        "x": 5,
        "layers": {
            "fleet": {"meshes": 40, "calls": 12, "z": 1},
            "panels": {"meshes": 3, "calls": 3},
            "room": None,
            "evil": {"meshes": 1},
        },
    }
    p = add(tmp_path, {"perf": perf})["perf"]
    assert p["gpu"] == 1.5 and p["upload"] == 0.5 and p["deferredPerS"] == 2.0 and p["bare"] == 1
    assert "x" not in p
    assert p["layers"] == {
        "fleet": {"meshes": 40, "calls": 12},
        "panels": {"meshes": 3, "calls": 3},
        "room": None,
    }
    assert add(tmp_path, {"perf": {"render": 1, "gpu": None}})["perf"]["gpu"] is None
    row = add(
        tmp_path,
        {"perf": {"render": 1, "gpu": "x", "layers": {"fleet": {"meshes": -1, "calls": 2}}}},
    )
    assert "gpu" not in row["perf"] and row["perf"]["layers"] == {"fleet": {"calls": 2}}


@pytest.mark.parametrize(
    ("key", "cap"),
    [
        ("grab", 600),
        ("tip", 300),
        ("vis", 400),
        ("haptic", 600),
        ("buttons", 600),
        ("align", 600),
        ("capture", 2000),
        ("bind", 600),
    ],
)
def test_the_text_lines_are_printable_and_capped(tmp_path, key, cap):
    long = "line\x07 " + "x" * 3000 + "\n"
    row = add(tmp_path, {key: long, key + "Extra": "drop"})
    assert row[key] == "".join(ch for ch in long[:cap] if ch.isprintable())
    assert len(row[key]) <= cap and key + "Extra" not in row
    for wrong in (5, ["x"], "", {"a": 1}):
        kept = add(tmp_path, {key: wrong}).get(key)
        # an object under an unknown key would be a probe's answer; these keys are the report's own
        assert kept is None, wrong


def test_a_gamepads_block_keeps_plain_facts_only(tmp_path):
    row = add(
        tmp_path,
        {
            "gamepads": {
                "when": "2d",
                "pads": [
                    {
                        "id": "pad-a\x01" + "x" * 90,
                        "mapping": "xr-standard",
                        "buttons": 7,
                        "axes": 4,
                        "connected": True,
                    },
                    "junk",
                ],
                "sources": [
                    {
                        "hand": "left",
                        "profiles": ["example-touch", 5],
                        "mapping": "xr-standard",
                        "buttons": 99999,
                        "extra": 1,
                    }
                ],
                "evil": 1,
            }
        },
    )
    g = row["gamepads"]
    assert g["when"] == "2d" and len(g["pads"]) == 1 and len(g["pads"][0]["id"]) <= 60
    assert g["pads"][0]["buttons"] == 7 and g["pads"][0]["connected"] is True
    assert g["sources"][0]["profiles"] == ["example-touch"] and g["sources"][0]["buttons"] == 0
    assert "evil" not in g and "extra" not in g["sources"][0]


def test_the_rooms_block_drops_bad_members(tmp_path):
    row = add(tmp_path, {"rooms": rooms_block()})
    rooms = row["rooms"]
    assert set(rooms) == {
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
    }
    assert len(rooms["requested"]) == 16 and len(rooms["requested"][2]) == 40
    assert rooms["api"] == {"createAnchor": True, "trackedAnchors": False}
    assert len(rooms["tried"]) == 24
    assert rooms["tried"][0] == {"call": "createAnchor", "ok": False, "ms": 8, "err": "absent"}
    assert rooms["stage"]["n"] == 4 and rooms["stage"]["pose"]["rot"] == [0.0, 0.0, 0.0, 1.0]
    assert rooms["resets"] == 2 and rooms["emulated"] is False
    assert rooms["tip"] == {"grip": True, "fingertip": False}
    assert rooms["room"] == {
        "strategy": "calib",
        "residual_cm": 1.5,
        "floor_dy_cm": 0.5,
        "stage_dcm": 2.5,
        "anchor_dcm": None,
    }
    assert rooms["drift"] == [{"n": 1, "kind": "cube", "cm": 0.5, "deg": 0.25, "via": "calib"}]
    assert rooms["restart"] == "browser"
    assert "SECRET" not in json.dumps(row)


def test_a_rooms_block_of_wrong_types_keeps_almost_nothing(tmp_path):
    bad = add(
        tmp_path,
        {
            "rooms": {
                "requested": "x",
                "granted": 5,
                "api": {"createAnchor": 1, "bogus": True},
                "tried": "x",
                "stage": {
                    "n": 1,
                    "area": "x",
                    "perim": 1,
                    "pose": {"pos": [0, 0], "rot": [0, 0, 0, 1]},
                },
                "resets": "x",
                "emulated": "no",
                "tip": "x",
                "room": {"strategy": "bogus", "residual_cm": 1},
                "drift": [{"n": "x", "kind": "cube", "cm": 1, "deg": 1, "via": "calib"}],
                "restart": "bad",
                "unknown": 1,
            }
        },
    )
    assert bad["rooms"] == {"api": {}, "drift": []}
    assert "rooms" not in add(tmp_path, {"rooms": "x"})
    for size in (25000, 32000):
        assert "junk" not in add(tmp_path, {"junk": "y" * size})


def test_rooms_strings_lose_control_characters(tmp_path):
    row = add(
        tmp_path,
        {
            "rooms": {
                "granted": ["a\x1b[31m"],
                "tried": [{"call": "x\ny", "ok": False, "err": "bad\r\nline"}],
            }
        },
    )
    r = row["rooms"]
    assert "\x1b" not in r["granted"][0]
    assert "\n" not in r["tried"][0]["call"] and "\n" not in r["tried"][0]["err"]


def test_the_answer_of_another_plugins_probe_is_kept_under_its_id(tmp_path):
    answer = {"ok": True, "label": "colour\x1b[2J", "devices": [{"w": 64, "h": 48}], "err": None}
    row = add(tmp_path, {**report(), "camera-x": answer})
    assert row["camera-x"] == {**answer, "label": "colour[2J"}
    assert probes.probes(tmp_path)[-1]["camera-x"] == row["camera-x"]
    # not an object, not an id, too deep: left out
    deep = {}
    for _ in range(20):
        deep = {"d": deep}
    row = add(tmp_path, {"scalar": 5, "list": [1], "Bad Id": {}, "a" * 30: {}, "deep": deep})
    assert set(row) == {"ts", "device"}
    # ts and device are the server's
    assert add(tmp_path, {"device": {"x": 1}, "ts": {"x": 1}})["device"] == "d1"


def test_an_answer_over_the_byte_cap_is_dropped_and_the_report_kept(tmp_path):
    row = add(tmp_path, {**report(), "camera": {"blob": "z" * 33000}})
    assert "camera" not in row and row["note"] == "made 1"
    with pytest.raises(XrError) as ei:
        add(tmp_path, {"note": "y" * 33000, "camera": {"a": 1}})
    assert ei.value.status == 413
