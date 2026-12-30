"""Headset screenshots: the first bytes, the caps, the names on disk, the limits."""

import base64
import json
import os
import stat

import pytest

from orberad_xr import shots
from orberad_xr.store import LIMITS, XrError
from probedata import jpeg, png


@pytest.fixture(autouse=True)
def rate():
    shots._SHOT_RATE.clear()


def body(data=None, **over):
    found = {
        "id": "s1made",
        "name": "shelf photo",
        "image": base64.b64encode(data if data is not None else jpeg()).decode(),
        "fmt": "jpeg",
        "meta": {
            "aim": "alyx",
            "mode": "vr",
            "w": 64,
            "h": 48,
            "head": {"pos": [0, 1.5, 0], "yaw": 0.5},
            "panels": [{"id": "xr-menu", "kind": "menu"}],
            "passthrough": False,
        },
    }
    found.update(over)
    return found


def test_a_shot_is_stored_as_image_and_json_with_0600_and_listed(tmp_path):
    r = shots.add_shot(tmp_path, body(), "phone-7a-spare")
    assert r["ext"] == "jpg" and r["w"] == 64 and r["h"] == 48
    d = shots.shots_dir(tmp_path)
    for name in ("s1made.jpg", "s1made.json"):
        assert stat.S_IMODE((d / name).stat().st_mode) == 0o600
    assert (d / "s1made.jpg").read_bytes() == jpeg()
    row = shots.shots(tmp_path)[-1]
    assert row["name"] == "shelf photo" and row["aim"] == "alyx" and row["panels"] == 1
    assert row["device"] == "phone-7a"
    rec, path = shots.shot(tmp_path, "shelf photo")
    assert rec["meta"]["head"] == {"pos": [0.0, 1.5, 0.0], "yaw": 0.5} and path.name == "s1made.jpg"
    for ref in ("last", "s1made"):
        assert shots.shot(tmp_path, ref)[0]["id"] == "s1made"
    assert shots.shot(tmp_path, "nope") is None


def test_the_type_comes_from_the_first_bytes_and_a_resend_replaces_the_one_file(tmp_path):
    shots.add_shot(tmp_path, body(png(), id="s2made", fmt="jpeg"), "d1")
    assert shots.shot(tmp_path, "s2made")[1].suffix == ".png"
    shots.add_shot(tmp_path, body(jpeg(32, 32), id="s2made"), "d1")
    names = sorted(f.name for f in shots.shots_dir(tmp_path).glob("s2made.*"))
    assert names == ["s2made.jpg", "s2made.json"]


def test_a_body_without_an_image_renames_a_stored_shot(tmp_path):
    shots.add_shot(tmp_path, body(), "d1")
    shots.add_shot(tmp_path, {"id": "s1made", "name": "  the   window \x00 view "}, "d1")
    rec, path = shots.shot(tmp_path, "last")
    assert rec["name"] == "the window view" and path.read_bytes() == jpeg()
    with pytest.raises(XrError) as e:
        shots.add_shot(tmp_path, {"id": "s9none", "name": "x"}, "d1")
    assert e.value.status == 404


@pytest.mark.parametrize(
    ("given", "status"),
    [
        (body(id="X!"), 400),
        (body(id=5), 400),
        (body(id="../../x"), 400),
        (body(id="s1made\n"), 400),
        (body(b"not an image"), 400),
        (body(b"\xff\xd8\xff"), 400),
        (body(b"GIF89a" + b"\x00" * 30), 400),
        (body(jpeg(8, 8)), 400),
        (body(jpeg(5000, 100)), 400),
        (body(image="@@@"), 400),
        (body(image=5), 413),
        (body(jpeg(pad=LIMITS["shot_bytes"])), 413),
        (body(image="A" * (LIMITS["shot_b64"] + 1)), 413),
        ("x", 400),
    ],
)
def test_bad_shots_are_refused(tmp_path, given, status):
    with pytest.raises(XrError) as e:
        shots.add_shot(tmp_path, given, "d1")
    assert e.value.status == status
    assert shots.shots(tmp_path) == [] and not list(tmp_path.rglob("*.*p*g"))


def test_meta_is_whitelisted_and_bounded(tmp_path):
    meta = {
        "aim": "evil",
        "mode": "vr",
        "bogus": 1,
        "w": True,
        "fps": float("nan"),
        "ms": 12.5,
        "head": {"pos": ["x", 1, 2]},
        "panels": [{"id": "a" * 200, "kind": "chat"}] * 100,
        "build": "b" * 99,
        "hidden": ["xr-debug", 5],
    }
    shots.add_shot(tmp_path, body(meta=meta), "d1")
    m = shots.shot(tmp_path, "last")[0]["meta"]
    assert not {"aim", "bogus", "w", "head", "fps"} & set(m)
    assert m["ms"] == 12.5 and m["mode"] == "vr"
    assert len(m["panels"]) == 24 and len(m["panels"][0]["id"]) == 40
    assert len(m["build"]) == 16 and m["hidden"] == ["xr-debug"]


def put(tmp_path, i, keep=LIMITS["shot_keep"]):
    shots._SHOT_RATE.clear()
    shots.add_shot(tmp_path, body(id=f"keep{i:03d}", name=f"s{i}"), "d1", keep)
    for f in shots.shots_dir(tmp_path).glob(f"keep{i:03d}.*"):
        os.utime(f, (1000 + i, 1000 + i))


def test_only_the_newest_shots_are_kept(tmp_path):
    keep = LIMITS["shot_keep"]
    for i in range(keep + 3):
        put(tmp_path, i)
    ids = [r["id"] for r in shots.shots(tmp_path, 100)]
    assert len(ids) == keep == 30 and "keep000" not in ids and "keep032" in ids
    assert not list(shots.shots_dir(tmp_path).glob("keep000.*"))


def test_the_rate_is_limited_per_device(tmp_path):
    for i in range(LIMITS["shot_per_min"]):
        shots.add_shot(tmp_path, body(id=f"rate{i:03d}"), "dev-a")
    with pytest.raises(XrError) as e:
        shots.add_shot(tmp_path, body(id="rate999"), "dev-a")
    assert e.value.status == 429
    shots.add_shot(tmp_path, body(id="rate998"), "dev-b")  # another device has its own budget


def test_foreign_and_broken_files_are_neither_listed_nor_removed(tmp_path):
    d = shots.shots_dir(tmp_path)
    d.mkdir(parents=True)
    (d / "photo.jpg").write_bytes(jpeg())
    (d / "photo.json").write_text(json.dumps({"mine": True}))
    (d / "broken.json").write_text("{")
    (d / "wrong.json").write_text(
        json.dumps({"id": "wrong", "ext": "jpg", "w": "x", "h": 1, "bytes": 1, "name": "n"})
    )
    (d / "note.txt").write_text("x")
    (d / "dead.json").symlink_to(d / "nowhere")
    assert shots.shots(tmp_path) == [] and shots.shot(tmp_path, "last") is None
    with pytest.raises(XrError) as e:  # a foreign record is not renamed
        shots.add_shot(tmp_path, {"id": "photo", "name": "x"}, "d1")
    assert e.value.status == 404
    put(tmp_path, 1, keep=1)
    put(tmp_path, 2, keep=1)
    assert [r["id"] for r in shots.shots(tmp_path)] == ["keep002"]
    assert {"photo.jpg", "photo.json", "broken.json", "wrong.json", "note.txt", "dead.json"} <= {
        p.name for p in d.iterdir()
    }


def test_a_link_in_place_of_a_picture_is_not_given_out(tmp_path):
    shots.add_shot(tmp_path, body(), "d1")
    picture = shots.shots_dir(tmp_path) / "s1made.jpg"
    picture.unlink()
    picture.symlink_to(tmp_path / "other-file")
    (tmp_path / "other-file").write_text("private")
    assert shots.shot(tmp_path, "last") is None
