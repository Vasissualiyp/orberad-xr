"""Layouts: their normalisation, the listing, and create / save / delete / set active."""

from __future__ import annotations

import copy as _copy
import json
import math
import secrets

from agentctl_core.kernel.store import JsonStore

from actl_xr.store import (
    AGENT_RE,
    GID_RE,
    LIMITS,
    PANEL_ID_RE,
    PROBE_KEYS,
    PROJECT_RE,
    ROOM_ID_RE,
    SPACE_ID_RE,
    XrError,
    _num,
    _rounded,
    _stamp,
    _write,
    load,
)

PANEL_TYPES = ("chat",)  # the kinds of a saved panel; others may join
BACKGROUNDS = ("auto", "void", "passthrough")
POS_MAX = 50.0  # metres, per component
SIZE_MIN, SIZE_MAX = (
    0.2,
    3.0,
)  # panel width/height in metres (a two-hand resize: width 0.3-2.4, height 1.25 x)
# a group sphere's pinch-zoom scale; the maximum went from 12 to 150, a sphere may be made far
# bigger than the user
SCALE_MIN, SCALE_MAX = 0.25, 150.0
LAYOUT_KEYS = (
    "name",
    "home",
    "background",
    "groups",
    "agents",
    "panels",
    "anchors",
    "calib",
    "pulled",
)
LAYOUT_KEYS += ("projects",)  # appended after "pulled"; absent until a project head is moved
MAX_DEVICE_ENTRIES = 32


def new_layout(name: str, lid: str) -> dict:
    return {
        "id": lid,
        "name": name,
        "rev": 1,
        "updated": _stamp(),
        "updated_by": "",
        "home": {"yaw": 0.0},
        "background": "auto",
        "groups": {},
        "agents": {},
        "panels": [],
        "anchors": {},
        "calib": None,
    }


def _norm_name(name) -> str:
    if not isinstance(name, str):
        raise XrError(400, "bad name")
    s = name.strip()
    if not (1 <= len(s) <= LIMITS["name"]):
        raise XrError(400, "bad name")
    if any(ord(c) < 0x20 or ord(c) == 0x7F for c in s):
        raise XrError(400, "bad name")
    return s


def _check_name(store: dict, name: str, exclude=None):
    low = name.casefold()
    for lid, other in store["layouts"].items():
        if (
            lid != exclude
            and isinstance(other, dict)
            and str(other.get("name", "")).casefold() == low
        ):
            raise XrError(400, "name taken")


def _norm_immerse(im) -> dict:
    """A group's saved sizes {small, big} (scales), the user's place in it {at: radii, yaw} and
    where the small sphere was {home}. Every field optional, at least one present; bounded numbers
    only."""
    if not isinstance(im, dict) or not im or set(im) - {"small", "big", "at", "yaw", "home"}:
        raise XrError(400, "bad immerse")
    out = {}
    for k in ("small", "big"):
        if k in im:
            if not _num(im[k]) or not (SCALE_MIN <= im[k] <= SCALE_MAX):
                raise XrError(400, "bad immerse")
            out[k] = _rounded(im[k], 4)
    if "at" in im:
        a = im["at"]
        if not isinstance(a, list) or len(a) != 3 or not all(_num(v) and abs(v) <= 1.5 for v in a):
            raise XrError(400, "bad immerse")
        out["at"] = [_rounded(v, 4) for v in a]
    if "yaw" in im:
        if not _num(im["yaw"]) or abs(im["yaw"]) > math.pi + 1e-6:
            raise XrError(400, "bad immerse")
        out["yaw"] = _rounded(im["yaw"], 4)
    if "home" in im:
        h = im["home"]
        if (
            not isinstance(h, list)
            or len(h) != 3
            or not all(_num(v) and abs(v) <= POS_MAX for v in h)
        ):
            raise XrError(400, "bad immerse")
        out["home"] = [_rounded(v, 4) for v in h]
    return out


def norm_place(p, extra: bool = False) -> dict:  # noqa: PLR0915 (moved as one function)
    """A place {pos, rot, space}; with `extra` also the optional `scale` (a group's pinch-zoom) and
    `pulled: true` (an object pulled into the workspace)."""
    allowed = {"pos", "rot", "space"} | ({"scale", "pulled", "immerse"} if extra else set())
    if not isinstance(p, dict) or set(p) - allowed:
        raise XrError(400, "bad place")
    more = {}
    if "scale" in p:
        sc = p["scale"]
        if not _num(sc) or not (SCALE_MIN <= sc <= SCALE_MAX):
            raise XrError(400, "bad scale")
        more["scale"] = _rounded(sc, 4)
    if "pulled" in p:
        if p["pulled"] is not True:
            raise XrError(400, "bad place")
        more["pulled"] = True
    if "immerse" in p:
        more["immerse"] = _norm_immerse(p["immerse"])
    pos = p.get("pos")
    if not isinstance(pos, list) or len(pos) != 3:
        raise XrError(400, "bad place")
    out_pos = []
    for v in pos:
        if not _num(v) or abs(v) > POS_MAX:
            raise XrError(400, "bad place")
        out_pos.append(_rounded(v, 4))
    rot = p.get("rot", [0, 0, 0, 1])
    if not isinstance(rot, list) or len(rot) != 4:
        raise XrError(400, "bad rotation")
    vals = []
    for v in rot:
        if not _num(v):
            raise XrError(400, "bad rotation")
        vals.append(float(v))
    norm = math.hypot(*vals)
    if norm < 1e-6:
        raise XrError(400, "bad rotation")
    out_rot = [_rounded(v / norm, 5) for v in vals]
    space = p.get("space", "local-floor")
    if isinstance(space, str):
        if space != "local-floor":
            raise XrError(400, "bad space")
        out_space = "local-floor"
    elif isinstance(space, dict):
        if set(space) not in ({"anchor"}, {"calib"}, {"room"}):
            raise XrError(400, "bad space")
        key = next(iter(space))
        val = space[key]
        if not isinstance(val, str):
            raise XrError(400, "bad space")
        if key == "room":
            if not ROOM_ID_RE.match(val):
                raise XrError(400, "bad space")
        elif not SPACE_ID_RE.match(val):
            raise XrError(400, "bad space")
        out_space = {key: val}
    else:
        raise XrError(400, "bad space")
    return {"pos": out_pos, "rot": out_rot, "space": out_space, **more}


def _norm_home(h) -> dict:
    if not isinstance(h, dict) or set(h) != {"yaw"}:
        raise XrError(400, "bad home")
    yaw = h.get("yaw")
    if not _num(yaw):
        raise XrError(400, "bad home")
    y = (float(yaw) + math.pi) % (2 * math.pi) - math.pi
    if y <= -math.pi:
        y = math.pi
    return {"yaw": 0.0 if y == 0 else y}


def _norm_groups(g) -> dict:
    if not isinstance(g, dict) or len(g) > LIMITS["groups"]:
        raise XrError(400, "bad groups")
    out = {}
    for k, v in g.items():
        if not isinstance(k, str) or not GID_RE.match(k):
            raise XrError(400, "bad group id")
        out[k] = norm_place(v, extra=True)
    return out


def _norm_pulled(a) -> dict:
    """{ref: place with pulled: true}: group ids or agent refs pulled into the workspace (at most
    12). A pulled GROUP may keep its two-hand `scale`; an agent may not."""
    if not isinstance(a, dict) or len(a) > LIMITS["pulled"]:
        raise XrError(400, "bad pulled")
    out = {}
    for k, v in a.items():
        if not isinstance(k, str) or not (GID_RE.match(k) or AGENT_RE.match(k)):
            raise XrError(400, "bad pulled ref")
        if (
            not isinstance(v, dict)
            or v.get("pulled") is not True
            or ("scale" in v and not GID_RE.match(k))
            or ("immerse" in v and not GID_RE.match(k))
        ):
            raise XrError(400, "bad pulled")
        out[k] = norm_place(v, extra=True)
    return out


def _norm_agents(a) -> dict:
    if not isinstance(a, dict) or len(a) > LIMITS["agents"]:
        raise XrError(400, "bad agents")
    out = {}
    for k, v in a.items():
        if not isinstance(k, str) or not AGENT_RE.match(k):
            raise XrError(400, "bad agent ref")
        if not isinstance(v, dict) or set(v) != {"gid", "off"}:
            raise XrError(400, "bad agent")
        gid, off = v["gid"], v["off"]
        if not isinstance(gid, str) or not GID_RE.match(gid):
            raise XrError(400, "bad agent")
        if not isinstance(off, list) or len(off) != 3:
            raise XrError(400, "bad offset")
        noff = []
        for c in off:
            if not _num(c) or abs(c) > 1.0:
                raise XrError(400, "bad offset")
            noff.append(_rounded(c, 4))
        out[k] = {"gid": gid, "off": noff}
    return out


def _norm_projects(a) -> dict:
    """{pid: {gid, off}} for project heads moved inside their group (same rules as _norm_agents)."""
    if not isinstance(a, dict) or len(a) > LIMITS["projects"]:
        raise XrError(400, "bad projects")
    out = {}
    for k, v in a.items():
        if not isinstance(k, str) or not PROJECT_RE.match(k):
            raise XrError(400, "bad project id")
        if not isinstance(v, dict) or set(v) != {"gid", "off"}:
            raise XrError(400, "bad project")
        gid, off = v["gid"], v["off"]
        if not isinstance(gid, str) or not GID_RE.match(gid):
            raise XrError(400, "bad project")
        if not isinstance(off, list) or len(off) != 3:
            raise XrError(400, "bad offset")
        noff = []
        for c in off:
            if not _num(c) or abs(c) > 1.0:
                raise XrError(400, "bad offset")
            noff.append(_rounded(c, 4))
        out[k] = {"gid": gid, "off": noff}
    return out


def _norm_panels(ps) -> list:
    if not isinstance(ps, list) or len(ps) > LIMITS["panels"]:
        raise XrError(400, "bad panels")
    out, seen = [], set()
    for p in ps:
        if not isinstance(p, dict) or set(p) != {
            "id",
            "type",
            "agent",
            "place",
            "size",
        }:
            raise XrError(400, "bad panel")
        pid = p["id"]
        if not isinstance(pid, str) or not PANEL_ID_RE.match(pid) or pid in seen:
            raise XrError(400, "bad panel id")
        seen.add(pid)
        typ = p["type"]
        if not isinstance(typ, str) or typ not in PANEL_TYPES:
            raise XrError(400, "bad panel type")
        agent = p["agent"]
        if not isinstance(agent, str) or not AGENT_RE.match(agent):
            raise XrError(400, "bad panel agent")
        place = norm_place(p["place"])
        size = p["size"]
        if not isinstance(size, list) or len(size) != 2:
            raise XrError(400, "bad panel size")
        nsize = []
        for c in size:
            if not _num(c) or not (SIZE_MIN <= c <= SIZE_MAX):
                raise XrError(400, "bad panel size")
            nsize.append(_rounded(c, 4))
        out.append({"id": pid, "type": typ, "agent": agent, "place": place, "size": nsize})
    return out


def _norm_anchors(a) -> dict:
    if not isinstance(a, dict) or len(a) > LIMITS["anchors"]:
        raise XrError(400, "bad anchors")
    out = {}
    for k, v in a.items():
        if not isinstance(k, str) or not SPACE_ID_RE.match(k):
            raise XrError(400, "bad anchor id")
        if not isinstance(v, dict) or set(v) != {"kind", "handle", "label"}:
            raise XrError(400, "bad anchor")
        kind, handle, label = v["kind"], v["handle"], v["label"]
        if not isinstance(kind, str) or kind not in ("webxr", "openxr", "calib"):
            raise XrError(400, "bad anchor")
        if not isinstance(handle, str) or len(handle) > 256:
            raise XrError(400, "bad anchor")
        if not isinstance(label, str) or len(label) > 40:
            raise XrError(400, "bad anchor")
        out[k] = {"kind": kind, "handle": handle, "label": label}
    return out


def _norm_calib(c):
    if c is None:
        return None
    if not isinstance(c, dict) or set(c) != {"id", "pos", "rot"}:
        raise XrError(400, "bad calib")
    cid = c["id"]
    if not isinstance(cid, str) or not SPACE_ID_RE.match(cid):
        raise XrError(400, "bad calib")
    place = norm_place({"pos": c["pos"], "rot": c["rot"]})
    return {"id": cid, "pos": place["pos"], "rot": place["rot"]}


def norm_fields(body: dict) -> dict:
    if not isinstance(body, dict):
        raise XrError(400, "bad body")
    extra = sorted((k for k in body if k not in LAYOUT_KEYS), key=str)
    if extra:
        raise XrError(400, "unknown field: " + str(extra[0]))
    out = {}
    if "name" in body:
        out["name"] = _norm_name(body["name"])
    if "home" in body:
        out["home"] = _norm_home(body["home"])
    if "background" in body:
        bg = body["background"]
        if not isinstance(bg, str) or bg not in BACKGROUNDS:
            raise XrError(400, "bad background")
        out["background"] = bg
    if "groups" in body:
        out["groups"] = _norm_groups(body["groups"])
    if "agents" in body:
        out["agents"] = _norm_agents(body["agents"])
    if "panels" in body:
        out["panels"] = _norm_panels(body["panels"])
    if "anchors" in body:
        out["anchors"] = _norm_anchors(body["anchors"])
    if "calib" in body:
        out["calib"] = _norm_calib(body["calib"])
    if "pulled" in body:
        out["pulled"] = _norm_pulled(body["pulled"])
    if "projects" in body:
        out["projects"] = _norm_projects(body["projects"])
    return out


def _dev(device) -> str:
    return str(device or "")[:8]


def _set_active(store: dict, device, lid: str):
    dev = _dev(device)
    store["active"][dev] = lid
    while len(store["active"]) > MAX_DEVICE_ENTRIES:
        store["active"].pop(next(iter(store["active"])))


def _active_id(store: dict, device: str):
    dev = _dev(device)
    aid = store["active"].get(dev)
    if isinstance(aid, str) and aid in store["layouts"]:
        return aid
    for lid in store["order"]:
        if lid in store["layouts"]:
            return lid
    if store["order"]:
        return store["order"][0]
    return next(iter(store["layouts"]), None)


def _summary(lay: dict) -> dict:
    return {
        "id": lay["id"],
        "name": lay["name"],
        "rev": lay["rev"],
        "updated": lay.get("updated"),
        "panels": len(lay.get("panels") or []),
    }


def _limits_view() -> dict:
    return {k: v for k, v in LIMITS.items() if k not in PROBE_KEYS}


def listing(js: JsonStore, device: str, ro: bool) -> dict:
    store = load(js)
    dev = _dev(device)
    if not store["layouts"]:
        if not ro:
            with js.lock():
                store = load(js)
                if not store["layouts"]:
                    lid = "x-" + secrets.token_hex(4)
                    while lid in store["layouts"]:
                        lid = "x-" + secrets.token_hex(4)
                    lay = new_layout("Main", lid)
                    lay["updated_by"] = dev
                    store["layouts"][lid] = lay
                    store["order"].append(lid)
                    _set_active(store, dev, lid)
                    store["rev"] = int(store.get("rev", 0)) + 1
                    _write(js, store)
        else:
            lay = new_layout("Main", "x-00000000")
            out = {
                "on": True,
                "ro": True,
                "rev": store["rev"],
                "limits": _limits_view(),
                "layouts": [_summary(lay)],
                "active": lay["id"],
                "layout": _copy.deepcopy(lay),
            }
            return out
    rows = [_summary(store["layouts"][lid]) for lid in store["order"] if lid in store["layouts"]]
    aid = _active_id(store, dev)
    lay = store["layouts"].get(aid) if aid else None
    out = {
        "on": True,
        "ro": bool(ro),
        "rev": store["rev"],
        "limits": _limits_view(),
        "layouts": rows,
        "active": aid,
        "layout": _copy.deepcopy(lay),
    }
    return out


def create(js: JsonStore, name, copy, device: str) -> dict:
    dev = _dev(device)
    with js.lock():
        store = load(js)
        if len(store["layouts"]) >= LIMITS["layouts"]:
            raise XrError(400, "at most 8 layouts")
        if name is None:
            taken = {
                str(lay.get("name", "")).casefold()
                for lay in store["layouts"].values()
                if isinstance(lay, dict)
            }
            n = 2
            while f"layout {n}" in taken:
                n += 1
            name = f"Layout {n}"
        name = _norm_name(name)
        _check_name(store, name)
        base = None
        if copy is not None:
            src = store["layouts"].get(copy) if isinstance(copy, str) else None
            if src is None:
                raise XrError(404, "no such layout")
            base = _copy.deepcopy(src)
        lid = "x-" + secrets.token_hex(4)
        while lid in store["layouts"]:
            lid = "x-" + secrets.token_hex(4)
        if base is not None:
            lay = {
                k: v
                for k, v in base.items()
                if k not in ("id", "name", "rev", "updated", "updated_by")
            }
            lay = {
                "id": lid,
                "name": name,
                "rev": 1,
                "updated": _stamp(),
                "updated_by": dev,
                **lay,
            }
        else:
            lay = new_layout(name, lid)
            lay["updated_by"] = dev
        if len(json.dumps(lay, ensure_ascii=False).encode()) > LIMITS["bytes"]:
            raise XrError(413, "layout too large")
        store["layouts"][lid] = lay
        store["order"].append(lid)
        _set_active(store, dev, lid)
        store["rev"] = int(store.get("rev", 0)) + 1
        _write(js, store)
        return _copy.deepcopy(lay)


def save(js: JsonStore, lid: str, body: dict, device: str) -> dict:
    dev = _dev(device)
    if not isinstance(body, dict):
        raise XrError(400, "bad body")
    with js.lock():
        store = load(js)
        lay = store["layouts"].get(lid) if isinstance(lid, str) else None
        if lay is None:
            raise XrError(404, "no such layout")
        rev = body.get("expect_rev")
        if isinstance(rev, bool) or not isinstance(rev, int):
            raise XrError(400, "expect_rev required")
        if rev != lay["rev"]:
            raise XrError(409, "stale", layout=_copy.deepcopy(lay))
        rest = {k: v for k, v in body.items() if k != "expect_rev"}
        fields = norm_fields(rest)
        if "name" in fields:
            _check_name(store, fields["name"], exclude=lid)
        cur = _copy.deepcopy(lay)
        cur.update(fields)
        cur["rev"] = lay["rev"] + 1
        cur["updated"] = _stamp()
        cur["updated_by"] = dev
        if len(json.dumps(cur, ensure_ascii=False).encode()) > LIMITS["bytes"]:
            raise XrError(413, "layout too large")
        store["layouts"][lid] = cur
        store["rev"] = int(store.get("rev", 0)) + 1
        _write(js, store)
        return _copy.deepcopy(cur)


def delete(js: JsonStore, lid: str, device: str) -> dict:
    dev = _dev(device)
    with js.lock():
        store = load(js)
        if not isinstance(lid, str) or lid not in store["layouts"]:
            raise XrError(404, "no such layout")
        if len(store["layouts"]) <= 1:
            raise XrError(400, "the last layout stays")
        del store["layouts"][lid]
        store["order"] = [x for x in store["order"] if x != lid]
        for k in [k for k, v in store["active"].items() if v == lid]:
            del store["active"][k]
        store["rev"] = int(store.get("rev", 0)) + 1
        _write(js, store)
        return {"deleted": True, "active": _active_id(store, dev)}


def set_active(js: JsonStore, lid: str, device: str) -> str:
    dev = _dev(device)
    with js.lock():
        store = load(js)
        if not isinstance(lid, str) or lid not in store["layouts"]:
            raise XrError(404, "no such layout")
        _set_active(store, dev, lid)
        store["rev"] = int(store.get("rev", 0)) + 1
        _write(js, store)
        return lid
