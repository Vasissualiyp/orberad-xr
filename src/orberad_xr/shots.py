"""Headset screenshots, <state>/plugins/xr/xr-shots/<id>.jpg|png and <id>.json: one image and one
json each, posted on their own (a picture does not fit the report's body).
"""

from __future__ import annotations

import base64
import binascii
import json
import re
import time
from pathlib import Path

from orberad_xr.layouts import _dev
from orberad_xr.movesets import AIM_NAMES
from orberad_xr.store import (
    LIMITS,
    XrError,
    _json_files,
    _locked,
    _now,
    _num,
    _read_json,
    _write_bytes,
    _write_path,
)

SHOTS = "xr-shots"
SHOT_ID_RE = re.compile(r"^[a-z0-9]{4,24}$")
FILE_CAP = 65536  # a stored record is its meta (shot_meta_bytes) and a few fields
_SHOT_RATE: dict = {}


def shots_dir(root: Path) -> Path:
    return root / SHOTS


def _image_info(data: bytes):
    """-> (ext, width, height) of a JPEG or PNG by its magic bytes and header, or None. Never
    decodes the picture."""
    if data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR" and len(data) >= 24:
        return "png", int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")
    if data[:3] == b"\xff\xd8\xff":
        i, n = 2, len(data)
        while i + 9 < n:
            if data[i] != 0xFF:
                i += 1
                continue
            mk = data[i + 1]
            if mk in (0xD8, 0x01) or 0xD0 <= mk <= 0xD7 or mk == 0xFF:
                i += 1 if mk == 0xFF else 2
                continue
            ln = int.from_bytes(data[i + 2 : i + 4], "big")
            if mk in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                return (
                    "jpg",
                    int.from_bytes(data[i + 7 : i + 9], "big"),
                    int.from_bytes(data[i + 5 : i + 7], "big"),
                )
            if ln < 2:
                return None
            i += 2 + ln
    return None


def _shot_str(v, n: int) -> str:
    return "".join(ch for ch in str(v)[:n] if ch.isprintable())


def _shot_meta(v) -> dict:
    """What the picture was taken with: whitelisted keys and types, at most 4 KB of JSON; junk is
    dropped, never an error."""
    if not isinstance(v, dict):
        return {}
    out: dict = {}
    for k in ("ts", "w", "h", "ms", "renderScale", "fps", "p95", "delay", "q", "bytes", "calls"):
        x = v.get(k)
        if _num(x) and not isinstance(x, bool) and abs(x) < 1e15:
            out[k] = x
    for k, opts in (
        ("aim", AIM_NAMES),
        ("mode", ("ar", "vr", "preview", "hello")),
        ("eye", ("left", "view")),
    ):
        if v.get(k) in opts:
            out[k] = v[k]
    if isinstance(v.get("build"), str):
        out["build"] = _shot_str(v["build"], 16)
    for k in ("lite", "passthrough", "rec"):
        if isinstance(v.get(k), bool):
            out[k] = v[k]
    h = v.get("head")
    if (
        isinstance(h, dict)
        and isinstance(h.get("pos"), list)
        and len(h["pos"]) == 3
        and all(_num(x) for x in h["pos"])
    ):
        out["head"] = {
            "pos": [float(x) for x in h["pos"]],
            "yaw": float(h["yaw"]) if _num(h.get("yaw")) else 0.0,
        }
    if isinstance(v.get("hidden"), list):
        out["hidden"] = [_shot_str(x, 40) for x in v["hidden"][:12] if isinstance(x, str)]
    if isinstance(v.get("panels"), list):
        out["panels"] = [
            {
                "id": _shot_str(p.get("id", ""), 40),
                "kind": _shot_str(p.get("kind", ""), 20),
                "hidden": bool(p.get("hidden")),
            }
            for p in v["panels"][:24]
            if isinstance(p, dict)
        ]
    if len(json.dumps(out, separators=(",", ":"))) > LIMITS["shot_meta_bytes"]:
        out.pop("panels", None)
    return out


def _ours(m, stem: str) -> bool:
    """A record this plugin wrote: only those are listed, renamed or removed."""
    return (
        isinstance(m, dict)
        and SHOT_ID_RE.fullmatch(stem) is not None
        and m.get("id") == stem
        and m.get("ext") in ("jpg", "png")
        and all(type(m.get(k)) is int for k in ("w", "h", "bytes"))
        and isinstance(m.get("name"), str)
    )


def _shot_files(root: Path) -> list:
    out = []
    for f, m in _json_files(shots_dir(root), FILE_CAP):
        if not _ours(m, f.stem):
            continue
        meta = m.get("meta") if isinstance(m.get("meta"), dict) else {}
        if not isinstance(meta.get("panels", []), list):
            meta = {k: v for k, v in meta.items() if k != "panels"}
        out.append({**m, "meta": meta})
    return out


def _record(d: Path, sid: str):
    m = _read_json(d / (sid + ".json"), FILE_CAP)
    return m if _ours(m, sid) else None


def _rate(dev: str) -> None:
    now = time.monotonic()
    hits = [t for t in _SHOT_RATE.get(dev, []) if now - t < 60]
    if len(hits) >= LIMITS["shot_per_min"]:
        _SHOT_RATE[dev] = hits
        raise XrError(429, "too many screenshots")
    hits.append(now)
    _SHOT_RATE[dev] = hits


def _image(img):
    if not isinstance(img, str) or len(img) > LIMITS["shot_b64"]:
        raise XrError(413, "image too large")
    try:
        data = base64.b64decode(img, validate=True)
    except (binascii.Error, ValueError):
        raise XrError(400, "bad image") from None
    if len(data) > LIMITS["shot_bytes"]:
        raise XrError(413, "image too large")
    info = _image_info(data)
    if info is None:
        raise XrError(400, "not a jpeg or png")
    ext, w, h = info
    if not (16 <= w <= LIMITS["shot_side"] and 16 <= h <= LIMITS["shot_side"]):
        raise XrError(400, "bad image size")
    return data, ext, w, h


def _prune(d: Path, keep: int) -> None:
    mine = [(f, m) for f, m in _json_files(d, FILE_CAP) if _ours(m, f.stem)]
    for old, m in mine[:-keep]:
        (d / (old.stem + "." + m["ext"])).unlink(missing_ok=True)
        old.unlink(missing_ok=True)


def add_shot(root: Path, body: dict, device: str, keep: int = LIMITS["shot_keep"]) -> dict:
    """POST /api/x/xr/shot {id, name, meta, image (base64), fmt}: validate and store one screenshot.
    A body without `image` renames a stored one."""
    if not isinstance(body, dict):
        raise XrError(400, "bad shot")
    sid = body.get("id")
    if not isinstance(sid, str) or not SHOT_ID_RE.fullmatch(sid):
        raise XrError(400, "bad shot id")
    name = (
        " ".join(_shot_str(body.get("name") or "", LIMITS["shot_name"]).split())[
            : LIMITS["shot_name"]
        ].strip()
        or "shot"
    )
    dev = _dev(device)
    _rate(dev)
    d = shots_dir(root)
    jp = d / (sid + ".json")
    img = body.get("image")
    if img is None:  # a rename of one already stored
        with _locked(d / "shots"):
            m = _record(d, sid)
            if m is None:
                raise XrError(404, "no such shot")
            m["name"] = name
            if "meta" in body:
                m["meta"] = _shot_meta(body.get("meta"))
            _write_path(jp, json.dumps(m, separators=(",", ":")))
        return {"id": sid, "name": name, "bytes": m.get("bytes"), "ext": m.get("ext")}
    data, ext, w, h = _image(img)
    rec_ = {
        "id": sid,
        "name": name,
        "device": dev,
        "ts": _now(),
        "ext": ext,
        "w": w,
        "h": h,
        "bytes": len(data),
        "meta": _shot_meta(body.get("meta")),
    }
    with _locked(d / "shots"):
        before = _record(d, sid)
        if before is not None and before["ext"] != ext:
            (d / (sid + "." + before["ext"])).unlink(missing_ok=True)
        _write_bytes(d / (sid + "." + ext), data)
        _write_path(jp, json.dumps(rec_, separators=(",", ":")))
        _prune(d, keep)
    return {"id": sid, "name": name, "bytes": len(data), "ext": ext, "w": w, "h": h}


def shots(root: Path, n: int = 30) -> list:
    """Summaries of the stored screenshots, newest last."""
    rows = [
        {k: m.get(k) for k in ("id", "name", "device", "ts", "ext", "w", "h", "bytes")}
        | {"aim": m["meta"].get("aim"), "panels": len(m["meta"].get("panels") or [])}
        for m in _shot_files(root)
    ]
    return rows[-n:] if n > 0 else []


def shot(root: Path, ref: str):
    """-> (record, image path) by id, exact name (the newest wins) or `last`; None when there is
    none."""
    hit = None
    for m in _shot_files(root):
        if ref == "last" or m.get("id") == ref or m.get("name") == ref:
            hit = m
    if hit is None:
        return None
    p = shots_dir(root) / (hit["id"] + "." + hit["ext"])
    return (hit, p) if p.is_file() and not p.is_symlink() else None
