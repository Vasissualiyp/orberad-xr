"""The server points other plugins may add to (`api.points.contribute("xr.tuning", ...)`)."""

from __future__ import annotations

import json
import logging
import math
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any

from orberad.kernel.errors import PointError

from orberad_xr.roomfields import OBJ_KINDS
from orberad_xr.store import LIMITS
from orberad_xr.tuning import OWN_PREFIXES

log = logging.getLogger("orberad.xr")

# as the browser's table takes them (tuning/tune.js addTable)
KEY_RE = re.compile(r"[a-z][a-zA-Z0-9]*\.[a-zA-Z][a-zA-Z0-9]*")
# as the browser's registry takes them (kinds/kinds.js registerKind)
KIND_RE = re.compile(r"[a-z][a-z0-9]{1,15}")
SESSION_BYTES = 1024


@dataclass(frozen=True)
class TuningRange:
    """The range of one Tuning slider of another plugin: a saved value is clamped into it."""

    owner: str
    key: str
    lo: float
    hi: float


def check_range(item: Any, owner: str) -> None:
    if item.owner != owner:
        raise PointError(f"xr.tuning: {owner} contributed an item of {item.owner}")
    if not isinstance(item.key, str) or not KEY_RE.fullmatch(item.key):
        raise PointError(f"xr.tuning: {owner}: a key is <prefix>.<field>, not {item.key!r}")
    if item.key.split(".")[0] in OWN_PREFIXES:
        raise PointError(f"xr.tuning: {owner}: {item.key} has a prefix of the headset itself")
    if not all(math.isfinite(x) for x in (item.lo, item.hi)) or not item.lo < item.hi:
        raise PointError(f"xr.tuning: {owner}: {item.key} needs finite lo < hi")


@dataclass(frozen=True)
class RoomKind:
    """A kind of room object of another plugin: the room store takes its objects while it is here.

    `check_ext(ext) -> dict` cleans one object's own data or raises ValueError. `check_room(rows,
    by_kind)` looks at all objects of the kind together (limits per room, links between objects) and
    may change their `ext`, or raises ValueError. Both run inside a room save: keep them quick.
    """

    owner: str
    kind: str
    check_ext: Callable[[Any], dict] | None = None
    max_bytes: int = 2048
    check_room: Callable[[list, dict], None] | None = None


@dataclass(frozen=True)
class SessionContext:
    """What a session field may depend on: the asking device and whether it only reads."""

    device: str
    read_only: bool


@dataclass(frozen=True)
class SessionField:
    """Flags of a plugin on the headset's listing, `x[owner]`. It runs on every listing."""

    owner: str
    fn: Callable[[SessionContext], dict]


@dataclass
class Plugged:
    """What other plugins gave the server, filled once every plugin is in."""

    kinds: dict[str, RoomKind] = field(default_factory=dict)
    fields: dict[str, SessionField] = field(default_factory=dict)


def check_kind(item: Any, owner: str) -> None:
    if item.owner != owner:
        raise PointError(f"xr.room_kinds: {owner} contributed an item of {item.owner}")
    kind = item.kind
    if not isinstance(kind, str) or not KIND_RE.fullmatch(kind) or kind in OBJ_KINDS:
        raise PointError(f"xr.room_kinds: {owner}: not a kind name: {kind!r}")
    for fn in (item.check_ext, item.check_room):
        if fn is not None and not callable(fn):
            raise PointError(f"xr.room_kinds: {owner}: {kind}: a check is a function")
    size = item.max_bytes
    if type(size) is not int or not 0 < size <= LIMITS["room_bytes"]:
        raise PointError(f"xr.room_kinds: {owner}: {kind}: bad max_bytes")


def check_field(item: Any, owner: str) -> None:
    if item.owner != owner:
        raise PointError(f"xr.session_fields: {owner} contributed an item of {item.owner}")
    if not callable(item.fn):
        raise PointError(f"xr.session_fields: {owner}: fn is a function")


def session_values(fields: Mapping[str, SessionField], device: str, read_only: bool) -> dict:
    """`x` of the listing. A field that fails, or answers anything but a small JSON object, is left
    out and the log names its plugin."""
    out = {}
    ctx = SessionContext(device, read_only)
    for owner, item in fields.items():
        try:
            value = item.fn(ctx)
            if not isinstance(value, dict):
                raise TypeError("not an object")
            text = json.dumps(value, ensure_ascii=False, allow_nan=False)
            if len(text.encode()) > SESSION_BYTES:
                raise ValueError(f"over {SESSION_BYTES} bytes")
        except Exception:
            log.warning("xr: the session field of %s is left out", owner, exc_info=True)
            continue
        out[owner] = json.loads(text)
    return out
