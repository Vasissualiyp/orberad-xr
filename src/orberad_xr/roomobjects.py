"""The objects of a saved room: the headset's own shapes and the kinds of other plugins.

An object of a kind that no installed plugin registers is kept exactly as it is stored: a request
may not make or change one, and leaving it out does not remove it.
"""

from __future__ import annotations

import copy
import json
import logging

from orberad_xr.roomfields import (
    OBJ_ID_RE,
    OBJ_KINDS,
    _clean_str,
    _iso_ok,
    _room_pos,
    _room_rot,
)
from orberad_xr.store import LIMITS, XrError

log = logging.getLogger("orberad.xr")


def _clean_ext(kind, ext) -> dict:
    """The data of one object as its kind cleans it: a JSON object of at most `max_bytes`."""
    try:
        cleaned = ext if kind.check_ext is None else kind.check_ext(copy.deepcopy(ext))
        if not isinstance(cleaned, dict):
            raise TypeError("ext is not an object")
        text = json.dumps(cleaned, ensure_ascii=False, allow_nan=False)
        if len(text.encode()) > kind.max_bytes:
            raise ValueError("ext is too large")
    except Exception:
        log.warning("xr: the ext of a %s object is refused", kind.kind, exc_info=True)
        raise XrError(400, "bad objects") from None
    return json.loads(text)


def _check_rows(kinds, rows_by_kind: dict) -> None:
    """Each kind's look at all its objects together; only their `ext` may change.

    An `ext` goes back to the object with the same id. A look that answers another set of objects
    refuses the save.
    """
    for name, rows in rows_by_kind.items():
        kind = kinds[name]
        if kind.check_room is None:
            continue
        seen = {k: copy.deepcopy(v) for k, v in rows_by_kind.items()}
        try:
            kind.check_room(seen[name], seen)
            answered = seen[name]
            changed = {row["id"]: row["ext"] for row in answered}
            if len(answered) != len(rows) or set(changed) != {row["id"] for row in rows}:
                raise ValueError("check_room answered another set of objects")
        except Exception:
            log.warning("xr: the %s objects of a room are refused", name, exc_info=True)
            raise XrError(400, "bad objects") from None
        for row in rows:
            row["ext"] = _clean_ext(kind, changed[row["id"]])


def _keep_absent(o: list, stored: list, kinds) -> list:
    """Stored objects of a kind whose plugin is gone go back where the request left them out."""
    given = [x.get("id") for x in o if isinstance(x, dict) and _absent(x, kinds)]
    out = list(o)
    for i, row in enumerate(stored):
        if _absent(row, kinds) and row.get("id") not in given:
            out.insert(min(i, len(out)), row)
    return out


def _absent(row, kinds) -> bool:
    kind = row.get("kind") if isinstance(row, dict) else None
    return isinstance(kind, str) and kind not in OBJ_KINDS and kind not in kinds


def _norm_room_objects(o, kinds=None, stored=None) -> list:
    """`kinds`: the registered RoomKinds by name; `stored`: the room's objects before this save."""
    kinds = kinds or {}
    stored = stored if isinstance(stored, list) else []
    if not isinstance(o, list) or len(o) > LIMITS["room_objects"]:
        raise XrError(400, "bad objects")
    o = _keep_absent(o, stored, kinds)
    if len(o) > LIMITS["room_objects"]:
        raise XrError(400, "bad objects")
    base_keys = {"id", "kind", "n", "pos", "rot", "created", "label", "ref"}
    out, seen_id, seen_n = [], set(), set()
    rows_by_kind: dict = {}
    for given in o:
        x = given
        if not isinstance(x, dict):
            raise XrError(400, "bad objects")
        kind = x.get("kind")
        if not isinstance(kind, str):
            raise XrError(400, "bad objects")
        # an object of a kind whose plugin is gone is taken only exactly as it is stored
        absent = _absent(x, kinds)
        if absent and x not in stored:
            raise XrError(400, "bad objects")
        if absent:
            x = stored[stored.index(x)]
        is_ext = kind in kinds
        if not absent and set(x) != (base_keys | ({"ext"} if is_ext else set())):
            raise XrError(400, "bad objects")
        oid, n = x.get("id"), x.get("n")
        if not isinstance(oid, str) or not OBJ_ID_RE.match(oid) or oid in seen_id:
            raise XrError(400, "bad objects")
        seen_id.add(oid)
        if isinstance(n, bool) or not isinstance(n, int) or not (1 <= n <= 99) or n in seen_n:
            raise XrError(400, "bad objects")
        seen_n.add(n)
        if absent:
            out.append(copy.deepcopy(x))
            continue
        created, label, ref = x["created"], x["label"], x["ref"]
        if not _iso_ok(created):
            raise XrError(400, "bad objects")
        if not _clean_str(label, LIMITS["name"]):
            raise XrError(400, "bad objects")
        if not isinstance(ref, bool):
            raise XrError(400, "bad objects")
        row = {
            "id": oid,
            "kind": kind,
            "n": n,
            "pos": _room_pos(x["pos"], "bad objects"),
            "rot": _room_rot(x["rot"], "bad objects"),
            "created": created,
            "label": label,
            "ref": ref,
        }
        if is_ext:
            row["ext"] = _clean_ext(kinds[kind], x["ext"])
            rows_by_kind.setdefault(kind, []).append(row)
        out.append(row)
    _check_rows(kinds, rows_by_kind)
    return out
