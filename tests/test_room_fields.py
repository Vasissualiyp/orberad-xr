"""The fields of a saved room: what is rounded, what is cleaned and what is refused."""

import pytest

from orberad_xr import layouts, roomfields, rooms, tuning
from orberad_xr.store import LIMITS, XrError
from roomdata import (
    STAMP,
    aligned,
    anchor,
    calib,
    fingerprint,
    manual,
    obj,
    preset,
    sample,
    test_row,
)


def refused(body, message=None):
    with pytest.raises(XrError) as ei:
        rooms.norm_room_fields(body)
    assert ei.value.status == 400, body
    if message is not None:
        assert str(ei.value) == message, (body, str(ei.value))


def two_points(a, b, **over):
    return {"points": [a, b], "created": STAMP, **over}


A = {"label": "a", "pos": [0, 0, 0]}
B = {"label": "b", "pos": [1, 0, 0]}

BAD_ROOM_FIELDS = [
    [],
    {"name": 5},
    {"name": ""},
    {"name": "   "},
    {"name": "x" * 41},
    {"name": "a\nb"},
    {"name": "a\x7fb"},
    {"layout": 5},
    {"layout": "bad"},
    {"layout": "x-1234567"},
    {"pin": []},
    {"pin": {}},
    {"pin": {"chats": True}},
    {"pin": {"chats": 1, "groups": False}},
    {"pin": {"chats": True, "groups": False, "x": 1}},
    {"calib": "x"},
    {"calib": {"points": [], "created": STAMP}},
    {"calib": {"points": calib()["points"]}},
    {"calib": {"points": calib(1)["points"], "created": STAMP}},
    # 13 points
    {
        "calib": {
            "points": calib()["points"]
            + [{"label": f"x{i}", "pos": [5 + i, 5, 5]} for i in range(10)],
            "created": STAMP,
        }
    },
    {"calib": two_points({"label": 1, "pos": [0, 0, 0]}, B)},
    {"calib": two_points({"label": "a", "pos": [0, 0]}, B)},
    {"calib": two_points({"label": "a", "pos": [0, 0, True]}, B)},
    {"calib": {"points": [A, B], "created": "bad"}},
    {"calib": two_points(A, {"label": "b", "pos": [0.1, 0, 0]})},
    {"calib": two_points(A, {**B, "x": 1})},
    {"aligned": []},
    {"aligned": {k: v for k, v in aligned().items() if k != "at"}},
    {"aligned": aligned(at="yesterday")},
    {"aligned": aligned(strategy="bogus")},
    {"aligned": aligned(residual_cm=-1)},
    {"aligned": aligned(residual_cm=1001)},
    {"aligned": aligned(residual_cm=True)},
    {"aligned": aligned(residual_cm="1")},
    {"aligned": aligned(floor_dy_cm=1001)},
    {"aligned": aligned(floor_dy_cm=-1001)},
    {"aligned": aligned(device="123456789")},
    {"aligned": aligned(device=5)},
    {"aligned": aligned(device="a\nb")},
    {"aligned": aligned(x=1)},
    {"anchors": {}},
    {"anchors": [anchor(id=f"a-{i:06x}") for i in range(17)]},
    {"anchors": [anchor(id="a-xyz")]},
    {"anchors": [anchor(), anchor()]},
    {"anchors": [anchor(handle="bad handle")]},
    {"anchors": [anchor(handle="h" * 65)]},
    {"anchors": [anchor(handle=5)]},
    {"anchors": [anchor(pos=[0, 0])]},
    {"anchors": [anchor(rot=[0, 0, 0, 0])]},
    {"anchors": [anchor(created="bad")]},
    {"anchors": [anchor(extra=1)]},
    {"fingerprint": []},
    {"fingerprint": {"floor_y": 0, "stage": None}},
    {"fingerprint": {**fingerprint(), "floor_y": "x"}},
    {"fingerprint": {**fingerprint(), "floor_y": 1e9}},
    {"fingerprint": {**fingerprint(), "stage": "x"}},
    {"fingerprint": {**fingerprint(), "stage": {"pos": [0, 0], "rot": [0, 0, 0, 1]}}},
    {"fingerprint": {**fingerprint(), "stage": {"pos": [0, 0, 0], "rot": [0, 0, 0, 0]}}},
    *(
        {"fingerprint": {**fingerprint(), "bounds": bounds}}
        for bounds in (
            {"area": -1, "perim": 1, "n": 4},
            {"area": 10001, "perim": 1, "n": 4},
            {"area": 1, "perim": -1, "n": 4},
            {"area": 1, "perim": 1001, "n": 4},
            {"area": 1, "perim": 1, "n": True},
            {"area": 1, "perim": 1, "n": 257},
            {"area": 1, "perim": 1, "n": 1.5},
            {"area": 1, "perim": 1, "n": 4, "x": 1},
        )
    ),
    {"objects": {}},
    {"objects": [obj(id=f"o-{i:06x}", n=i + 1) for i in range(49)]},
    {"objects": [obj(id="o-xyz")]},
    {"objects": [obj(), obj(n=2)]},
    {"objects": [obj(kind="sphere")]},
    {"objects": [obj(n=0)]},
    {"objects": [obj(n=100)]},
    {"objects": [obj(n=True)]},
    {"objects": [obj(), obj(id="o-000001")]},
    {"objects": [obj(created="bad")]},
    {"objects": [obj(label="x" * 41)]},
    {"objects": [obj(label=5)]},
    {"objects": [obj(label="a\x07b")]},
    {"objects": [obj(ref=1)]},
    {"objects": [obj(extra=1)]},
    {"objects": [obj(pos=[0, 0, 51])]},
    {"objects": [obj(rot=[0, 0, 0, 0])]},
    {"tests": {}},
    {"tests": [test_row() for _ in range(11)]},
    {"tests": [test_row(at="bad")]},
    {"tests": [test_row(restart="reboot")]},
    {"tests": [test_row(strategy="guess")]},
    {"tests": [test_row(residual_cm="1")]},
    {"tests": [test_row(rows=[{"id": f"o-{i:06x}", "cm": 1, "deg": 1} for i in range(49)])]},
    {"tests": [test_row(rows=["x"])]},
    *(
        {"tests": [test_row(rows=[row])]}
        for row in (
            {"id": "bad", "cm": 1, "deg": 1},
            {"id": "o-0000a1", "cm": -1, "deg": 1},
            {"id": "o-0000a1", "cm": 10001, "deg": 1},
            {"id": "o-0000a1", "cm": 1, "deg": -1},
            {"id": "o-0000a1", "cm": 1, "deg": 181},
            {"id": "o-0000a1", "cm": 1, "deg": 1, "x": 1},
        )
    ),
    {"tests": [test_row(extra=1)]},
    {"zzz": 1},
    {"id": "r-00000000"},
    {"rev": 2},
    {"created": STAMP},
    {"updated": STAMP},
    {"updated_by": "d"},
    {"last_used": STAMP},
]


@pytest.mark.parametrize("body", BAD_ROOM_FIELDS)
def test_bad_values_are_refused(body):
    refused(body)


@pytest.mark.parametrize(
    "body",
    [
        {"objects": [obj(kind="plant", ext={"tag": "t1"})]},
        {"objects": [obj(kind="plant")]},
        {"objects": [obj(ext={"tag": "t1"})]},
    ],
)
def test_an_object_of_a_kind_nobody_registered_or_with_ext_is_refused(body):
    refused(body, "bad objects")


def test_named_points_are_cleaned_unique_and_flagged():
    points = [
        {"label": "Mark\nA", "pos": [0.0, 0.8, 0.0], "use": True},
        {"label": "mark B", "pos": [2.0, 1.1, 0.0], "use": True},
        {"label": "Mark b", "pos": [1.0, 0.0, -1.5], "use": True},
        {"label": "x" * 60, "pos": [3.0, 1.0, 1.0], "use": False},
        # 5 cm from a reference point: fine (not a frame point)
        {"label": "Sample", "pos": [3.05, 1.0, 1.0], "use": False},
    ]
    out = rooms.norm_room_fields({"calib": {"points": points, "created": STAMP}})["calib"]["points"]
    assert [p["label"] for p in out] == ["MarkA", "mark B", "Mark b 2", "x" * 40, "Sample"]
    assert [p["use"] for p in out] == [True, True, True, False, False]
    # rooms without flags stay as they were: every point counts, no flag written
    assert rooms.norm_room_fields({"calib": calib()})["calib"] == calib()
    # fewer than two frame points, 13 points, or a flag that is no bool
    for bad in (
        [{**points[0]}, {**points[3]}],
        [{"label": f"p{i}", "pos": [i, 0, 0], "use": i < 2} for i in range(13)],
        [{**points[0], "use": "yes"}, points[1]],
    ):
        refused({"calib": {"points": bad, "created": STAMP}})
    # missing flags next to given ones count as frame points
    mixed = [
        {**A, "use": True},
        B,
        {"label": "c", "pos": [0, 0, 1]},
        {"label": "d", "pos": [2, 0, 2]},
    ]
    got = rooms.norm_room_fields({"calib": {"points": mixed, "created": STAMP}})["calib"]["points"]
    assert [p["use"] for p in got] == [True] * 4


def test_at_most_eight_frame_points():
    assert roomfields.CALIB_USE_MAX == 8
    ten = [{"label": f"p{i}", "pos": [i * 0.5, 0, (i % 2) * 0.5]} for i in range(10)]
    for points in (ten, [{**p, "use": True} for p in ten]):
        got = rooms.norm_room_fields({"calib": {"points": points, "created": STAMP}})
        assert [p.get("use", True) for p in got["calib"]["points"]] == [True] * 8 + [False] * 2


def test_aligned_optional_keys_are_stored_only_when_given():
    base = aligned()
    norm = roomfields._norm_room_aligned
    assert norm(base) == base
    assert norm({**base, "approx": True}) == {**base, "approx": True}
    assert norm({**base, "approx": False}) == base
    for bad in (1, "yes", None, 0):
        with pytest.raises(XrError):
            norm({**base, "approx": bad})
    assert norm({**base, "preset": "p2"}) == {**base, "preset": "p2"}
    assert norm({**base, "preset": None}) == base
    assert norm({**base, "approx": True, "preset": "p1"}) == {
        **base,
        "approx": True,
        "preset": "p1",
    }
    assert norm({**base, "tilt": [1.20004, -0.6]}) == {**base, "tilt": [1.2, -0.6]}
    assert norm({**base, "tilt": None}) == base
    assert norm({**base, "approx": True, "tilt": [0.5, 0]}) == {
        **base,
        "approx": True,
        "tilt": [0.5, 0],
    }
    for bad in ([1], [1, 2, 3], ["1", 0], [4, 4], [True, 0], "1,0", {"x": 1}, [float("nan"), 0]):
        with pytest.raises(XrError):
            norm({**base, "tilt": bad})
    with pytest.raises(XrError):
        norm({**base, "extra": True})
    assert rooms.norm_room_fields({"aligned": aligned(preset="p1")})["aligned"]["preset"] == "p1"
    refused({"aligned": aligned(preset="nope")}, "bad aligned")


BAD_MANUALS = [
    [],
    "x",
    {},
    *({k: v for k, v in manual().items() if k != gone} for gone in ("pos", "yaw", "at", "device")),
    manual(x=1),
    manual(pos=[0, 0]),
    manual(pos=[0, 0, 51]),
    manual(pos=[0, 0, True]),
    manual(yaw="0.3"),
    manual(yaw=True),
    manual(yaw=3.1417),
    manual(yaw=-3.1417),
    manual(at="yesterday"),
    manual(device="123456789"),
    manual(device=5),
    manual(device="a\nb"),
]


@pytest.mark.parametrize("value", BAD_MANUALS)
def test_a_bad_hand_offset_is_refused(value):
    refused({"manual": value}, "bad manual")


def test_the_hand_offset_is_rounded_and_may_be_null():
    got = roomfields._norm_room_manual(manual(pos=[2.34567, 0, -0.00001], yaw=0.987654321))
    assert got["pos"] == [2.3457, 0.0, 0.0] and got["yaw"] == 0.98765
    for yaw in (3.1416, -3.1416, 0, 0.000001):
        assert abs(roomfields._norm_room_manual(manual(yaw=yaw))["yaw"]) <= 3.1416
    assert roomfields._norm_room_manual(None) is None
    assert "manual" in roomfields.STRATEGIES and "manual" in rooms.ROOM_KEYS


PINS = [
    {"chats": True, "groups": False, "set": False},
    {"chats": True, "groups": False, "set": 1},
    {"chats": True, "groups": False, "ui": 1},
    {"chats": True, "groups": False, "ui": None},
    {"chats": True, "groups": False, "x": 1},
    {},
    {"chats": True},
]


@pytest.mark.parametrize("pin", PINS)
def test_a_bad_pin_is_refused(pin):
    refused({"pin": pin}, "bad pin")


def test_pin_keeps_only_the_keys_it_was_given():
    for pin in (
        {"chats": True, "groups": False},
        {"chats": True, "groups": False, "ui": True, "set": True},
        {"chats": False, "groups": True, "ui": False, "set": True},
    ):
        assert rooms.norm_room_fields({"pin": pin}) == {"pin": pin}


HERE = {"pos": [0, 0, 0], "rot": [0, 0, 0, 1]}


@pytest.mark.parametrize(
    ("places", "message"),
    [
        ([], "bad places"),
        ("x", "bad places"),
        ({f"k{i}": HERE for i in range(17)}, "bad places"),
        ({"Menu": HERE}, "bad place kind"),
        ({"-menu": HERE}, "bad place kind"),
        ({"a" * 33: HERE}, "bad place kind"),
        ({"menu": {"pos": [0, 0, 0]}}, "bad place"),
        ({"menu": {**HERE, "pos": [0, 0]}}, "bad place"),
        ({"menu": {**HERE, "pos": [51, 0, 0]}}, "bad place"),
        ({"menu": {**HERE, "pos": [0, 0, True]}}, "bad place"),
        ({"menu": {**HERE, "rot": [0, 0, 0, 0]}}, "bad place"),
        ({"menu": {**HERE, "rot": [0, 0, 0, 0.8]}}, "bad place"),
        ({"menu": {**HERE, "rot": [0, 0, 0, 1.2]}}, "bad place"),
        ({"menu": {**HERE, "w": 0.05}}, "bad place"),
        ({"menu": {**HERE, "w": 4.1}}, "bad place"),
        ({"menu": {**HERE, "x": 1}}, "bad place"),
    ],
)
def test_bad_panel_places_are_refused(places, message):
    refused({"places": places}, message)


@pytest.mark.parametrize(
    ("body", "message"),
    [
        # at most 3 beside the default
        ({"presets": [preset(f"p{i}", f"Set {i}") for i in range(1, 5)]}, "bad presets"),
        ({"presets": [preset(), preset()]}, "bad presets"),  # repeated id
        ({"presets": [preset(), preset("p2", "near SET")]}, "bad presets"),  # repeated name
        ({"presets": [preset(name="Default")]}, "bad presets"),  # the default's name
        ({"presets": [preset(name="")]}, "bad presets"),
        ({"presets": [preset("x1")]}, "bad presets"),  # id grammar
        (
            {"presets": [preset(points=[{"label": f"n{i}", "pos": [i, 0, 0]} for i in range(9)])]},
            "bad presets",
        ),  # at most 8 points
        ({"presets": [preset(n=1)]}, "bad presets"),  # at least 2
        (
            {"presets": [preset(points=[A, {"label": "b", "pos": [0.1, 0, 0]}])]},
            "bad presets",
        ),  # frame points 0.2 m apart
        ({"presets": [preset(extra=1)]}, "bad presets"),
        ({"presets": "p1"}, "bad presets"),
        ({"preset": 5}, "bad preset"),
        ({"preset": "default"}, "bad preset"),
    ],
)
def test_bad_presets_are_refused(body, message):
    refused(body, message)


@pytest.mark.parametrize(
    "learn",
    [
        {"default": {"2": {"s": [sample()] * 6}}},  # more than five
        {"default": {"1": {"s": [sample()]}}},  # points 0 and 1 are the pair
        {"default": {"2": {"s": [sample(d=[3.0, 0, 0])]}}},  # over 2 m
        {"default": {"2": {"s": [sample(d=[float("nan"), 0, 0])]}}},
        {"default": {"2": {"s": [sample(d=[True, 0, 0])]}}},
        {"default": {"2": {"s": [sample(pair=[0, 9])]}}},
        {"default": {"2": {"s": [sample(at="yesterday")]}}},
        {"default": {"2": {"s": [sample()], "x": 1}}},
        {"nonsense": {"2": {"s": [sample()]}}},
        {"default": {"2": {"s": [sample(extra=1)]}}},
        [],
    ],
)
def test_bad_learned_offsets_are_refused(learn):
    refused({"learn": learn}, "bad learn")


def test_nothing_learned_is_none():
    for value in (None, {}, {"default": {}}, {"default": {"2": {"s": []}}}):
        assert roomfields._norm_room_learn(value) is None


def test_the_limits_and_the_tuning_ranges_of_rooms():
    assert LIMITS["room_bytes"] == 32768
    assert tuning.TUNING["room.goodCm"] == (1, 30) and tuning.TUNING["room.okCm"] == (2, 60)


def test_a_place_may_be_in_a_room():
    rid = "r-0a1b2c3d"
    assert layouts.norm_place({"pos": [0, 1, -2], "space": {"room": rid}})["space"] == {"room": rid}
    for space in (
        {"room": "x"},
        {"room": "r-1234567"},
        {"room": 5},
        {"room": rid, "anchor": "a"},
        {"other": rid},
    ):
        with pytest.raises(XrError) as ei:
            layouts.norm_place({"pos": [0, 0, 0], "space": space})
        assert ei.value.status == 400, space
