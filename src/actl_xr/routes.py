"""The routes under /api/x/xr/: layouts in metres, rooms, probe reports and screenshots, one owner.

Core's pipeline has checked the device, the role, CSRF, the body size and the rate before a handler
runs.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import Any

from agentctl_core.kernel.contrib import Policy, Route
from agentctl_core.kernel.store import JsonStore
from agentctl_core.kernel.types import Event
from agentctl_core.web.http import HttpError, Request

from actl_xr import layouts, points, probes, rooms, settings, shots, tuning
from actl_xr.store import LAYOUT_ID_RE, ROOM_ID_RE, XrError

BASE = "/api/x/xr"
RATE = "xr"
CHANGED = "xr.changed"
MAX_BODY = 256 * 1024
SHOT_BODY = 900 * 1024
LAYOUT_FIELDS = {
    "expect_rev",
    "name",
    "home",
    "background",
    "groups",
    "agents",
    "projects",
    "panels",
    "anchors",
    "calib",
    "pulled",
}
CODES = {
    400: "bad_request",
    403: "denied",
    404: "not_found",
    409: "stale",
    413: "too_large",
    429: "rate",
}


def device_of(req: Request) -> str:
    return (req.device.id if req.device else "")[:8]


def read_only(req: Request) -> bool:
    return req.device is None or req.device.role != "owner"


def _no_unknown(body: dict, allowed):
    if any(k not in allowed for k in body):
        raise HttpError(400, "bad_request", "unknown field")


def _layout_id(req: Request) -> str:
    lid = req.params.get("id")
    if not isinstance(lid, str) or not LAYOUT_ID_RE.match(lid):
        raise HttpError(404, "not_found", "no such layout")
    return lid


def _room_id(req: Request) -> str:
    rid = req.params.get("id")
    if not isinstance(rid, str) or not ROOM_ID_RE.match(rid):
        raise HttpError(404, "not_found", "no such room")
    return rid


def _answer_errors(handler: Callable[[Request], Any]) -> Callable[[Request], Any]:
    def run(req: Request) -> Any:
        try:
            return handler(req)
        except XrError as exc:
            code = CODES.get(exc.status, "bad_request")
            raise HttpError(exc.status, code, str(exc), **exc.extra) from None

    return run


def _body(req: Request) -> dict:
    return req.json if isinstance(req.json, dict) else {}


def _room_routes(
    js: JsonStore, plugged: points.Plugged, notify: Callable, post: Callable
) -> list[Route]:
    def create(req: Request) -> Any:
        body = _body(req)
        _no_unknown(body, {"name"})
        room = rooms.room_create(js, body.get("name"), device_of(req))
        notify(req, "room-create", room["id"], room["rev"])
        return room

    def save(req: Request) -> Any:
        rid = _room_id(req)
        body = _body(req)
        _no_unknown(body, {"expect_rev", *rooms.ROOM_KEYS})
        room = rooms.room_save(js, rid, body, device_of(req), plugged.kinds)
        notify(req, "room-save", room["id"], room["rev"])
        return room

    def delete(req: Request) -> Any:
        rid = _room_id(req)
        _no_unknown(_body(req), set())
        res = rooms.room_delete(js, rid, device_of(req))
        notify(req, "room-delete", rid)
        return res

    def select(req: Request) -> Any:
        body = _body(req)
        _no_unknown(body, {"id"})
        res = rooms.room_select(js, body.get("id"), device_of(req))
        if res is None:
            return {"room": None, "travel": False}
        notify(req, "room-select", res.get("room"))
        return res

    def forget(req: Request) -> Any:
        body = _body(req)
        _no_unknown(body, {"handles"})
        return rooms.room_forget_clear(js, body.get("handles"), device_of(req))

    return [
        post("/rooms", create, "xr.room.create"),
        post("/rooms/{id}", save, "xr.room.save"),
        post("/rooms/{id}/delete", delete, "xr.room.delete"),
        post("/room", select, "xr.room.select"),
        post("/room-forget", forget, "xr.room.forget"),
    ]


def _upload_routes(js: JsonStore, values: Mapping[str, Any], post: Callable) -> list[Route]:
    """What the headset page sends for later reading (`actl xr`): no route gives it back."""

    def probe(req: Request) -> Any:
        body = _body(req)
        _no_unknown(body, {"report"})
        row = probes.add_probe(
            js.path.parent,
            body.get("report"),
            device_of(req),
            settings.keep(values, "probes_keep"),
            settings.keep(values, "movesets_keep"),
        )
        return {"ok": True, "ts": row["ts"]}

    def shot(req: Request) -> Any:
        body = _body(req)
        _no_unknown(body, {"id", "name", "meta", "image", "fmt"})
        res = shots.add_shot(
            js.path.parent, body, device_of(req), settings.keep(values, "shots_keep")
        )
        return {"ok": True, "id": res["id"], "bytes": res.get("bytes")}

    return [
        post("/probe", probe, "xr.probe"),
        post("/shot", shot, "xr.shot", SHOT_BODY),
    ]


def build(
    js: JsonStore,
    bus: Any,
    values: Mapping[str, Any],
    adapters: Mapping[str, tuple],
    plugged: points.Plugged,
) -> list[Route]:
    """`adapters` and `plugged` are read at each request: the caller fills them once every plugin
    is in."""

    def notify(req: Request, kind: str, lid: str | None = None, rev: int | None = None) -> None:
        data = {"kind": kind, "id": lid, "rev": rev, "device": device_of(req)}
        bus.publish(Event(CHANGED, data, origin="plugin:xr"))

    def listing(req: Request) -> Any:
        return settings.listing(js, device_of(req), read_only(req), values, adapters, plugged)

    def create(req: Request) -> Any:
        body = _body(req)
        _no_unknown(body, {"name", "copy"})
        lay = layouts.create(js, body.get("name"), body.get("copy"), device_of(req))
        notify(req, "create", lay["id"], lay["rev"])
        return lay

    def set_active(req: Request) -> Any:
        body = _body(req)
        _no_unknown(body, {"id"})
        active = layouts.set_active(js, body.get("id"), device_of(req))
        notify(req, "active", active)
        return {"active": active}

    def save(req: Request) -> Any:
        lid = _layout_id(req)
        body = _body(req)
        _no_unknown(body, LAYOUT_FIELDS)
        lay = layouts.save(js, lid, body, device_of(req))
        notify(req, "save", lay["id"], lay["rev"])
        return lay

    def delete(req: Request) -> Any:
        lid = _layout_id(req)
        _no_unknown(_body(req), set())
        res = layouts.delete(js, lid, device_of(req))
        notify(req, "delete", lid)
        return res

    def save_tuning(req: Request) -> Any:
        body = _body(req)
        _no_unknown(body, {"expect_rev", "values"})
        res = tuning.tuning_save(js, body, device_of(req), adapters)
        notify(req, "tuning", None, res["rev"])
        return res

    def post(path: str, handler: Callable, audit: str, max_body: int = MAX_BODY) -> Route:
        policy = Policy(rate=RATE, audit=audit, audit_text=False, max_body=max_body)
        return Route("POST", BASE + path, _answer_errors(handler), policy)

    return [
        # core wants a plugin's routes below /api/x/<id>/, hence the slash
        Route(
            "GET",
            BASE + "/",
            _answer_errors(listing),
            Policy(role="viewer", rate=RATE, body="none"),
        ),
        post("/layouts", create, "xr.create"),
        post("/layouts/{id}", save, "xr.save"),
        post("/layouts/{id}/delete", delete, "xr.delete"),
        post("/active", set_active, "xr.active"),
        post("/tuning", save_tuning, "xr.tuning"),
        *_room_routes(js, plugged, notify, post),
        *_upload_routes(js, values, post),
    ]
