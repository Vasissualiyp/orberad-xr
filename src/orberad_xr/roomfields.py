"""What a saved room may hold: every field is checked and rounded here before it is stored."""

from __future__ import annotations

import math
import re

from orberad_xr.layouts import POS_MAX
from orberad_xr.store import LIMITS, XrError, _num, _rounded

OBJ_ID_RE = re.compile(r"^o-[0-9a-f]{6}$")
ANCHOR_ID_RE = re.compile(r"^a-[0-9a-f]{6}$")
HANDLE_RE = re.compile(r"^[A-Za-z0-9{}_-]{1,64}$")  # a UA uuid; opaque
OBJ_KINDS = ("cube", "axes", "ruler", "grid", "pillar", "pin")
STRATEGIES = ("anchor", "stage", "calib", "stage+check", "manual")
RESTARTS = ("none", "page", "browser", "headset", "other")
# Alignment presets. `calib` is the default preset; `presets` holds up to PRESET_MAX - 1 more point
# lists (each up to PRESET_POINTS points) and `preset` names the one the room aligns with (absent =
# the default).
PRESET_MAX = 4
PRESET_POINTS = 8
PRESET_ID_RE = re.compile(r"^p[0-9]{1,3}$")


_ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})?$")


def _iso_ok(v, maxlen: int = 25) -> bool:
    if not isinstance(v, str) or not (1 <= len(v) <= maxlen):
        return False
    if any(ord(c) < 0x20 or ord(c) == 0x7F for c in v):
        return False
    return bool(_ISO_RE.match(v))


def _clean_str(v, maxlen: int) -> bool:
    return (
        isinstance(v, str)
        and len(v) <= maxlen
        and not any(ord(c) < 0x20 or 0x7F <= ord(c) <= 0x9F for c in v)
    )


def _room_pos(v, err: str) -> list:
    if not isinstance(v, list) or len(v) != 3:
        raise XrError(400, err)
    out = []
    for x in v:
        if not _num(x) or abs(x) > POS_MAX:
            raise XrError(400, err)
        out.append(_rounded(x, 4))
    return out


def _room_rot(v, err: str) -> list:
    if not isinstance(v, list) or len(v) != 4:
        raise XrError(400, err)
    vals = []
    for x in v:
        if not _num(x):
            raise XrError(400, err)
        vals.append(float(x))
    norm = math.hypot(*vals)
    if norm < 1e-6:
        raise XrError(400, err)
    return [_rounded(x / norm, 5) for x in vals]


def _room_pose(d, err: str) -> dict:
    if not isinstance(d, dict) or set(d) != {"pos", "rot"}:
        raise XrError(400, err)
    return {"pos": _room_pos(d["pos"], err), "rot": _room_rot(d["rot"], err)}


def _point_name(label) -> str:
    # control characters stripped, whitespace folded, 40 characters
    text = "".join(ch for ch in label if ord(ch) >= 0x20 and ord(ch) != 0x7F)
    return " ".join(text.split())[: LIMITS["name"]]


CALIB_USE_MAX = 8  # frame points per room (every wizard point by default)


def _norm_room_calib(c):
    if c is None:
        return None
    if not isinstance(c, dict) or set(c) != {"points", "created"}:
        raise XrError(400, "bad calib")
    if not _iso_ok(c["created"]):
        raise XrError(400, "bad calib")
    pts = c["points"]
    if not isinstance(pts, list) or not (2 <= len(pts) <= LIMITS["calib_points"]):
        raise XrError(400, "bad calib")
    out = []
    seen = set()
    any_use = any(isinstance(p, dict) and "use" in p for p in pts)
    for i, p in enumerate(pts):
        if not isinstance(p, dict) or not {"label", "pos"} <= set(p) <= {
            "label",
            "pos",
            "use",
        }:
            raise XrError(400, "bad calib")
        label, pos = p["label"], p["pos"]
        if not isinstance(label, str) or len(label) > 400:
            raise XrError(400, "bad calib")
        use = p.get("use", (i < CALIB_USE_MAX) if any_use else True)
        if not isinstance(use, bool):
            raise XrError(400, "bad calib")
        if not isinstance(pos, list) or len(pos) != 3:
            raise XrError(400, "bad calib")
        pout = []
        for x in pos:
            if not _num(x) or abs(x) > POS_MAX:
                raise XrError(400, "bad calib")
            pout.append(_rounded(x, 4))
        # unique within the room, case-insensitively: a repeat gets " 2", " 3"
        base = _point_name(label)
        name, k = base, 2
        while name.lower() in seen:
            suf = f" {k}"
            name = base[: LIMITS["name"] - len(suf)] + suf
            k += 1
        if name:
            seen.add(name.lower())
        row = {"label": name, "pos": pout}
        if any_use:
            row["use"] = use
        out.append(row)
    # at most CALIB_USE_MAX frame points (the first ones); later ones are reference points
    if sum(1 for r in out if r.get("use", True)) > CALIB_USE_MAX:
        n = 0
        for r in out:
            u = r.get("use", True)
            n += 1 if u else 0
            r["use"] = bool(u) and n <= CALIB_USE_MAX
    frame = [r for r in out if r.get("use", True)]
    if len(frame) < 2:
        raise XrError(400, "bad calib")
    for i in range(len(frame)):
        for j in range(i + 1, len(frame)):
            a, b = frame[i]["pos"], frame[j]["pos"]
            if math.sqrt(sum((a[k] - b[k]) ** 2 for k in range(3))) < 0.2:
                raise XrError(400, "bad calib")
    return {"points": out, "created": c["created"]}


def _norm_room_aligned(a):
    if a is None:
        return None
    base = {"at", "strategy", "residual_cm", "floor_dy_cm", "device"}
    # `approx` (optional bool) flags a provisional two-point alignment; stored only when true
    # `preset` (optional id) records which alignment preset produced it; absent = the default
    # `tilt` (optional [rx, rz] degrees, |tilt| <= 5) is the room's tilt prior; stored only when
    # given
    if not isinstance(a, dict) or not base <= set(a) <= base | {"approx", "preset", "tilt"}:
        raise XrError(400, "bad aligned")
    tilt = a.get("tilt")
    if tilt is not None and not (
        isinstance(tilt, list)
        and len(tilt) == 2
        and all(_num(v) for v in tilt)
        and math.hypot(tilt[0], tilt[1]) <= 5
    ):
        raise XrError(400, "bad aligned")
    if a.get("preset") is not None and not (
        isinstance(a["preset"], str) and PRESET_ID_RE.match(a["preset"])
    ):
        raise XrError(400, "bad aligned")
    if "approx" in a and not isinstance(a["approx"], bool):
        raise XrError(400, "bad aligned")
    if not _iso_ok(a["at"]):
        raise XrError(400, "bad aligned")
    if not isinstance(a["strategy"], str) or a["strategy"] not in STRATEGIES:
        raise XrError(400, "bad aligned")
    res, dy = a["residual_cm"], a["floor_dy_cm"]
    if res is not None and (not _num(res) or not (0 <= res <= 1000)):
        raise XrError(400, "bad aligned")
    if dy is not None and (not _num(dy) or abs(dy) > 1000):
        raise XrError(400, "bad aligned")
    dev = a["device"]
    if not _clean_str(dev, 8):
        raise XrError(400, "bad aligned")
    out = {
        "at": a["at"],
        "strategy": a["strategy"],
        "residual_cm": None if res is None else _rounded(res, 4),
        "floor_dy_cm": None if dy is None else _rounded(dy, 4),
        "device": dev,
    }
    if a.get("approx") is True:
        out["approx"] = True
    if a.get("preset"):
        out["preset"] = a["preset"]
    if tilt is not None:
        out["tilt"] = [_rounded(tilt[0], 4), _rounded(tilt[1], 4)]
    return out


def _norm_room_presets(p):
    """The extra alignment presets: [{id, name, points, created}], at most PRESET_MAX - 1, each
    2..PRESET_POINTS points."""
    if p is None:
        return []
    if not isinstance(p, list) or len(p) > PRESET_MAX - 1:
        raise XrError(400, "bad presets")
    out, ids, names = [], set(), {"default"}
    for e in p:
        if not isinstance(e, dict) or set(e) != {"id", "name", "points", "created"}:
            raise XrError(400, "bad presets")
        pid = e["id"]
        if not isinstance(pid, str) or not PRESET_ID_RE.match(pid) or pid in ids:
            raise XrError(400, "bad presets")
        name = _point_name(e["name"]) if isinstance(e["name"], str) else ""
        if not name or name.casefold() in names:
            raise XrError(400, "bad presets")
        pts = e["points"]
        if not isinstance(pts, list) or len(pts) > PRESET_POINTS:
            raise XrError(400, "bad presets")
        try:
            calib = _norm_room_calib({"points": pts, "created": e["created"]})
        except XrError:
            raise XrError(400, "bad presets") from None
        ids.add(pid)
        names.add(name.casefold())
        out.append(
            {"id": pid, "name": name, "points": calib["points"], "created": calib["created"]}
        )
    return out


# What the two-point alignment learned about where the stored points really are: {preset id: {point
# index: {"s": samples, "h": held}}}; a sample is {d: [dx, dy, dz] metres in the ROOM frame
# (confirmed - predicted), pair: [i, j] the two points the frame came from, at: iso}.
LEARN_MAX_SAMPLES = 5
LEARN_MAX_M = 2.0
LEARN_FIRST_POINT = 2


def _norm_learn_sample(e):
    if not isinstance(e, dict) or set(e) != {"d", "pair", "at"}:
        raise XrError(400, "bad learn")
    d, pair = e["d"], e["pair"]
    if (
        not isinstance(d, list)
        or len(d) != 3
        or any(
            isinstance(v, bool)
            or not isinstance(v, (int, float))
            or not math.isfinite(v)
            or abs(v) > LEARN_MAX_M
            for v in d
        )
    ):
        raise XrError(400, "bad learn")
    if (
        not isinstance(pair, list)
        or len(pair) != 2
        or any(
            isinstance(v, bool) or not isinstance(v, int) or v < 0 or v >= PRESET_POINTS
            for v in pair
        )
    ):
        raise XrError(400, "bad learn")
    if not _iso_ok(e["at"]):
        raise XrError(400, "bad learn")
    return {"d": [_rounded(v, 4) for v in d], "pair": list(pair), "at": e["at"]}


def _norm_room_learn(v):
    """room.learn; None / {} = nothing learned (the key is then not stored: byte-identical to a room
    that never learned)."""
    if v is None or v == {}:
        return None
    if not isinstance(v, dict) or len(v) > PRESET_MAX:
        raise XrError(400, "bad learn")
    out = {}
    for pid, pts in v.items():
        if (
            not isinstance(pid, str)
            or not (pid == "default" or PRESET_ID_RE.match(pid))
            or not isinstance(pts, dict)
            or len(pts) > PRESET_POINTS
        ):
            raise XrError(400, "bad learn")
        po = {}
        for k, ent in pts.items():
            if (
                not isinstance(k, str)
                or not k.isdigit()
                or not (LEARN_FIRST_POINT <= int(k) < PRESET_POINTS)
                or not isinstance(ent, dict)
                or not set(ent) <= {"s", "h"}
            ):
                raise XrError(400, "bad learn")
            s_list = ent.get("s", [])
            if not isinstance(s_list, list) or len(s_list) > LEARN_MAX_SAMPLES:
                raise XrError(400, "bad learn")
            one = {"s": [_norm_learn_sample(x) for x in s_list]}
            if ent.get("h") is not None:
                one["h"] = _norm_learn_sample(ent["h"])
            if one["s"] or "h" in one:
                po[k] = one
        if po:
            out[pid] = po
    return out or None


def _norm_room_manual(m):
    """The hand-alignment offset in room coordinates on top of the restored frame."""
    if m is None:
        return None
    if not isinstance(m, dict) or set(m) != {"pos", "yaw", "at", "device"}:
        raise XrError(400, "bad manual")
    if not _num(m["yaw"]) or abs(m["yaw"]) > 3.1416:
        raise XrError(400, "bad manual")
    if not _iso_ok(m["at"]):
        raise XrError(400, "bad manual")
    dev = m["device"]
    if not _clean_str(dev, 8):
        raise XrError(400, "bad manual")
    return {
        "pos": _room_pos(m["pos"], "bad manual"),
        "yaw": _rounded(m["yaw"], 5),
        "at": m["at"],
        "device": dev,
    }


def _norm_room_anchors(a) -> list:
    if not isinstance(a, list) or len(a) > LIMITS["room_anchors"]:
        raise XrError(400, "bad anchors")
    out, seen = [], set()
    for x in a:
        if not isinstance(x, dict) or set(x) != {
            "id",
            "handle",
            "pos",
            "rot",
            "created",
        }:
            raise XrError(400, "bad anchors")
        aid, handle, created = x["id"], x["handle"], x["created"]
        if not isinstance(aid, str) or not ANCHOR_ID_RE.match(aid) or aid in seen:
            raise XrError(400, "bad anchors")
        seen.add(aid)
        if not isinstance(handle, str) or not HANDLE_RE.match(handle):
            raise XrError(400, "bad anchors")
        if not _iso_ok(created):
            raise XrError(400, "bad anchors")
        out.append(
            {
                "id": aid,
                "handle": handle,
                "pos": _room_pos(x["pos"], "bad anchors"),
                "rot": _room_rot(x["rot"], "bad anchors"),
                "created": created,
            }
        )
    return out


def _norm_room_fingerprint(fp) -> dict:
    if not isinstance(fp, dict) or set(fp) != {"floor_y", "stage", "bounds"}:
        raise XrError(400, "bad fingerprint")
    floor, stage, bounds = fp["floor_y"], fp["stage"], fp["bounds"]
    if floor is not None and (not _num(floor) or abs(floor) > POS_MAX):
        raise XrError(400, "bad fingerprint")
    nstage = None if stage is None else _room_pose(stage, "bad fingerprint")
    nbounds = None
    if bounds is not None:
        if not isinstance(bounds, dict) or set(bounds) != {"area", "perim", "n"}:
            raise XrError(400, "bad fingerprint")
        area, perim, n = bounds["area"], bounds["perim"], bounds["n"]
        if not _num(area) or not (0 <= area <= 10000):
            raise XrError(400, "bad fingerprint")
        if not _num(perim) or not (0 <= perim <= 1000):
            raise XrError(400, "bad fingerprint")
        if isinstance(n, bool) or not isinstance(n, int) or not (0 <= n <= 256):
            raise XrError(400, "bad fingerprint")
        nbounds = {
            "area": _rounded(area, 4),
            "perim": _rounded(perim, 4),
            "n": n,
        }
    return {
        "floor_y": None if floor is None else _rounded(floor, 4),
        "stage": nstage,
        "bounds": nbounds,
    }


def _norm_room_tests(t) -> list:
    if not isinstance(t, list) or len(t) > LIMITS["room_tests"]:
        raise XrError(400, "bad tests")
    out = []
    for x in t:
        if not isinstance(x, dict) or set(x) != {
            "at",
            "restart",
            "strategy",
            "residual_cm",
            "rows",
        }:
            raise XrError(400, "bad tests")
        at, restart, strategy = x["at"], x["restart"], x["strategy"]
        if not _iso_ok(at):
            raise XrError(400, "bad tests")
        if not isinstance(restart, str) or restart not in RESTARTS:
            raise XrError(400, "bad tests")
        if strategy is not None and (not isinstance(strategy, str) or strategy not in STRATEGIES):
            raise XrError(400, "bad tests")
        res = x["residual_cm"]
        if res is not None and not _num(res):
            raise XrError(400, "bad tests")
        rows = x["rows"]
        if not isinstance(rows, list) or len(rows) > LIMITS["room_test_rows"]:
            raise XrError(400, "bad tests")
        nrows = []
        for r in rows:
            if not isinstance(r, dict) or set(r) != {"id", "cm", "deg"}:
                raise XrError(400, "bad tests")
            rid, cm, deg = r["id"], r["cm"], r["deg"]
            if not isinstance(rid, str) or not OBJ_ID_RE.match(rid):
                raise XrError(400, "bad tests")
            if not _num(cm) or not (0 <= cm <= 10000):
                raise XrError(400, "bad tests")
            if not _num(deg) or not (0 <= deg <= 180):
                raise XrError(400, "bad tests")
            nrows.append({"id": rid, "cm": _rounded(cm, 4), "deg": _rounded(deg, 4)})
        out.append(
            {
                "at": at,
                "restart": restart,
                "strategy": strategy,
                "residual_cm": None if res is None else _rounded(res, 4),
                "rows": nrows,
            }
        )
    return out


PLACE_KIND_RE = re.compile(r"^[a-z][a-z0-9-]{0,31}$")


def _norm_room_places(p) -> dict:
    # pinned UI panel places in room coordinates: kind -> {pos, rot, w?}
    if not isinstance(p, dict) or len(p) > 16:
        raise XrError(400, "bad places")
    out = {}
    for kind, v in p.items():
        if not isinstance(kind, str) or not PLACE_KIND_RE.match(kind):
            raise XrError(400, "bad place kind")
        if not isinstance(v, dict) or set(v) - {"pos", "rot", "w"}:
            raise XrError(400, "bad place")
        if "pos" not in v or "rot" not in v:
            raise XrError(400, "bad place")
        pos = v["pos"]
        if not isinstance(pos, list) or len(pos) != 3:
            raise XrError(400, "bad place")
        pout = []
        for x in pos:
            if not _num(x) or abs(x) > POS_MAX:
                raise XrError(400, "bad place")
            pout.append(_rounded(x, 4))
        rot = v["rot"]
        if not isinstance(rot, list) or len(rot) != 4:
            raise XrError(400, "bad place")
        vals = []
        for x in rot:
            if not _num(x):
                raise XrError(400, "bad place")
            vals.append(float(x))
        norm = math.hypot(*vals)
        if not (0.9 <= norm <= 1.1):
            raise XrError(400, "bad place")
        row = {"pos": pout, "rot": [_rounded(x / norm, 5) for x in vals]}
        if "w" in v:
            w = v["w"]
            if not _num(w) or not (0.1 <= w <= 4):
                raise XrError(400, "bad place")
            row["w"] = _rounded(w, 4)
        out[kind] = row
    return out
