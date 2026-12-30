"""The movement recorder's movesets: they travel with a probe report and are stored one file each,
<state>/plugins/xr/xr-movesets/<id>.json.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from orberad_xr.layouts import _dev
from orberad_xr.store import LIMITS, _json_files, _locked, _now, _num, _write_path

MOVESETS = "xr-movesets"
MOVESET_NF = 31  # integers per row (static/input/rec.js FIELDS)
MOVESET_FIELDS = ["t", "hx", "hy", "hz", "hyaw"] + [
    s + f
    for s in ("l", "r")
    for f in ("src", "x", "y", "z", "qx", "qy", "qz", "qw", "btn", "sx", "sy", "trig", "grip")
]
MOVESET_ID_RE = re.compile(r"^[a-z0-9]{4,24}$")
AIM_NAMES = ("ray", "gravity", "alyx")
FILE_CAP = 1_000_000  # a stored moveset is its rows (moveset_bytes) and a few KB


def movesets_dir(root: Path) -> Path:
    return root / MOVESETS


def _moveset_name(v) -> str:
    t = "".join(ch if ch.isprintable() else " " for ch in str(v if v is not None else ""))
    return " ".join(t.split())[: LIMITS["moveset_name"]].strip()


def _moveset_marks(v) -> list:
    """[[ms, text], ...]: at most 50, text cleaned to 60 chars; junk entries are dropped."""
    out = []
    for e in v if isinstance(v, list) else []:
        if (
            isinstance(e, list)
            and len(e) == 2
            and isinstance(e[0], int)
            and not isinstance(e[0], bool)
            and 0 <= e[0] <= LIMITS["moveset_dur_ms"]
        ):
            t = _moveset_name(e[1])[:60]
            if t and len(out) < 50:
                out.append([e[0], t])
    return out


def _moveset_meta(v) -> dict:
    """What the recording was made with: aim mode (and its changes), page mode, build, the hands'
    profiles."""
    if not isinstance(v, dict):
        return {}
    out = {}
    if v.get("aim") in AIM_NAMES:
        out["aim"] = v["aim"]
    log = []
    for e in v.get("aimLog") if isinstance(v.get("aimLog"), list) else []:
        if (
            isinstance(e, list)
            and len(e) == 2
            and isinstance(e[0], int)
            and not isinstance(e[0], bool)
            and 0 <= e[0] <= LIMITS["moveset_dur_ms"]
            and e[1] in AIM_NAMES
            and len(log) < 50
        ):
            log.append([e[0], e[1]])
    if log:
        out["aimLog"] = log
    if v.get("mode") in ("ar", "vr", "preview", "hello"):
        out["mode"] = v["mode"]
    if isinstance(v.get("build"), str):
        out["build"] = "".join(c for c in v["build"][:16] if c.isprintable())
    if isinstance(v.get("hands"), dict):
        out["hands"] = {
            h: "".join(c for c in str(v["hands"][h])[:60] if c.isprintable())
            for h in ("left", "right")
            if h in v["hands"]
        }
    return out


def _moveset_rows(rows) -> bool:
    if not isinstance(rows, list) or not 2 <= len(rows) <= LIMITS["moveset_rows"]:
        return False
    for r in rows:
        if not isinstance(r, list) or len(r) != MOVESET_NF:
            return False
        for v in r:
            if isinstance(v, bool) or not isinstance(v, int) or abs(v) > 10**9:
                return False
    return True


def _moveset_clean(m, device: str):
    """One moveset of a report -> the stored dict, or None when anything is off (sizes, names, row
    shape, numbers)."""
    if not isinstance(m, dict) or m.get("enc") != "d1":
        return None
    mid = m.get("id")
    if not isinstance(mid, str) or not MOVESET_ID_RE.fullmatch(mid):
        return None
    name = _moveset_name(m.get("name")) or "moveset"
    t0, dur, rate = m.get("t0"), m.get("dur"), m.get("rate")
    if not all(_num(v) for v in (t0, dur, rate)):
        return None
    if not (0 <= t0 < 10**14 and 0 <= dur <= LIMITS["moveset_dur_ms"] and 0 < rate <= 120):
        return None
    rows = m.get("frames")
    if not _moveset_rows(rows):
        return None
    if len(json.dumps(rows, separators=(",", ":"))) > LIMITS["moveset_bytes"]:
        return None
    marks, meta = _moveset_marks(m.get("marks")), _moveset_meta(m.get("meta"))
    return {
        "id": mid,
        "name": name,
        "marks": marks,
        "meta": meta,
        "device": _dev(device),
        "ts": _now(),
        "t0": int(t0),
        "dur": int(dur),
        "rate": rate,
        "enc": "d1",
        "fields": MOVESET_FIELDS,
        "frames": rows,
    }


def _ours(m, stem: str) -> bool:
    """A file this plugin wrote: only those are listed or removed."""
    return (
        isinstance(m, dict)
        and MOVESET_ID_RE.fullmatch(stem) is not None
        and m.get("id") == stem
        and m.get("enc") == "d1"
        and m.get("fields") == MOVESET_FIELDS
        and isinstance(m.get("frames"), list)
    )


def _prune(d: Path, keep: int) -> None:
    mine = [f for f, m in _json_files(d, FILE_CAP) if _ours(m, f.stem)]
    for old in mine[:-keep]:
        old.unlink(missing_ok=True)


def _store_movesets(root: Path, report_sets, device: str, keep: int):
    """-> (summaries for the probe row, how many were rejected). Never raises: a bad moveset does
    not lose the report."""
    if not isinstance(report_sets, list):
        return [], 0
    kept, bad = [], 0
    d = movesets_dir(root)
    for m in report_sets[: LIMITS["movesets"]]:
        c = _moveset_clean(m, device)
        if c is None:
            bad += 1
            continue
        p = d / (c["id"] + ".json")
        try:
            with _locked(d / "movesets"):
                _write_path(p, json.dumps(c, separators=(",", ":")))
                _prune(d, keep)
        except OSError:
            bad += 1
            continue
        kept.append(
            {
                "id": c["id"],
                "name": c["name"],
                "dur": c["dur"],
                "n": len(c["frames"]),
                "marks": len(c["marks"]),
            }
        )
    bad += max(0, len(report_sets) - LIMITS["movesets"])
    return kept, bad


def decode_moveset(m: dict) -> dict:
    """The stored (delta) moveset -> the same with absolute rows, for replay in tests."""
    prev = [0] * MOVESET_NF
    out = []
    for d in m.get("frames") or []:
        prev = [a + b for a, b in zip(prev, d, strict=True)]
        out.append(prev)
    return {**m, "enc": "abs", "frames": out}


def _moveset_files(root: Path) -> list:
    out = []
    for f, m in _json_files(movesets_dir(root), FILE_CAP):
        if not (_ours(m, f.stem) and _moveset_rows(m["frames"]) and _num(m.get("dur"))):
            continue
        meta, marks = m.get("meta"), m.get("marks")
        out.append(
            {
                **m,
                "meta": meta if isinstance(meta, dict) else {},
                "marks": marks if isinstance(marks, list) else [],
            }
        )
    return out


def movesets(root: Path, n: int = 30) -> list:
    """Summaries of the stored movesets, newest last."""
    rows = []
    for m in _moveset_files(root):
        rows.append(
            {k: m.get(k) for k in ("id", "name", "device", "ts", "t0", "dur", "rate")}
            | {"n": len(m["frames"]), "marks": len(m["marks"]), "aim": m["meta"].get("aim")}
        )
    return rows[-n:] if n > 0 else []


def moveset(root: Path, ref: str, raw: bool = False):
    """One moveset by id or by exact name (the newest wins); None when there is none."""
    hit = None
    for m in _moveset_files(root):
        if m.get("id") == ref or m.get("name") == ref:
            hit = m
    if hit is None:
        return None
    return hit if raw else decode_moveset(hit)
