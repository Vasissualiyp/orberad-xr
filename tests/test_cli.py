"""`orberad xr ...`: what it prints and the one file it writes."""

import argparse
import base64
import io
import json
from argparse import Namespace
from pathlib import Path

import pytest
from orberad.kernel.errors import OrberadError, NotFound
from orberad.testing import plugins

from orberad_xr import layouts, movesets, probes, rooms, settings, shots
from orberad_xr.cli import Command, open_store
from probedata import jpeg, moveset, report, rooms_block
from roomdata import calib

TREE = Path(__file__).resolve().parents[1]


def run(booted, command, **args):
    out = io.StringIO()
    given = Namespace(booted=booted, xr_command=command, **args)
    assert Command.run(given, out) == 0
    return out.getvalue()


def test_ls_and_show(tmp_path):
    booted = plugins.boot_with(TREE, home=tmp_path / "orberad-home")
    assert run(booted, "ls") == "no layouts\n"
    made = layouts.create(open_store(booted), "Desk", None, "d1")
    text = run(booted, "ls")
    assert text.startswith(f"*{made['id']}  Desk  rev 1  0 panels  0 groups  updated ")
    assert json.loads(run(booted, "ls", json=True))["layouts"][0]["name"] == "Desk"
    assert json.loads(run(booted, "show", id=made["id"])) == made
    with pytest.raises(NotFound):
        run(booted, "show", id="x-deadbeef")
    registered = booted.points.get("core.cli", "xr")
    assert registered.target == "orberad_xr.cli:Command"
    assert open_store(booted).path == booted.paths.plugin_state_dir / "xr" / "web-xr.json"


def cli(booted, **given):
    out = io.StringIO()
    args = Namespace(booted=booted, **given)
    assert Command.run(args, out) == 0
    return out.getvalue()


def parsed(*argv):
    parser = argparse.ArgumentParser()
    Command.configure(parser)
    return vars(parser.parse_args(list(argv)))


@pytest.fixture
def booted(tmp_path):
    return plugins.boot_with(TREE, home=tmp_path / "orberad-home")


def call(booted, *argv, as_json=False):
    return cli(booted, json=as_json, **parsed(*argv))


def root_of(booted):
    return booted.paths.plugin_state_dir / "xr"


def assert_no_control(text):
    bad = [c for c in text if c != "\n" and (ord(c) < 32 or 127 <= ord(c) < 160)]
    assert not bad and "\u202e" not in text, (bad, text)


def test_rooms_and_room(booted):
    assert call(booted, "rooms") == "no rooms\n"
    assert json.loads(call(booted, "rooms", as_json=True))["rooms"] == []
    js = open_store(booted)
    stamp = "2030-01-05T10:00:00Z"
    made = rooms.room_create(js, "Room A", "dev1")
    saved = rooms.room_save(
        js,
        made["id"],
        {
            "expect_rev": 1,
            "calib": calib(),
            "aligned": {
                "at": stamp,
                "strategy": "calib",
                "residual_cm": 1.5,
                "floor_dy_cm": 0.5,
                "device": "dev1",
            },
            "anchors": [
                {
                    "id": "a-000001",
                    "handle": "madehandle-1234",
                    "pos": [0, 0, 0],
                    "rot": [0, 0, 0, 1],
                    "created": stamp,
                }
            ],
        },
        "dev1",
    )
    other = rooms.room_create(js, "Room B", "dev2")
    rooms.room_select(js, "travel", "dev2")
    lines = call(booted, "rooms").strip().splitlines()
    assert lines[0] == (
        f"*{made['id']}  Room A  rev 2  0 objects  calib {len(calib()['points'])} pts  "
        f"aligned 1.5 cm calib {stamp}"
    )
    assert lines[1].startswith(f"{other['id']}  Room B  rev 1  0 objects")
    assert lines[1].endswith("never aligned") and lines[2] == "travel: dev2"
    got = json.loads(call(booted, "rooms", as_json=True))
    assert [r["id"] for r in got["rooms"]] == [made["id"], other["id"]]
    assert got["rooms"][0]["active"] is True and got["travel"] == ["dev2"]
    masked = json.loads(call(booted, "room", made["id"]))
    assert masked["anchors"][0]["handle"] == "…1234"
    assert masked == {**saved, "anchors": [{**saved["anchors"][0], "handle": "…1234"}]}
    assert json.loads(call(booted, "room", made["id"], as_json=True)) == saved
    with pytest.raises(NotFound):
        call(booted, "room", "r-5ca1ab1e")


def test_probes_text_json_and_limit(booted):
    assert call(booted, "probes") == "no probe reports\n"
    assert json.loads(call(booted, "probes", as_json=True)) == []
    first = probes.add_probe(root_of(booted), report(1), "device-1")
    second = probes.add_probe(
        root_of(booted),
        {"vr": True, "note": "second", "log": [f"log line {i}" for i in range(30)]},
        "device-2",
    )
    out = call(booted, "probes")
    for word in (
        "ts:",
        "device:",
        "MadeBrowser/1",
        "alpha-blend",
        "example-touch",
        "fps: 72.5",
        "p95: 14.25",
        "mic: granted",
        "made 1",
        "second",
        "log (newest report, last 20 lines):",
        "log line 29",
        "log line 10",
    ):
        assert word in out, word
    assert "log line 9\n" not in out and out.index("made 1") < out.index("second")
    one = call(booted, "probes", "-n", "1")
    assert "second" in one and "made 1" not in one
    assert json.loads(call(booted, "probes", as_json=True)) == [first, second]
    assert json.loads(call(booted, "probes", "-n", "1", as_json=True)) == [second]


def test_probes_print_the_rooms_block_lines_and_probe_answers(booted):
    probes.add_probe(
        root_of(booted),
        {
            "rooms": rooms_block(),
            "grab": "grab jitter right rms 0.5 mm",
            "tip": "room tip right src ray",
            "vis": "session visible changes 2",
            "camera": {"label": "colour"},
        },
        "dev1",
    )
    out = call(booted, "probes")
    for word in (
        "rooms:",
        "createAnchor=yes",
        "trackedAnchors=no",
        "tried failures:",
        "absent",
        "stage:",
        "strategy calib",
        "residual 1.5 cm",
        "drift:",
        "cube",
        "0.5 cm",
        "browser",
        "  grab: grab jitter right rms 0.5 mm",
        "  tip: room tip right src ray",
        "  vis: session visible changes 2",
        '  camera: {"label": "colour"}',
    ):
        assert word in out, word


def test_movesets_list_and_one_as_json(booted):
    assert call(booted, "movesets") == "no movesets\n"
    made = moveset(
        frames=[[33 if i else 0, 5] + [0] * 29 for i in range(6)],
        dur=165,
        marks=[[10, "flick"]],
        meta={"aim": "gravity"},
    )
    probes.add_probe(root_of(booted), {"movesets": [made]}, "dev1")
    out = call(booted, "movesets")
    for word in ("made01", "one slow wave", "0.2 s", "6 rows", "1 marks", "aim gravity"):
        assert word in out, word
    assert json.loads(call(booted, "movesets", as_json=True))[0]["n"] == 6
    found = json.loads(call(booted, "moveset", "one slow wave", as_json=True))
    assert found["enc"] == "abs" and found["fields"][:2] == ["t", "hx"]
    assert found["frames"][5][:2] == [165, 30]
    raw = json.loads(call(booted, "moveset", "made01", "--raw"))
    assert raw["frames"][5][:2] == [33, 5]
    with pytest.raises(NotFound):
        call(booted, "moveset", "nope")
    assert "movesets: one slow wave (0.2 s, made01)" in call(booted, "probes")


def test_shots_list_and_write_the_image_only_with_o(booted, tmp_path, monkeypatch):
    assert call(booted, "shots") == "no screenshots\n"
    shots._SHOT_RATE.clear()
    shots.add_shot(
        root_of(booted),
        {
            "id": "s3made",
            "name": "window view",
            "image": base64.b64encode(jpeg()).decode(),
            "meta": {"aim": "gravity"},
        },
        "dev1",
    )
    out = call(booted, "shots")
    for word in ("s3made", "window view", "64x48", "aim gravity"):
        assert word in out, word
    assert json.loads(call(booted, "shots", as_json=True))[0]["bytes"] == len(jpeg())
    here = tmp_path / "cwd"
    here.mkdir()
    monkeypatch.chdir(here)
    shown = json.loads(call(booted, "shot", "last"))
    assert shown["meta"]["aim"] == "gravity" and shown["path"].endswith("s3made.jpg")
    assert list(here.iterdir()) == []
    dest = tmp_path / "x.jpg"
    assert call(booted, "shot", "window view", "-o", str(dest)) == f"{dest}\n"
    assert dest.read_bytes() == jpeg() and dest.stat().st_mode & 0o777 == 0o600
    call(booted, "shot", "last", "--out", str(here / "y.jpg"))
    assert [p.name for p in here.iterdir()] == ["y.jpg"]
    with pytest.raises(NotFound):
        call(booted, "shot", "nope")
    with pytest.raises(OrberadError):
        call(booted, "shot", "last", "-o", str(tmp_path / "no" / "such" / "x.jpg"))


def test_no_control_character_reaches_the_terminal(booted):
    nasty = "a\x1b]0;evil\x07\x9b31m\u202eb\r\n"
    root = root_of(booted)
    root.mkdir(parents=True, exist_ok=True)
    # a file as another program might leave it: nothing in it has been cleaned
    row = {
        "ts": nasty,
        "device": nasty,
        "ua": nasty,
        "note": nasty,
        "bind": nasty,
        "movesets": [{"name": nasty, "id": nasty, "dur": "x"}],
        "movesets_rejected": nasty,
        "crash": {"message": nasty, "stack": nasty},
        "rooms": {"requested": [nasty], "api": {nasty: True}, "drift": [{"kind": nasty}]},
        "probe-x": {"label": nasty},
        "log": [nasty],
    }
    (root / probes.PROBES).write_text(json.dumps(row) + "\n")
    text = call(booted, "probes")
    assert_no_control(text)
    assert_no_control(call(booted, "probes", as_json=True))
    assert json.loads(call(booted, "probes", as_json=True)) == [row]
    shots._SHOT_RATE.clear()
    shots.add_shot(root, {"id": "ctl1made", "image": base64.b64encode(jpeg()).decode()}, "\x1b\x9b")
    probes.add_probe(root, {"movesets": [moveset()]}, "\x1b\x9b")
    for argv in (("shots",), ("shot", "last"), ("movesets",), ("moveset", "made01")):
        assert_no_control(call(booted, *argv))


def test_broken_and_foreign_state_does_not_stop_a_command(booted):
    root = root_of(booted)
    root.mkdir(parents=True, exist_ok=True)
    (root / "web-xr.json").write_text(
        json.dumps(
            {
                "v": 1,
                "rev": 1,
                "layouts": {},
                "order": [],
                "active": {},
                "rooms": {"r-000000a7": {"calib": {"points": 5}, "anchors": 5, "objects": 5}},
                "room_order": [{}, "r-000000a7"],
                "room_active": 7,
            }
        )
    )
    (root / probes.PROBES).write_text('[1]\n{"movesets": 5, "log": 5, "rooms": {"tried": 5}}\n')
    for d in (movesets.movesets_dir(root), shots.shots_dir(root)):
        d.mkdir(exist_ok=True)
        (d / "bad.json").write_text("{")
        (d / "odd.json").write_text(json.dumps({"id": "odd"}))
    for argv in (
        ("ls",),
        ("rooms",),
        ("room", "r-000000a7"),
        ("probes",),
        ("movesets",),
        ("shots",),
    ):
        assert call(booted, *argv)
    (root / "web-xr.json").write_text("{")
    assert call(booted, "rooms") == "no rooms\n"


def test_the_keep_setting_bounds_what_is_listed_by_default(booted):
    assert settings.keep({"shots_keep": 0}, "shots_keep") == 1
    assert settings.keep({"shots_keep": 10**9}, "shots_keep") == settings.MAX_KEEP
    for wrong in ("5", True, None, 2.5):
        assert settings.keep({"probes_keep": wrong}, "probes_keep") == 20
