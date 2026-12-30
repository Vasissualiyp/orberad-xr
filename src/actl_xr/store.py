"""The layout store: one JSON file in the plugin's state directory, locked, with expect_rev, 0600.

Layouts are metres, right-handed, +y up, origin on the floor under the user at session start, user
facing -z. Every stored position is a place {pos, rot, space}; v1 writes only "local-floor" but the
shape already carries anchor/calib spaces.
"""

from __future__ import annotations

import contextlib
import fcntl
import json
import math
import os
import re
import tempfile
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from agentctl_core.kernel.errors import StoreError
from agentctl_core.kernel.store import JsonStore

FILE = "web-xr"  # <state>/plugins/xr/web-xr.json
LIMITS = {
    "layouts": 8,
    "panels": 6,
    "groups": 100,
    "agents": 300,
    "bytes": 32768,
    "probes": 20,
    "probe_bytes": 32768,  # raised from 24576 for the probe's `rooms` block
    "probe_log": 60,
    "probe_log_width": 160,
    "name": 40,
    "anchors": 64,
    "pulled": 24,
    "projects": 100,  # project head offsets inside a group
    "movesets": 4,  # per report
    "moveset_keep": 30,  # files kept (newest by mtime)
    "moveset_rows": 3700,  # 60 s at 30 Hz with room
    "moveset_bytes": 240000,  # JSON of one moveset's rows
    "moveset_name": 40,
    "moveset_dur_ms": 125000,
    "shot_keep": 30,  # shots kept (newest by mtime)
    "shot_bytes": 600000,  # the image
    "shot_b64": 820000,  # its base64 in the body
    "shot_side": 4096,  # longest side in pixels
    "shot_name": 40,
    "shot_per_min": 12,  # per device
    "shot_meta_bytes": 4096,
    "rooms": 12,
    "room_objects": 48,
    "room_anchors": 16,
    "room_tests": 10,
    "room_test_rows": 48,
    "room_bytes": 32768,  # raised from 16384: ext objects are ~230 B each
    "room_forget": 64,
    "calib_points": 12,  # named points (the frame's 2-3 plus named reference points); was 4
}
PROBE_KEYS = ("probes", "probe_bytes", "probe_log", "probe_log_width")
LAYOUT_ID_RE = re.compile(r"^x-[0-9a-f]{8}$")
PANEL_ID_RE = re.compile(r"^q-[0-9a-f]{6}$")
GID_RE = re.compile(r"^(g-[A-Za-z0-9_.-]{1,64}|_ungrouped)$")
PROJECT_RE = re.compile(r"^p-[A-Za-z0-9_.-]{1,64}$")
AGENT_RE = re.compile(r"^[^/\s]{1,100}/[^\s]{1,150}$")
SPACE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
ROOM_ID_RE = re.compile(r"^r-[0-9a-f]{8}$")


class XrError(Exception):
    def __init__(self, status: int, message: str, **extra):
        super().__init__(message)
        self.status, self.extra = status, extra


def empty() -> dict:
    return {"v": 1, "rev": 0, "layouts": {}, "order": [], "active": {}}


def _stamp() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _now() -> str:
    """The time of a probe report, a moveset or a screenshot."""
    return datetime.now(UTC).isoformat()


def _num(v) -> bool:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return False
    try:
        return math.isfinite(v)
    except (OverflowError, TypeError):
        return False


def _rounded(v, n: int):
    x = round(float(v), n)
    return 0.0 if x == 0 else x


def _shape(d) -> bool:
    if not isinstance(d, dict) or d.get("v") != 1:
        return False
    rev = d.get("rev")
    if isinstance(rev, bool) or not isinstance(rev, int) or rev < 0:
        return False
    layouts = d.get("layouts")
    if not isinstance(layouts, dict):
        return False
    order = d.get("order")
    if not isinstance(order, list) or any(not isinstance(x, str) for x in order):
        return False
    active = d.get("active")
    if not isinstance(active, dict) or any(
        not isinstance(k, str) or not isinstance(v, str) for k, v in active.items()
    ):
        return False
    return all(_layout_shape(lid, lay) for lid, lay in layouts.items())


def _layout_shape(lid, lay) -> bool:
    if not isinstance(lid, str) or not isinstance(lay, dict):
        return False
    if lay.get("id") != lid or not isinstance(lay.get("name"), str):
        return False
    lrev = lay.get("rev")
    if isinstance(lrev, bool) or not isinstance(lrev, int):
        return False
    for k in ("updated", "updated_by"):
        if not isinstance(lay.get(k), str):
            return False
    if not isinstance(lay.get("home"), dict):
        return False
    if not isinstance(lay.get("background"), str):
        return False
    for k in ("groups", "agents", "anchors"):
        if not isinstance(lay.get(k), dict):
            return False
    return isinstance(lay.get("panels"), list)


def load(js: JsonStore) -> dict:
    """Missing, unreadable or wrong shape -> empty(); a file of the wrong shape is left untouched
    until the next write (one that is not JSON at all is set aside by the store)."""
    try:
        d = js.read()
    except StoreError:
        return empty()
    return d if _shape(d) else empty()


def _write(js: JsonStore, store: dict):
    js.write(store)


@contextmanager
def _locked(p: Path):
    p.parent.mkdir(parents=True, exist_ok=True)
    lp = p.with_suffix(".lock")
    fd = os.open(lp, os.O_CREAT | os.O_RDWR, 0o600)
    try:
        os.fchmod(fd, 0o600)
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        try:
            fcntl.flock(fd, fcntl.LOCK_UN)
        finally:
            os.close(fd)


def _write_path(p: Path, text: str):
    _write_bytes(p, text.encode("utf-8"))


def _write_bytes(p: Path, data: bytes):
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(p.parent), prefix="." + p.name + ".")
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, p)
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(tmp)
        raise


def _read_json(p: Path, cap: int):
    """The value in a plain file of at most `cap` bytes, or None. The state folder may hold
    anything: a link, a directory, a pipe or a huge file is not read."""
    try:
        if p.is_symlink() or not p.is_file() or p.stat().st_size > cap:
            return None
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError, RecursionError):
        return None


def _json_files(d: Path, cap: int) -> list:
    """(path, value) of every readable *.json file of a folder, oldest first."""
    found = []
    try:
        for f in d.glob("*.json"):
            with contextlib.suppress(OSError):
                found.append((f.lstat().st_mtime, f))
    except OSError:
        return []
    out = []
    for _, f in sorted(found):
        value = _read_json(f, cap)
        if value is not None:
            out.append((f, value))
    return out
