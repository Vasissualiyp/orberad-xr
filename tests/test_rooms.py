"""Rooms in the store and on their routes: create, save, select, delete and forget."""

import copy
import json
import time
from pathlib import Path

import pytest
from agentctl_core.kernel.store import JsonStore
from agentctl_core.testing import plugins
from agentctl_core.testing.web import pair

from actl_xr import layouts, points, rooms, routes, settings, store
from actl_xr.store import ROOM_ID_RE, XrError
from roomdata import (
    PLACE,
    aligned,
    anchor,
    calib,
    fingerprint,
    manual,
    obj,
    preset,
    sample,
    test_row,
    with_room,
)

TREE = Path(__file__).resolve().parents[1]
BASE = "/api/x/xr"
ROOM_STORE_KEYS = ("rooms", "room_order", "room_active", "room_forget")


@pytest.fixture
def js(tmp_path):
    return JsonStore(tmp_path / "state" / "web-xr.json")


def save(js, room, device="dev1", **fields):
    return rooms.room_save(js, room["id"], {"expect_rev": room["rev"], **fields}, device)


def stored(js, room):
    return store.load(js)["rooms"][room["id"]]


def fails(call, status, message):
    with pytest.raises(XrError) as ei:
        call()
    assert (ei.value.status, str(ei.value)) == (status, message)
    return ei.value


def test_no_room_keys_before_the_first_room(js):
    main = layouts.listing(js, "dev1", False)["layout"]
    layouts.save(js, main["id"], {"expect_rev": 1, "groups": {"g-a": PLACE}}, "dev1")
    assert not set(ROOM_STORE_KEYS) & set(store.load(js))
    raw = js.path.read_text()
    # a selection in a store without rooms writes nothing
    assert rooms.room_select(js, None, "dev1") is None
    assert rooms.room_select(js, "travel", "dev1") is None
    assert js.path.read_text() == raw
    assert rooms.rooms_listing(store.load(js), "dev1") is None
    assert rooms.listing_keys(js, "dev1") == {}
    assert "rooms" not in settings.listing(js, "dev1", False, {})


def test_create_select_travel_and_listing(js):
    layouts.listing(js, "dev1", False)
    first = with_room(js)
    assert ROOM_ID_RE.match(first["id"])
    assert first["name"] == "Room A" and first["rev"] == 1
    assert first["created"] == first["updated"] == first["last_used"]
    assert first["updated_by"] == "dev1"
    assert first["pin"] == {"chats": False, "groups": False}
    assert first["fingerprint"] == {"floor_y": None, "stage": None, "bounds": None}
    assert first["calib"] is None and first["aligned"] is None
    assert first["objects"] == [] and first["anchors"] == []
    assert store.load(js)["room_order"] == [first["id"]]
    assert store.load(js)["room_active"] == {"dev1": first["id"]}
    assert rooms.room_select(js, first["id"], "dev1") == {"room": first["id"], "travel": False}
    used = stored(js, first)["last_used"]

    time.sleep(1.05)  # the stamps have whole seconds
    second = rooms.room_create(js, "Room B", "dev2")
    assert store.load(js)["room_active"]["dev2"] == second["id"]
    rooms.room_select(js, second["id"], "dev1")
    assert stored(js, second)["last_used"] >= used
    assert stored(js, first)["last_used"] == used

    assert rooms.room_select(js, "travel", "dev1") == {"room": "travel", "travel": True}
    seen = rooms.rooms_listing(store.load(js), "dev1")
    assert seen["travel"] is True and seen["room"] is None
    assert [r["id"] for r in seen["rooms"]] == [first["id"], second["id"]]
    row = seen["rooms"][0]
    assert set(row) == {"id", "name", "rev", "last_used", "aligned", "objects", "calibrated"}
    assert row["objects"] == 0 and row["calibrated"] is False

    assert rooms.room_select(js, None, "dev1") == {"room": None, "travel": False}
    seen = rooms.rooms_listing(store.load(js), "dev1")
    assert seen["room"] is None and seen["travel"] is False
    # a device that never chose gets the room used last
    assert rooms.rooms_listing(store.load(js), "dev3")["room"]["id"] == second["id"]
    for ro in (False, True):
        got = settings.listing(js, "dev1", ro, {})
        assert got["room"] is None and got["travel"] is False and got["room_forget"] == []
        assert [r["id"] for r in got["rooms"]] == [first["id"], second["id"]]
    fails(lambda: rooms.room_select(js, "r-deadbeef", "dev1"), 404, "no such room")
    fails(lambda: rooms.room_select(js, "bad", "dev1"), 404, "no such room")


def test_at_most_twelve_rooms_with_names_of_their_own(js):
    with_room(js)
    fails(lambda: rooms.room_create(js, "room a", "dev1"), 400, "name taken")
    fails(lambda: rooms.room_create(js, None, "dev1"), 400, "bad name")
    for i in range(2, 13):
        rooms.room_create(js, f"Room {i}", "dev1")
    assert len(store.load(js)["rooms"]) == 12
    fails(lambda: rooms.room_create(js, "One more", "dev1"), 400, "at most 12 rooms")


def test_a_full_save_round_trip_and_a_stale_rev(js):
    lid = layouts.listing(js, "dev1", False)["layout"]["id"]
    room = with_room(js)
    saved = save(
        js,
        room,
        "device-9999",
        name="Room A2",
        layout=lid,
        pin={"chats": True, "groups": False},
        calib=calib(),
        aligned=aligned(),
        anchors=[anchor()],
        fingerprint=fingerprint(),
        objects=[obj()],
        tests=[test_row()],
    )
    assert saved["rev"] == 2 and saved["name"] == "Room A2" and saved["layout"] == lid
    assert saved["updated_by"] == "device-9"
    assert saved["calib"] == calib() and saved["aligned"] == aligned()
    assert saved["anchors"] == [anchor()]
    assert saved["fingerprint"]["stage"]["pos"] == [0.5, 0.0, -1.0]
    assert saved["tests"][0]["rows"][0] == {"id": "o-0000a1", "cm": 0.5, "deg": 0.25}
    assert "boxroom" not in saved
    saved = save(js, saved, objects=[obj(pos=[2.34567, 0, 0], rot=[0, 0, 0, 2])])
    assert saved["objects"][0]["pos"] == [2.3457, 0.0, 0.0]
    assert saved["objects"][0]["rot"] == [0.0, 0.0, 0.0, 1.0]

    rid = room["id"]
    stale = fails(lambda: rooms.room_save(js, rid, {"expect_rev": 2}, "dev1"), 409, "stale")
    assert stale.extra["room"]["id"] == rid and stale.extra["room"]["rev"] == 3
    for rev in (True, "3", None, 3.0):
        fails(
            lambda r=rev: rooms.room_save(js, rid, {"expect_rev": r}, "dev1"),
            400,
            "expect_rev required",
        )
    fails(
        lambda: rooms.room_save(js, "r-deadbeef", {"expect_rev": 1}, "dev1"),
        404,
        "no such room",
    )
    fails(lambda: rooms.room_save(js, rid, [], "dev1"), 400, "bad body")
    # names are unique among rooms, whatever the case, and apart from the layout names
    save(js, saved, name="Bench")
    fails(lambda: rooms.room_create(js, "bench", "dev1"), 400, "name taken")
    rooms.room_create(js, "Main", "dev1")


def test_a_room_over_32_kb_is_refused_and_left_as_it_was(js):
    room = with_room(js)
    rows = [{"id": f"o-{i:06x}", "cm": 1.0, "deg": 1.0} for i in range(48)]
    tests = [test_row(at=f"2030-01-02T04:0{i}:00Z", rows=rows) for i in range(8)]
    assert len(json.dumps(tests)) > 16384
    room = save(js, room, tests=tests)
    assert len(room["tests"]) == 8
    long_rows = [{"id": "o-000001", "cm": 1234.5678, "deg": 123.4567} for _ in range(48)]
    big = {
        "objects": [obj(id=f"o-{i + 1:06x}", n=i + 1, label="x" * 40) for i in range(48)],
        "anchors": [anchor(id=f"a-{i + 1:06x}", handle=f"h-{i}") for i in range(16)],
        "tests": [test_row(rows=long_rows) for _ in range(10)],
    }
    assert len(json.dumps(big)) > 32768
    fails(lambda: save(js, room, **big), 413, "room too large")
    assert stored(js, room)["rev"] == room["rev"]


def test_the_hand_offset_round_trip(js):
    room = save(js, with_room(js), manual=manual())
    assert room["manual"] == manual()
    assert rooms.rooms_listing(store.load(js), "dev1")["room"]["manual"] == manual()
    room = save(js, room, manual=None)
    assert "manual" in room and room["manual"] is None
    room = save(
        js,
        room,
        aligned=aligned(strategy="manual", residual_cm=None, floor_dy_cm=None),
        tests=[test_row(strategy="manual", residual_cm=None)],
    )
    assert room["aligned"]["strategy"] == room["tests"][0]["strategy"] == "manual"


def test_panel_places_are_kept_and_an_empty_set_is_removed(js):
    room = with_room(js)
    assert "places" not in room
    places = {
        "menu": {"pos": [0.5, 1.0, -1.0], "rot": [0, 0, 0, 1], "w": 1.5},
        "debug": {"pos": [0.25, 1.0, -0.5], "rot": [0, 0.6, 0, 0.8]},
        "room-pages": {"pos": [-0.5, 1.0, -0.5], "rot": [0, 0, 0, 1], "w": 0.3},
    }
    room = save(js, room, places=places)
    assert room["places"] == places == stored(js, room)["places"]
    room = save(js, room, name="Bench")
    assert room["places"] == places
    room = save(js, room, places={})
    assert "places" not in room and "places" not in stored(js, room)


def test_presets_are_absent_until_made_and_dropped_when_emptied(js):
    room = save(js, with_room(js), calib=calib())
    assert not {"presets", "preset"} & set(stored(js, room))
    room = save(js, room, presets=[preset()], preset="p1")
    assert room["presets"][0]["name"] == "Near set" and room["preset"] == "p1"
    room = save(js, room, name="Bench")
    assert room["preset"] == "p1" and len(room["presets"]) == 1
    room = save(js, room, aligned=aligned(preset="p1"))
    assert room["aligned"]["preset"] == "p1"
    room = save(js, room, presets=[], preset=None)
    assert not {"presets", "preset"} & set(room)
    assert not {"presets", "preset"} & set(stored(js, room))


def test_the_active_preset_must_exist(js):
    room = save(js, with_room(js), calib=calib())
    for body in ({"preset": "p1"}, {"presets": [preset()], "preset": "p2"}):
        fails(lambda b=body: save(js, room, **b), 400, "bad preset")
    assert "presets" not in stored(js, room)
    room = save(js, room, presets=[preset()], preset="p1")
    fails(lambda: save(js, room, presets=[]), 400, "bad preset")
    three = [preset("p1", "A", n=8), preset("p2", "B"), preset("p3", "C")]
    room = save(js, room, presets=three, preset="p3")
    assert [p["id"] for p in room["presets"]] == ["p1", "p2", "p3"]
    assert len(room["presets"][0]["points"]) == 8


def test_learned_offsets_are_absent_by_default_and_removed_by_forget(js):
    room = save(js, with_room(js), calib=calib())
    assert "learn" not in room and "learn" not in stored(js, room)
    learn = {
        "default": {
            "2": {"s": [sample(), sample(d=[0.02, 0.0, -0.04])]},
            "3": {"s": [sample()], "h": sample(d=[0.5, 0, 0])},
        }
    }
    room = save(js, room, learn=learn)
    assert room["learn"]["default"]["2"]["s"][1]["d"] == [0.02, 0.0, -0.04]
    assert room["learn"]["default"]["3"]["h"]["d"] == [0.5, 0.0, 0.0]
    room = save(js, room, name="Bench")
    assert "learn" in room
    room = save(js, room, learn=None)
    assert "learn" not in room and "learn" not in stored(js, room)


def test_delete_queues_the_anchor_handles_and_forget_clears_them(js):
    room = save(
        js,
        with_room(js),
        anchors=[anchor(handle="h-1"), anchor(id="a-0000a2", handle="h-2")],
    )
    other = rooms.room_create(js, "Room B", "dev2")
    rooms.room_select(js, room["id"], "dev2")
    res = rooms.room_delete(js, room["id"], "dev2")
    # the device that had it selected falls back to the other room
    assert res["deleted"] is True and res["room"]["id"] == other["id"]
    after = store.load(js)
    assert room["id"] not in after["rooms"] and room["id"] not in after["room_order"]
    assert "dev2" not in after["room_active"]
    assert after["room_forget"] == ["h-1", "h-2"]
    assert rooms.room_forget_clear(js, ["h-1"], "dev1") == {"forgotten": 1}
    assert store.load(js)["room_forget"] == ["h-2"]
    assert rooms.room_forget_clear(js, ["nope"], "dev1") == {"forgotten": 0}
    fails(lambda: rooms.room_forget_clear(js, "h-2", "dev1"), 400, "bad handles")
    assert rooms.room_delete(js, other["id"], "dev1") == {"deleted": True, "room": None}
    assert store.load(js)["rooms"] == {}
    fails(lambda: rooms.room_delete(js, other["id"], "dev1"), 404, "no such room")
    # the queue holds 64, the oldest go first
    for i in range(70):
        extra = rooms.room_create(js, f"R{i}", "dev1")
        save(js, extra, anchors=[anchor(id=f"a-{i:06x}", handle=f"handle-{i:03d}")])
        rooms.room_delete(js, extra["id"], "dev1")
    forget = store.load(js)["room_forget"]
    assert len(forget) == 64 and forget[-1] == "handle-069" and "handle-000" not in forget


def test_the_device_choices_are_capped(js):
    room = with_room(js)
    for i in range(layouts.MAX_DEVICE_ENTRIES + 8):
        rooms.room_select(js, room["id"], f"d{i:07d}")
    assert len(store.load(js)["room_active"]) <= layouts.MAX_DEVICE_ENTRIES


def test_layout_writes_leave_the_rooms_alone(js):
    main = layouts.listing(js, "dev1", False)["layout"]
    save(js, with_room(js), calib=calib(), anchors=[anchor()], objects=[obj()])
    rooms.room_select(js, "travel", "dev2")
    keys = ("rooms", "room_order", "room_active")
    before = {k: copy.deepcopy(store.load(js)[k]) for k in keys}
    layouts.save(js, main["id"], {"expect_rev": 1, "name": "Changed"}, "dev1")
    made = layouts.create(js, "Copy", main["id"], "dev2")
    layouts.set_active(js, main["id"], "dev2")
    layouts.delete(js, made["id"], "dev2")
    assert {k: store.load(js)[k] for k in keys} == before


def test_the_room_routes_are_audited_by_name():
    audit = {
        r.path: r.policy.audit
        for r in routes.build(None, None, {}, {}, points.Plugged())
        if r.method == "POST"
    }
    assert {path: name for path, name in audit.items() if "room" in path} == {
        BASE + "/rooms": "xr.room.create",
        BASE + "/rooms/{id}": "xr.room.save",
        BASE + "/rooms/{id}/delete": "xr.room.delete",
        BASE + "/room": "xr.room.select",
        BASE + "/room-forget": "xr.room.forget",
    }


@pytest.fixture
def server(tmp_path):
    with plugins.fixture_server(TREE, home=tmp_path / "actl-home") as running:
        yield running


def events(stream, wanted):
    """The `kind` of each xr.changed frame, until `wanted` of them have come."""
    seen, event = [], ""
    for _ in range(600):
        line = stream.readline().decode().rstrip("\n")
        if line.startswith("event:"):
            event = line.partition(":")[2].strip()
        elif line.startswith("data:") and event == "x.xr.changed":
            seen.append(json.loads(line.partition(":")[2])["kind"])
            if len(seen) == wanted:
                break
    return seen


def test_the_room_routes(server):
    owner = server.session
    assert "rooms" not in owner.get(BASE + "/").json()
    assert owner.post(BASE + "/room", {"id": None}).json() == {"room": None, "travel": False}
    stream = owner.stream("/api/events?tab=t1")
    try:
        made = owner.post(BASE + "/rooms", {"name": "Room A"}).json()
        url = f"{BASE}/rooms/{made['id']}"
        saved = owner.post(url, {"expect_rev": 1, "calib": calib()})
        assert saved.status == 200 and saved.json()["rev"] == 2
        stale = owner.post(url, {"expect_rev": 1, "name": "Late"})
        assert stale.status == 409 and stale.json()["error"] == "stale"
        assert stale.json()["room"]["rev"] == 2
        listing = owner.get(BASE + "/").json()
        assert listing["room"]["id"] == made["id"] and listing["rooms"][0]["calibrated"] is True
        chosen = owner.post(BASE + "/room", {"id": "travel"})
        assert chosen.json() == {"room": "travel", "travel": True}
        assert owner.post(BASE + "/room-forget", {"handles": []}).json() == {"forgotten": 0}
        gone = owner.post(url + "/delete", {})
        assert gone.json() == {"deleted": True, "room": None}
        assert events(stream, 4) == ["room-create", "room-save", "room-select", "room-delete"]
    finally:
        stream.connection.close()


def test_bad_ids_and_unknown_keys_on_the_room_routes(server):
    owner = server.session
    rid = owner.post(BASE + "/rooms", {"name": "Room A"}).json()["id"]
    for path in ("/rooms/r-nope", "/rooms/r-deadbeef", "/rooms/r-nope/delete"):
        reply = owner.post(BASE + path, {} if "delete" in path else {"expect_rev": 1})
        assert reply.status == 404 and reply.json()["error"] == "no such room", path
    assert owner.post(BASE + "/room", {"id": "r-deadbeef"}).status == 404
    for path, body in (
        ("/rooms", {"nam": "x"}),
        (f"/rooms/{rid}", {"expect_rev": 1, "boxroom": 1}),
        (f"/rooms/{rid}/delete", {"x": 1}),
        ("/room", {"id": rid, "x": 1}),
        ("/room-forget", {"handles": [], "x": 1}),
    ):
        reply = owner.post(BASE + path, body)
        assert reply.status == 400 and reply.json()["error"] == "unknown field", path


def test_a_viewer_reads_the_rooms_and_every_write_is_403(server):
    rid = server.session.post(BASE + "/rooms", {"name": "Room A"}).json()["id"]
    reply = server.session.post("/api/pair", {"via": "click", "viewer": True})
    viewer = pair(server.url, reply.json()["link"])
    assert viewer.get(BASE + "/").json()["rooms"][0]["id"] == rid
    for path, body in (
        ("/rooms", {"name": "No"}),
        (f"/rooms/{rid}", {"expect_rev": 1}),
        (f"/rooms/{rid}/delete", {}),
        ("/room", {"id": rid}),
        ("/room-forget", {"handles": []}),
    ):
        reply = viewer.post(BASE + path, body)
        assert reply.status == 403 and reply.json()["code"] == "viewer", path
