"""Rooms: create, save, delete, select, and the room keys of the listing.

A store without rooms holds none of the keys `rooms`, `room_order`, `room_active`, `room_forget`.
"""

from __future__ import annotations

import copy as _copy
import json
import secrets

from orberad.kernel.store import JsonStore

from orberad_xr.layouts import MAX_DEVICE_ENTRIES, _dev, _norm_name
from orberad_xr.roomfields import (
    HANDLE_RE,
    PRESET_ID_RE,
    _norm_room_aligned,
    _norm_room_anchors,
    _norm_room_calib,
    _norm_room_fingerprint,
    _norm_room_learn,
    _norm_room_manual,
    _norm_room_places,
    _norm_room_presets,
    _norm_room_tests,
)
from orberad_xr.roomobjects import _norm_room_objects
from orberad_xr.store import LAYOUT_ID_RE, LIMITS, ROOM_ID_RE, XrError, _stamp, _write, load

TRAVEL = "travel"
ROOM_KEYS = (
    "name",
    "layout",
    "pin",
    "calib",
    "aligned",
    "anchors",
    "fingerprint",
    "objects",
    "tests",
    "manual",
    "places",
    "presets",
    "preset",
    "learn",
)


def listing_keys(js: JsonStore, device: str) -> dict:
    """What the rooms add to the listing: nothing before the first room."""
    return rooms_listing(load(js), _dev(device)) or {}


def norm_room_fields(body: dict, kinds=None, stored=None) -> dict:  # noqa: PLR0915 (moved as one)
    if not isinstance(body, dict):
        raise XrError(400, "bad body")
    extra = sorted((k for k in body if k not in ROOM_KEYS), key=str)
    if extra:
        raise XrError(400, "unknown field: " + str(extra[0]))
    out = {}
    if "name" in body:
        out["name"] = _norm_name(body["name"])
    if "layout" in body:
        lay = body["layout"]
        if lay is not None and (not isinstance(lay, str) or not LAYOUT_ID_RE.match(lay)):
            raise XrError(400, "bad layout")
        out["layout"] = lay
    if "pin" in body:
        pin = body["pin"]
        if (
            not isinstance(pin, dict)
            or "chats" not in pin
            or "groups" not in pin
            or set(pin) - {"chats", "groups", "ui", "set"}
            or not isinstance(pin.get("chats"), bool)
            or not isinstance(pin.get("groups"), bool)
        ):
            raise XrError(400, "bad pin")
        out_pin = {"chats": pin["chats"], "groups": pin["groups"]}
        if "ui" in pin:
            if not isinstance(pin["ui"], bool):
                raise XrError(400, "bad pin")
            out_pin["ui"] = pin["ui"]
        if "set" in pin:
            if pin["set"] is not True:
                raise XrError(400, "bad pin")
            out_pin["set"] = True
        out["pin"] = out_pin
    if "calib" in body:
        out["calib"] = _norm_room_calib(body["calib"])
    if "aligned" in body:
        out["aligned"] = _norm_room_aligned(body["aligned"])
    if "anchors" in body:
        out["anchors"] = _norm_room_anchors(body["anchors"])
    if "fingerprint" in body:
        out["fingerprint"] = _norm_room_fingerprint(body["fingerprint"])
    if "objects" in body:
        out["objects"] = _norm_room_objects(body["objects"], kinds, stored)
    if "tests" in body:
        out["tests"] = _norm_room_tests(body["tests"])
    if "manual" in body:
        out["manual"] = _norm_room_manual(body["manual"])
    if "places" in body:
        out["places"] = _norm_room_places(body["places"])
    if "presets" in body:
        out["presets"] = _norm_room_presets(body["presets"])
    if "learn" in body:
        out["learn"] = _norm_room_learn(body["learn"])
    if "preset" in body:
        pr = body["preset"]
        if pr is not None and not (isinstance(pr, str) and PRESET_ID_RE.match(pr)):
            raise XrError(400, "bad preset")
        out["preset"] = pr
    return out


def new_room(name: str, rid: str, device: str) -> dict:
    dev = _dev(device)
    now = _stamp()
    return {
        "id": rid,
        "name": name,
        "rev": 1,
        "created": now,
        "updated": now,
        "updated_by": dev,
        "last_used": now,
        "layout": None,
        "pin": {"chats": False, "groups": False},
        "calib": None,
        "aligned": None,
        "anchors": [],
        "fingerprint": {"floor_y": None, "stage": None, "bounds": None},
        "objects": [],
        "tests": [],
    }


def _check_room_name(store: dict, name: str, exclude=None):
    low = name.casefold()
    rooms = store.get("rooms")
    if not isinstance(rooms, dict):
        return
    for rid, other in rooms.items():
        if (
            rid != exclude
            and isinstance(other, dict)
            and str(other.get("name", "")).casefold() == low
        ):
            raise XrError(400, "name taken")


def _newest_room(rooms: dict):
    best, best_key = None, None
    for r in rooms.values():
        if not isinstance(r, dict):
            continue
        key = str(r.get("last_used") or "")
        if best is None or key > best_key:
            best, best_key = r, key
    return best


def rooms_listing(store: dict, device: str) -> dict | None:
    rooms = store.get("rooms")
    if not isinstance(rooms, dict):
        rooms = {}
    active = store.get("room_active")
    if not isinstance(active, dict):
        active = {}
    if not rooms and not active:
        return None
    order = store.get("room_order")
    if not isinstance(order, list):
        order = list(rooms.keys())
    rows = []
    for rid in order:
        r = rooms.get(rid)
        if not isinstance(r, dict):
            continue
        calib = r.get("calib")
        objs = r.get("objects")
        rows.append(
            {
                "id": rid,
                "name": r.get("name"),
                "rev": r.get("rev"),
                "last_used": r.get("last_used"),
                "aligned": _copy.deepcopy(r.get("aligned")),
                "objects": len(objs) if isinstance(objs, list) else 0,
                "calibrated": bool(calib),
            }
        )
    dev = _dev(device)
    travel, room = False, None
    if dev in active:
        sel = active[dev]
        if sel == TRAVEL:
            travel = True
        elif sel is None:
            room = None
        elif isinstance(sel, str) and sel in rooms:
            room = rooms[sel]
        else:
            room = _newest_room(rooms)
    else:
        room = _newest_room(rooms)
    forget = store.get("room_forget")
    return {
        "rooms": rows,
        "room": _copy.deepcopy(room) if isinstance(room, dict) else None,
        "travel": travel,
        "room_forget": list(forget) if isinstance(forget, list) else [],
    }


def _set_room_active(store: dict, dev: str, value):
    """room_active[dev] = value, capped like `active` (oldest device dropped), see
    MAX_DEVICE_ENTRIES."""
    active = store.get("room_active")
    if not isinstance(active, dict):
        active = {}
    active.pop(dev, None)
    active[dev] = value
    while len(active) > MAX_DEVICE_ENTRIES:
        active.pop(next(iter(active)))
    store["room_active"] = active


def room_create(js: JsonStore, name, device: str) -> dict:
    dev = _dev(device)
    with js.lock():
        store = load(js)
        rooms = store.get("rooms")
        if not isinstance(rooms, dict):
            rooms = {}
        if len(rooms) >= LIMITS["rooms"]:
            raise XrError(400, "at most 12 rooms")
        nm = _norm_name(name)
        _check_room_name(store, nm)
        rid = "r-" + secrets.token_hex(4)
        while rid in rooms:
            rid = "r-" + secrets.token_hex(4)
        room = new_room(nm, rid, dev)
        if len(json.dumps(room, ensure_ascii=False).encode()) > LIMITS["room_bytes"]:
            raise XrError(413, "room too large")
        rooms[rid] = room
        store["rooms"] = rooms
        order = store.get("room_order")
        if not isinstance(order, list):
            order = []
        order.append(rid)
        store["room_order"] = order
        _set_room_active(store, dev, rid)
        store["rev"] = int(store.get("rev", 0)) + 1
        _write(js, store)
        return _copy.deepcopy(room)


def room_save(js: JsonStore, rid: str, body: dict, device: str, kinds=None) -> dict:
    dev = _dev(device)
    if not isinstance(body, dict):
        raise XrError(400, "bad body")
    with js.lock():
        store = load(js)
        rooms = store.get("rooms")
        if not isinstance(rooms, dict):
            rooms = {}
        room = rooms.get(rid) if isinstance(rid, str) else None
        if not isinstance(room, dict):
            raise XrError(404, "no such room")
        rev = body.get("expect_rev")
        if isinstance(rev, bool) or not isinstance(rev, int):
            raise XrError(400, "expect_rev required")
        if rev != room["rev"]:
            raise XrError(409, "stale", room=_copy.deepcopy(room))
        rest = {k: v for k, v in body.items() if k != "expect_rev"}
        fields = norm_room_fields(rest, kinds, room.get("objects"))
        if "name" in fields:
            _check_room_name(store, fields["name"], exclude=rid)
        cur = _copy.deepcopy(room)
        cur.update(fields)
        if cur.get("places") == {}:
            # Reset places emptied it (the client sends {}): no empty key is stored
            del cur["places"]
        # no empty presets list and no default `preset` key is stored (a room without presets is
        # byte-identical); an active preset must exist
        if cur.get("presets") == []:
            del cur["presets"]
        if cur.get("learn") is None:
            # Forget learned offsets (or nothing learned) stores no key
            cur.pop("learn", None)
        if cur.get("preset") is None:
            cur.pop("preset", None)
        elif cur["preset"] not in {e["id"] for e in cur.get("presets") or []}:
            raise XrError(400, "bad preset")
        cur["rev"] = room["rev"] + 1
        cur["updated"] = _stamp()
        cur["updated_by"] = dev
        if len(json.dumps(cur, ensure_ascii=False).encode()) > LIMITS["room_bytes"]:
            raise XrError(413, "room too large")
        rooms[rid] = cur
        store["rooms"] = rooms
        store["rev"] = int(store.get("rev", 0)) + 1
        _write(js, store)
        return _copy.deepcopy(cur)


def room_delete(js: JsonStore, rid: str, device: str) -> dict:
    dev = _dev(device)
    with js.lock():
        store = load(js)
        rooms = store.get("rooms")
        if not isinstance(rooms, dict) or not isinstance(rid, str) or rid not in rooms:
            raise XrError(404, "no such room")
        room = rooms.pop(rid)
        order = store.get("room_order")
        order = [x for x in order if x != rid] if isinstance(order, list) else list(rooms.keys())
        store["room_order"] = order
        forget = store.get("room_forget")
        if not isinstance(forget, list):
            forget = []
        anchors = room.get("anchors") if isinstance(room, dict) else None
        if isinstance(anchors, list):
            for a in anchors:
                if (
                    isinstance(a, dict)
                    and isinstance(a.get("handle"), str)
                    and HANDLE_RE.match(a["handle"])
                ):
                    forget.append(a["handle"])
        if len(forget) > LIMITS["room_forget"]:
            forget = forget[-LIMITS["room_forget"] :]
        store["room_forget"] = forget
        active = store.get("room_active")
        if isinstance(active, dict):
            for k in [k for k, v in active.items() if v == rid]:
                del active[k]
        else:
            active = {}
        store["room_active"] = active
        store["rooms"] = rooms
        store["rev"] = int(store.get("rev", 0)) + 1
        _write(js, store)
        rl = rooms_listing(store, dev)
        cur = rl["room"] if rl is not None else None
        return {"deleted": True, "room": cur}


def room_select(js: JsonStore, rid, device: str) -> dict | None:
    dev = _dev(device)
    store0 = load(js)
    rooms0 = store0.get("rooms")
    if not isinstance(rooms0, dict):
        rooms0 = {}
    if (
        rid is not None
        and rid != TRAVEL
        and (not isinstance(rid, str) or not ROOM_ID_RE.match(rid) or rid not in rooms0)
    ):
        raise XrError(404, "no such room")
    if not rooms0 and not store0.get("room_active"):
        return None
    with js.lock():
        store = load(js)
        rooms = store.get("rooms")
        if not isinstance(rooms, dict):
            rooms = {}
        if rid is not None and rid != TRAVEL and rid not in rooms:
            raise XrError(404, "no such room")
        _set_room_active(store, dev, rid)
        if rid is not None and rid != TRAVEL:
            room = rooms[rid]
            room["last_used"] = _stamp()
            rooms[rid] = room
        store["rooms"] = rooms
        store["rev"] = int(store.get("rev", 0)) + 1
        _write(js, store)
        return {"room": rid, "travel": rid == TRAVEL}


def room_forget_clear(js: JsonStore, handles: list, device: str) -> dict:
    if not isinstance(handles, list) or any(not isinstance(h, str) for h in handles):
        raise XrError(400, "bad handles")
    hs = set(handles)
    with js.lock():
        store = load(js)
        forget = store.get("room_forget")
        if not isinstance(forget, list):
            forget = []
        remaining = [h for h in forget if h not in hs]
        n = len(forget) - len(remaining)
        if n:
            store["room_forget"] = remaining
            store["rev"] = int(store.get("rev", 0)) + 1
            _write(js, store)
        return {"forgotten": n}
