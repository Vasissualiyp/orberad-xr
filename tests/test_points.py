"""The server points other plugins add to: room kinds and session fields, with a made-up plugin."""

from __future__ import annotations

import time
from pathlib import Path

import pytest
from orberad.kernel.errors import PointError
from orberad.testing import plugins

from orberad_xr import points, rooms
from orberad_xr.roomobjects import _norm_room_objects
from orberad_xr.store import XrError
from roomdata import obj

TREE = Path(__file__).resolve().parents[1]
BASE = "/api/x/xr"

# a made-up plugin: plants (a checked `leaves` count) and at most two pots a room
KIT = """
import time

from orberad_xr.points import RoomKind, SessionField


def plant(ext):
    if ext.get("leaves") == "boom":
        raise RuntimeError("the kind broke")
    if ext.get("leaves") == "nonsense":
        return ["not an object"]
    if ext.get("leaves") == "slow":
        time.sleep(0.3)
        return {"leaves": 1}
    if type(ext.get("leaves")) is not int:
        raise ValueError("leaves is a count")
    return {"leaves": ext["leaves"]}


def two_pots(rows, by_kind):
    if len(rows) > 2:
        raise ValueError("two pots a room")
    for row in rows:
        ids = [p["id"] for p in by_kind.get("plant", [])]
        if row["ext"].get("holds") not in ids:
            row["ext"]["holds"] = None


class Plugin:
    id = owner = "plantkit"
    requires = ("xr",)

    def register(self, api):
        api.points.contribute("xr.room_kinds", RoomKind("plantkit", "plant", check_ext=plant))
        api.points.contribute(
            "xr.room_kinds", RoomKind("plantkit", "pot", max_bytes=64, check_room=two_pots)
        )
        api.points.contribute(
            "xr.session_fields",
            SessionField("plantkit", lambda ctx: {"watering": True, "ro": ctx.read_only}),
        )
"""


def plant(**over):
    return obj(**{"kind": "plant", "ext": {"leaves": 3}, **over})


@pytest.fixture
def home(tmp_path):
    return tmp_path / "orberad-home"


@pytest.fixture
def kit(tmp_path):
    return plugins.make_tree(tmp_path / "plantkit", "plantkit", body=KIT, requires={"xr": "*"})


def room(owner):
    made = owner.post(BASE + "/rooms", {"name": "Room A"}).json()
    return f"{BASE}/rooms/{made['id']}"


def test_a_room_kind_and_a_session_field_of_another_plugin(home, kit):
    with plugins.fixture_server([TREE, kit], home=home) as server:
        owner = server.session
        listing = owner.get(BASE + "/").json()
        assert listing["x"] == {"plantkit": {"watering": True, "ro": False}}
        url = room(owner)
        saved = owner.post(url, {"expect_rev": 1, "objects": [plant(ext={"leaves": 3, "x": 1})]})
        assert saved.status == 200
        assert saved.json()["objects"][0]["ext"] == {"leaves": 3}
        for ext in ({"leaves": "many"}, {"leaves": "boom"}, {"leaves": "nonsense"}, 7):
            reply = owner.post(url, {"expect_rev": 2, "objects": [plant(ext=ext)]})
            assert (reply.status, reply.json()["error"]) == (400, "bad objects"), ext
        start = time.monotonic()
        slow = owner.post(url, {"expect_rev": 2, "objects": [plant(ext={"leaves": "slow"})]})
        assert slow.status == 200 and time.monotonic() - start >= 0.3
        assert slow.json()["objects"][0]["ext"] == {"leaves": 1}


def test_the_objects_of_a_missing_plugin_survive_and_may_not_be_made_or_changed(home, kit):
    with plugins.fixture_server([TREE, kit], home=home) as server:
        url = room(server.session)
        rows = [plant(), obj(id="o-0000b2", n=2)]
        assert server.session.post(url, {"expect_rev": 1, "objects": rows}).status == 200
    with plugins.fixture_server(TREE, home=home) as server:
        owner = server.session
        listing = owner.get(BASE + "/").json()
        assert "x" not in listing
        kept, cube = listing["room"]["objects"]
        assert kept == plant()
        # unchanged with another object moved, and left out altogether: it stays as it was
        moved = {**cube, "pos": [1.0, 0.5, 0.75]}
        reply = owner.post(url, {"expect_rev": 2, "objects": [kept, moved]})
        assert reply.status == 200 and reply.json()["objects"] == [kept, moved]
        reply = owner.post(url, {"expect_rev": 3, "objects": []})
        assert reply.status == 200 and reply.json()["objects"] == [kept]
        reply = owner.post(url, {"expect_rev": 4, "name": "Room B"})
        assert reply.json()["objects"] == [kept]
        for bad in (
            [{**kept, "pos": [0, 0, 0]}],
            [{**kept, "ext": {"leaves": 4}}],
            [{**kept, "kind": "cube"}],
            [kept, plant(id="o-0000c3", n=3)],
            [obj(n=1)],  # takes the id of the kept object
        ):
            reply = owner.post(url, {"expect_rev": 5, "objects": bad})
            assert (reply.status, reply.json()["error"]) == (400, "bad objects"), bad
    with plugins.fixture_server([TREE, kit], home=home) as server:
        assert server.session.get(BASE + "/").json()["room"]["objects"] == [plant()]


def kinds(**over):
    return {"pot": points.RoomKind("plantkit", "pot", **over)}


def pot(n, **ext):
    return obj(id=f"o-0000d{n}", n=n, kind="pot", ext=ext)


def test_a_kind_looks_at_all_its_objects_and_may_only_change_their_ext():
    def one_colour(rows, by_kind):
        for row in rows:
            row["ext"]["colour"] = "red"
            row["pos"] = [9, 9, 9]

    out = _norm_room_objects([pot(1), pot(2)], kinds(check_room=one_colour))
    assert [o["ext"] for o in out] == [{"colour": "red"}] * 2
    assert out[0]["pos"] == pot(1)["pos"]


def test_the_ext_a_kind_changed_goes_back_to_the_object_with_that_id():
    def reorder(rows, by_kind):
        for row in rows:
            row["ext"]["mine"] = row["id"]
        rows.reverse()

    out = _norm_room_objects([pot(1), pot(2), pot(3)], kinds(check_room=reorder))
    assert [o["ext"]["mine"] for o in out] == [o["id"] for o in out]


@pytest.mark.parametrize(
    "change",
    [
        lambda rows: rows.pop(),
        lambda rows: rows.append(dict(rows[0], id="o-0000ff")),
        lambda rows: rows.append(dict(rows[0])),
        lambda rows: rows[0].update(id="o-0000ff"),
        lambda rows: rows[0].pop("id"),
    ],
    ids=["drops", "adds", "doubles", "renames", "no-id"],
)
def test_a_kind_that_answers_other_objects_refuses_the_save_and_is_logged(change, caplog):
    with pytest.raises(XrError) as caught:
        _norm_room_objects([pot(1), pot(2)], kinds(check_room=lambda rows, by_kind: change(rows)))
    assert (caught.value.status, str(caught.value)) == (400, "bad objects")
    assert "the pot objects of a room are refused" in caplog.text


@pytest.mark.parametrize(
    "over",
    [
        {"check_room": lambda rows, by_kind: rows[0].pop("ext")},
        {"check_room": lambda rows, by_kind: rows[0]["ext"].update(x=float("nan"))},
        {"check_room": lambda rows, by_kind: 1 / 0},
        {"check_ext": lambda ext: {"x": object()}},
        {"check_ext": lambda ext: None},
        {"check_ext": lambda ext: {"x": "a" * 100}, "max_bytes": 64},
    ],
)
def test_a_kind_that_answers_nonsense_refuses_the_save(over):
    with pytest.raises(XrError) as caught:
        _norm_room_objects([pot(1)], kinds(**over))
    assert (caught.value.status, str(caught.value)) == (400, "bad objects")


def test_an_absent_object_counts_against_the_limit_of_a_room():
    stored = [plant()]
    full = [obj(id=f"o-{i:06x}", n=i) for i in range(2, 50)]
    assert len(full) == 48
    with pytest.raises(XrError):
        rooms.norm_room_fields({"objects": full}, {}, stored)


@pytest.mark.parametrize(
    "item",
    [
        points.RoomKind("other", "plant"),
        points.RoomKind("me", "cube"),
        points.RoomKind("me", "Plant"),
        points.RoomKind("me", "plant", check_ext=5),
        points.RoomKind("me", "plant", max_bytes=0),
        points.RoomKind("me", "plant", max_bytes=10**6),
    ],
)
def test_a_bad_room_kind_is_refused_at_boot(item):
    with pytest.raises(PointError):
        points.check_kind(item, "me")


def test_a_bad_session_field_is_refused_at_boot():
    for item in (points.SessionField("other", dict), points.SessionField("me", 5)):
        with pytest.raises(PointError):
            points.check_field(item, "me")


def test_a_session_field_that_fails_is_left_out_and_the_others_stay(caplog):
    def broken(ctx):
        raise RuntimeError("no")

    def slow(ctx):
        time.sleep(0.2)
        return {"device": ctx.device}

    fields = {
        "broken": points.SessionField("broken", broken),
        "list": points.SessionField("list", lambda ctx: [1]),
        "big": points.SessionField("big", lambda ctx: {"x": "a" * 2000}),
        "nan": points.SessionField("nan", lambda ctx: {"x": float("nan")}),
        "slow": points.SessionField("slow", slow),
    }
    assert points.session_values(fields, "dddd0001", False) == {"slow": {"device": "dddd0001"}}
    assert "broken" in caplog.text
