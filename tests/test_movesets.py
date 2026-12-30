"""The movement recorder's movesets: stored apart from the report, checked, pruned."""

import json
import os
import re
import stat
from pathlib import Path

import pytest

from orberad_xr import movesets, probes
from orberad_xr.store import LIMITS, XrError
from probedata import moveset, rows

STATIC = Path(movesets.__file__).resolve().parent / "static"


def add(root, report, device="d1", **more):
    return probes.add_probe(root, report, device, **more)


def test_movesets_are_stored_apart_and_the_probe_row_keeps_a_summary(tmp_path):
    row = add(tmp_path, {"note": "n", "movesets": [moveset()]}, "phone-7a-spare")
    assert row["movesets"] == [
        {"id": "made01", "name": "one slow wave", "dur": 1000, "n": 5, "marks": 0}
    ]
    assert "movesets_rejected" not in row and "frames" not in json.dumps(row)
    f = movesets.movesets_dir(tmp_path) / "made01.json"
    assert stat.S_IMODE(f.stat().st_mode) == 0o600
    listed = movesets.movesets(tmp_path)[-1]
    assert listed["name"] == "one slow wave" and listed["n"] == 5 and listed["device"] == "phone-7a"
    dec = movesets.moveset(tmp_path, "one slow wave")
    assert dec["enc"] == "abs" and len(dec["frames"]) == 5
    assert [r[0] for r in dec["frames"]] == [0, 33, 66, 99, 132]  # cumulative sums
    assert movesets.moveset(tmp_path, "made01", raw=True)["frames"] == rows()
    assert movesets.moveset(tmp_path, "nope") is None


def test_movesets_do_not_count_against_the_probe_size_limit(tmp_path):
    big = moveset(frames=rows(3000))
    assert add(tmp_path, {"movesets": [big]})["movesets"][0]["n"] == 3000
    with pytest.raises(XrError):
        add(tmp_path, {"junk": "y" * 33000, "movesets": [moveset()]})


def test_bad_movesets_are_rejected_and_counted_but_the_report_is_kept(tmp_path):
    bad = [
        moveset(enc="abs"),
        moveset(id="X!"),
        moveset(id=5),
        moveset(id="made01\n"),
        moveset(id="../made"),
        moveset(frames=[[0] * 30] * 3),
        moveset(frames=rows(1)),
        moveset(dur=-1),
        moveset(dur=float("nan")),
        moveset(rate=0),
        moveset(rate=float("inf")),
        moveset(frames=[[0] * 30 + [1.5]] * 3),
        moveset(frames=[[True] * 31] * 3),
        moveset(frames=rows(3701)),
        "x",
        moveset(t0="now"),
        moveset(frames=[[10**10] + [0] * 30] * 3),
    ]
    for b in bad:
        row = add(tmp_path, {"note": "kept", "movesets": [b]})
        assert row["note"] == "kept" and "movesets" not in row and row["movesets_rejected"] == 1, b
    row = add(tmp_path, {"movesets": [moveset(id=f"ok{i:03d}") for i in range(6)]})
    assert len(row["movesets"]) == 4 and row["movesets_rejected"] == 2  # four a report
    row = add(tmp_path, {"movesets": [moveset(), "x", moveset(id="made02", name="slow circle")]})
    assert [m["id"] for m in row["movesets"]] == ["made01", "made02"]
    assert row["movesets_rejected"] == 1
    assert add(tmp_path, {"movesets": "x"}).get("movesets") is None


def test_the_size_cap_names_are_cleaned_and_a_resend_overwrites_one_file(tmp_path):
    huge = moveset(frames=[[123456789] * movesets.MOVESET_NF for _ in range(2500)])
    assert add(tmp_path, {"movesets": [huge]})["movesets_rejected"] == 1
    row = add(tmp_path, {"movesets": [moveset(name="  p\x00q \n r " + "z" * 80)]})
    name = row["movesets"][0]["name"]
    assert name.startswith("p q r z") and len(name) <= LIMITS["moveset_name"] and "\x00" not in name
    row = add(tmp_path, {"movesets": [moveset(name="\x02\x03")]})
    assert row["movesets"][0]["name"] == "moveset"
    add(tmp_path, {"movesets": [moveset(name="quick wave")]})
    assert [m["name"] for m in movesets.movesets(tmp_path) if m["id"] == "made01"] == ["quick wave"]


def put(tmp_path, i, **more):
    add(tmp_path, {"movesets": [moveset(id=f"id{i:04d}", name=f"s{i}")]}, **more)
    os.utime(movesets.movesets_dir(tmp_path) / f"id{i:04d}.json", (1000 + i, 1000 + i))


def test_only_the_newest_movesets_are_kept(tmp_path):
    keep = LIMITS["moveset_keep"]
    for i in range(keep + 3):
        put(tmp_path, i)
    names = [m["name"] for m in movesets.movesets(tmp_path, 100)]
    assert len(names) == keep == 30 and names[-1] == f"s{keep + 2}" and "s0" not in names
    put(tmp_path, 99, moveset_keep=2)
    assert [m["name"] for m in movesets.movesets(tmp_path, 100)] == [f"s{keep + 2}", "s99"]


def test_foreign_and_broken_files_are_neither_listed_nor_removed(tmp_path):
    d = movesets.movesets_dir(tmp_path)
    d.mkdir(parents=True)
    foreign = {
        "broken.json": "{not json",
        "deep0.json": "[" * 100_000,
        "other.json": json.dumps({"frames": [], "id": "not-its-name"}),
        "nodur.json": json.dumps(
            {"id": "nodur", "enc": "d1", "fields": movesets.MOVESET_FIELDS, "frames": rows()}
        ),
        "notes-of-mine.json": json.dumps({"a": 1}),
        "list.json": "[1]",
    }
    for name, text in foreign.items():
        (d / name).write_text(text)
        os.utime(d / name, (1, 1))
    (d / "dir0.json").mkdir()
    (d / "dead.json").symlink_to(d / "nowhere")
    (d / "link.json").symlink_to(d / "other.json")
    assert movesets.movesets(tmp_path) == [] and movesets.moveset(tmp_path, "nodur") is None
    put(tmp_path, 1, moveset_keep=1)
    put(tmp_path, 2, moveset_keep=1)
    assert [m["name"] for m in movesets.movesets(tmp_path)] == ["s2"]
    # nodur.json has this plugin's shape, so the limit may remove it; the others stay
    left = {p.name for p in d.iterdir()}
    assert left >= (set(foreign) - {"nodur.json"}) | {"dir0.json", "dead.json", "link.json"}


def test_moveset_fields_match_the_client_module():
    src = (STATIC / "input" / "rec.js").read_text()
    assert re.search(rf"export const NF = FIELDS\.length;\s*// {movesets.MOVESET_NF}\b", src)
    hand = re.search(r"const HAND = \[(.*?)\];", src, re.S).group(1)
    assert re.findall(r"'(\w+)'", hand) == [f[1:] for f in movesets.MOVESET_FIELDS[5:18]]


def test_markers_and_meta_are_cleaned_and_kept(tmp_path):
    meta = {
        "aim": "alyx",
        "aimLog": [[0, "alyx"], [500, "ray"], [600, "bogus"], ["x", "ray"]],
        "mode": "vr",
        "build": "0abc\x00d",
        "hands": {"left": "example-touch/x", "right": 5, "head": "no"},
    }
    marks = [
        [100, "  it   wobbled\x00 "],
        [200, ""],
        [-1, "neg"],
        ["a", "x"],
        [300, "x" * 100],
        "junk",
    ]
    row = add(tmp_path, {"movesets": [moveset(meta=meta, marks=marks)]})
    assert row["movesets"][0]["marks"] == 2
    m = movesets.moveset(tmp_path, "made01")
    assert m["meta"] == {
        "aim": "alyx",
        "aimLog": [[0, "alyx"], [500, "ray"]],
        "mode": "vr",
        "build": "0abcd",
        "hands": {"left": "example-touch/x", "right": "5"},
    }
    assert m["marks"] == [[100, "it wobbled"], [300, "x" * 40]]  # marks share the name's clean
    listed = movesets.movesets(tmp_path)[-1]
    assert listed["aim"] == "alyx" and listed["marks"] == 2
    row = add(tmp_path, {"movesets": [moveset(id="made02", meta="x", marks=7)]})
    assert row["movesets"][0]["marks"] == 0
    other = movesets.moveset(tmp_path, "made02")
    assert other["meta"] == {} and other["marks"] == []
