"""Probe reports of the headset page: cleaned, one line each in <state>/plugins/xr/xr-probes.jsonl.

The movesets of a report go to their own files. The answer of another plugin's probe (`xr.probes`)
rides the report under the probe's id and is kept as JSON within the report's byte cap.
"""

from __future__ import annotations

import copy as _copy
import json
import re
from pathlib import Path

from orberad_xr.layouts import _dev
from orberad_xr.movesets import _store_movesets
from orberad_xr.roomfields import RESTARTS, STRATEGIES
from orberad_xr.store import LIMITS, XrError, _locked, _now, _num, _rounded, _write_path

PROBES = "xr-probes.jsonl"

_CTRL_RE = re.compile(r"[\x00-\x1f\x7f-\x9f]")
_URL_QUERY_RE = re.compile(r"(https?://[^\s?#]+)[?#]\S*", re.I)
_TOKEN_RE = re.compile(r"[A-Za-z0-9_\-+/=]{32,}")
PROBE_ID_RE = re.compile(r"[a-z][a-z0-9-]{0,23}")  # as `keepLog` tags and the ids of `xr.probes`
RESULT_DEPTH = 12
# the keys of the page's own report; any other key that holds an object is a probe's answer
_REPORT_WORDS = (
    "ua xr vr ar webgl2 mode blend spaces features inputs fps frame_ms_p95 mic note log rooms "
    "layers crash perf floor bind grab tip vis haptic buttons align capture fb cam gamepads "
    "movesets movesets_rejected ts device"
)
REPORT_KEYS = frozenset(_REPORT_WORDS.split())


def _ctrl(text: str) -> str:
    return _CTRL_RE.sub(" ", text)


def _log_line(text: str) -> str:
    """One line of a probe's log: no control characters, no query strings on URLs, long token-like
    runs masked, 160 chars."""
    t = _CTRL_RE.sub(" ", text)
    t = _URL_QUERY_RE.sub(r"\1", t)
    t = _TOKEN_RE.sub("[…]", t)
    return t[: LIMITS["probe_log_width"]]


def _printable(text: str, n: int | None = None) -> str:
    return "".join(ch for ch in text[:n] if ch.isprintable())


def _is_int(v, lo: int, hi: int) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi


def _bools(d: dict, keys) -> dict:
    return {k: v for k, v in d.items() if k in keys and isinstance(v, bool)}


_PROBE_API_KEYS = (
    "createAnchor",
    "trackedAnchors",
    "requestPersistentHandle",
    "persistentAnchors",
    "restorePersistentAnchor",
    "deletePersistentAnchor",
    "requestHitTestSource",
    "detectedPlanes",
    "detectedMeshes",
    "depthUsage",
    "boundsGeometry",
    "resetEvent",
)


def _rooms_tried(items: list) -> list:
    tried = []
    for it in items:
        if len(tried) >= 24:
            break
        if not isinstance(it, dict):
            continue
        clean = {}
        if isinstance(it.get("call"), str):
            clean["call"] = _ctrl(it["call"])[:40]
        if isinstance(it.get("ok"), bool):
            clean["ok"] = it["ok"]
        if _is_int(it.get("ms"), 0, 60000):
            clean["ms"] = it["ms"]
        if isinstance(it.get("err"), str):
            clean["err"] = _log_line(it["err"])[:120]
        tried.append(clean)
    return tried


def _rooms_stage(st: dict) -> dict | None:
    n, area, perim, pose = st.get("n"), st.get("area"), st.get("perim"), st.get("pose")
    pose_clean = None
    if isinstance(pose, dict):
        pos, rot = pose.get("pos"), pose.get("rot")
        if (
            isinstance(pos, list)
            and len(pos) == 3
            and all(_num(x) for x in pos)
            and isinstance(rot, list)
            and len(rot) == 4
            and all(_num(x) for x in rot)
        ):
            pose_clean = {"pos": [float(x) for x in pos], "rot": [float(x) for x in rot]}
    if (
        pose_clean is not None
        and isinstance(n, int)
        and not isinstance(n, bool)
        and n >= 0
        and _num(area)
        and _num(perim)
    ):
        return {"n": n, "area": float(area), "perim": float(perim), "pose": pose_clean}
    return None


def _rooms_room(rm: dict) -> dict:
    clean = {}
    strat = rm.get("strategy")
    if isinstance(strat, str) and strat in STRATEGIES:
        clean["strategy"] = strat
        for k in ("residual_cm", "floor_dy_cm", "stage_dcm", "anchor_dcm"):
            if k in rm:
                v = rm[k]
                if v is None:
                    clean[k] = None
                elif _num(v):
                    clean[k] = float(v)
    return clean


def _rooms_drift(items: list) -> list:
    drift = []
    for it in items:
        if len(drift) >= 48:
            break
        if not isinstance(it, dict):
            continue
        n, kind, cm, deg, via = (it.get(k) for k in ("n", "kind", "cm", "deg", "via"))
        if (
            isinstance(n, int)
            and not isinstance(n, bool)
            and isinstance(kind, str)
            and _num(cm)
            and _num(deg)
            and isinstance(via, str)
            and via in STRATEGIES
        ):
            drift.append(
                {
                    "n": n,
                    "kind": _ctrl(kind)[:40],
                    "cm": float(cm),
                    "deg": float(deg),
                    "via": via,
                }
            )
    return drift


def _probe_rooms(r: dict) -> dict:
    out = {}
    for k in ("requested", "granted"):
        if isinstance(r.get(k), list):
            out[k] = [_ctrl(x)[:40] for x in r[k] if isinstance(x, str)][:16]
    if isinstance(r.get("api"), dict):
        out["api"] = _bools(r["api"], _PROBE_API_KEYS)
    if isinstance(r.get("tried"), list):
        out["tried"] = _rooms_tried(r["tried"])
    if "stage" in r:
        st = r["stage"]
        if st is None:
            out["stage"] = None
        elif isinstance(st, dict):
            stage = _rooms_stage(st)
            if stage:
                out["stage"] = stage
    if "resets" in r and _is_int(r["resets"], 0, 1000):
        out["resets"] = r["resets"]
    if "emulated" in r and isinstance(r["emulated"], bool):
        out["emulated"] = r["emulated"]
    if isinstance(r.get("tip"), dict):
        tip = _bools(r["tip"], ("grip", "fingertip"))
        if tip:
            out["tip"] = tip
    if "room" in r:
        rm = r["room"]
        if rm is None:
            out["room"] = None
        elif isinstance(rm, dict):
            clean = _rooms_room(rm)
            if clean:
                out["room"] = clean
    if isinstance(r.get("drift"), list):
        out["drift"] = _rooms_drift(r["drift"])
    if "restart" in r:
        v = r["restart"]
        if v is None or (isinstance(v, str) and v in RESTARTS):
            out["restart"] = v
    return out


def _probe_inputs(items: list) -> list:
    inputs = []
    for it in items[:4]:
        if not isinstance(it, dict):
            continue
        clean = {}
        if isinstance(it.get("profiles"), list):
            clean["profiles"] = [p[:60] for p in it["profiles"] if isinstance(p, str)][:6]
        if "hand" in it and isinstance(it["hand"], bool):
            clean["hand"] = it["hand"]
        if isinstance(it.get("handedness"), str):
            clean["handedness"] = it["handedness"][:8]
        if _is_int(it.get("buttons"), 0, 32):
            clean["buttons"] = it["buttons"]
        if _is_int(it.get("axes"), 0, 16):
            clean["axes"] = it["axes"]
        if isinstance(it.get("mode"), str):
            clean["mode"] = it["mode"][:20]
        for flag in ("grip", "ray"):
            if flag in it and isinstance(it[flag], bool):
                clean[flag] = it[flag]
        if _is_int(it.get("frames"), 0, 100000):
            clean["frames"] = it["frames"]
        inputs.append(clean)
    return inputs


def _probe_crash(cr: dict) -> dict:
    """The previous run's last error, whole (the log lines are cut at 160 chars); cleaned like the
    log."""
    c2 = {}
    for k, n in (("message", 1000), ("stack", 4000), ("build", 16)):
        if isinstance(cr.get(k), str):
            t = _URL_QUERY_RE.sub(r"\1", cr[k].replace("\r", "").replace("\t", " "))
            t = "\n".join(_TOKEN_RE.sub("[…]", _CTRL_RE.sub(" ", ln)) for ln in t.split("\n"))
            c2[k] = t[:n]
    for k in ("started", "last", "lines"):
        v = cr.get(k)
        if isinstance(v, int) and not isinstance(v, bool) and 0 <= v < 10**14:
            c2[k] = v
    return c2


_PERF_KEYS = (
    "update",
    "physics",
    "panels",
    "scene",
    "render",
    "frame",
    "uploadsPerS",
    "uploadMpxPerS",
    "paintsPerS",
    "fps",
    "p95",
    "lite",
    "upload",
    "deferredPerS",
    "bare",
)


def _probe_perf(pf: dict) -> dict:
    """The frame cost breakdown (ms, 5 s means) and canvas uploads per second."""
    out = {
        k: _rounded(pf[k], 2) for k in _PERF_KEYS if k in pf and _num(pf[k]) and 0 <= pf[k] < 100000
    }
    # GPU ms (null when the timer query is missing) and per-layer mesh / draw-call counts
    if "gpu" in pf and (pf["gpu"] is None or (_num(pf["gpu"]) and 0 <= pf["gpu"] < 100000)):
        out["gpu"] = None if pf["gpu"] is None else _rounded(pf["gpu"], 2)
    ly = pf.get("layers")
    if isinstance(ly, dict):
        l2 = {}
        for name in ("fleet", "panels", "room"):
            v = ly.get(name)
            if v is None and name in ly:
                l2[name] = None
            elif isinstance(v, dict):
                l2[name] = {
                    m: int(v[m]) for m in ("meshes", "calls") if _is_int(v.get(m), 0, 10**7 - 1)
                }
        out["layers"] = l2
    return out


def _probe_floor(fl: dict) -> dict:
    out = {}
    if _num(fl.get("offset")) and -3 <= fl["offset"] <= 3:
        out["offset"] = _rounded(fl["offset"], 3)
    if fl.get("how") in ("space", "world", "none"):
        out["how"] = fl["how"]
    return out


def _probe_fb(fb: dict) -> dict:
    out = {}
    if _num(fb.get("scale")) and 0 < fb["scale"] <= 4:
        out["scale"] = _rounded(fb["scale"], 3)
    for k in ("w", "h"):
        if _is_int(fb.get(k), 0, 16384):
            out[k] = fb[k]
    return out


def _probe_cam(cam: dict) -> dict:
    """The headset camera probe (getUserMedia video on the 2D page): booleans, counts, size and the
    error NAME only."""
    out = _bools(cam, ("api", "granted"))
    if "mono" in cam and (cam["mono"] is None or isinstance(cam["mono"], bool)):
        out["mono"] = cam["mono"]
    for k, hi in (("devices", 64), ("w", 16384), ("h", 16384)):
        if _is_int(cam.get(k), 0, hi):
            out[k] = cam[k]
    if "err" in cam and (cam["err"] is None or isinstance(cam["err"], str)):
        out["err"] = None if cam["err"] is None else _printable(cam["err"], 60)
    return out


def _gp_str(v, n):
    if not isinstance(v, str):
        return ""
    return _printable(v, n)


def _gp_n(v, hi):
    return v if _is_int(v, 0, hi) else 0


def _probe_gamepads(g: dict) -> dict:
    """navigator.getGamepads() entries and the input sources' own gamepads (ids, mapping names,
    counts; no values)."""
    pads = []
    for p in (g.get("pads") if isinstance(g.get("pads"), list) else [])[:8]:
        if isinstance(p, dict):
            pads.append(
                {
                    "id": _gp_str(p.get("id"), 60),
                    "mapping": _gp_str(p.get("mapping"), 20),
                    "buttons": _gp_n(p.get("buttons"), 64),
                    "axes": _gp_n(p.get("axes"), 16),
                    "connected": p.get("connected") is True,
                }
            )
    srcs = []
    for s in (g.get("sources") if isinstance(g.get("sources"), list) else [])[:4]:
        if isinstance(s, dict):
            profs = s.get("profiles") if isinstance(s.get("profiles"), list) else []
            srcs.append(
                {
                    "hand": _gp_str(s.get("hand"), 8),
                    "profiles": [_gp_str(x, 60) for x in profs[:6] if isinstance(x, str)],
                    "mapping": _gp_str(s.get("mapping"), 20),
                    "buttons": _gp_n(s.get("buttons"), 64),
                }
            )
    return {"when": _gp_str(g.get("when"), 12), "pads": pads, "sources": srcs}


def _result_value(v, depth: int = 0):
    if depth > RESULT_DEPTH:
        raise ValueError("too deep")
    if isinstance(v, str):
        return _printable(v)
    if isinstance(v, dict):
        return {_printable(k): _result_value(x, depth + 1) for k, x in v.items()}
    if isinstance(v, list):
        return [_result_value(x, depth + 1) for x in v]
    return v


def _is_result(key, value) -> bool:
    return (
        key not in REPORT_KEYS
        and isinstance(value, dict)
        and PROBE_ID_RE.fullmatch(key) is not None
    )


def _probe_results(report: dict) -> dict:
    out = {}
    for k, v in report.items():
        if _is_result(k, v):
            try:
                out[k] = _result_value(v)
            except ValueError:
                continue
    return out


# the text lines the headset's controller gives (grab jitter, room tip, visibility, haptics,
# buttons, alignment, captured buttons), each with its cap
_LINE_CAPS = (
    ("grab", 600),
    ("tip", 300),
    ("vis", 400),
    ("haptic", 600),
    ("buttons", 600),
    ("align", 600),
    ("capture", 2000),
)
# blocks of the report and what cleans each
_BLOCKS = (
    ("rooms", _probe_rooms),
    ("crash", _probe_crash),
    ("perf", _probe_perf),
    ("floor", _probe_floor),
    ("fb", _probe_fb),
    ("cam", _probe_cam),
    ("gamepads", _probe_gamepads),
)


def _probe_row(report: dict, device: str) -> dict:
    kept = {}
    if isinstance(report.get("ua"), str):
        kept["ua"] = report["ua"][:300]
    for k in ("xr", "vr", "ar", "webgl2"):
        if k in report and isinstance(report[k], bool):
            kept[k] = report[k]
    if "mode" in report and report["mode"] in ("ar", "vr", "preview", "hello", None):
        kept["mode"] = report["mode"]
    if "blend" in report and report["blend"] in ("opaque", "alpha-blend", "additive", None):
        kept["blend"] = report["blend"]
    if isinstance(report.get("spaces"), dict):
        kept["spaces"] = _bools(
            report["spaces"], ("local", "local-floor", "bounded-floor", "unbounded")
        )
    if isinstance(report.get("features"), list):
        kept["features"] = [x[:40] for x in report["features"] if isinstance(x, str)][:12]
    if isinstance(report.get("inputs"), list):
        kept["inputs"] = _probe_inputs(report["inputs"])
    for k in ("fps", "frame_ms_p95"):
        if k in report:
            v = report[k]
            if v is None or _num(v):
                kept[k] = v
    if "mic" in report and report["mic"] in ("granted", "denied", "prompt", "unsupported", None):
        kept["mic"] = report["mic"]
    if isinstance(report.get("note"), str):
        kept["note"] = report["note"][:200]
    if isinstance(report.get("log"), list):
        lines = [x for x in report["log"] if isinstance(x, str)]
        kept["log"] = [_log_line(x) for x in lines[-LIMITS["probe_log"] :]]
    # compositor layer support (feature detection) and the framebuffer the runtime granted
    if isinstance(report.get("layers"), dict):
        kept["layers"] = _bools(
            report["layers"],
            ("binding", "create_quad", "quad_layer", "feature", "render_layers"),
        )
    bd = report.get("bind")
    if isinstance(bd, str) and bd:
        # the hand binder line; printable text only, capped
        kept["bind"] = _printable(bd, 600)
    for k, cap in _LINE_CAPS:
        v = report.get(k)
        if isinstance(v, str) and v:
            kept[k] = _printable(v, cap)
    for k, clean in _BLOCKS:
        if isinstance(report.get(k), dict):
            kept[k] = clean(report[k])
    kept.update(_probe_results(report))
    return {"ts": _now(), "device": _dev(device), **kept}


def _size(report: dict) -> int:
    try:
        return len(json.dumps(report, ensure_ascii=False, allow_nan=False).encode())
    except (TypeError, ValueError, RecursionError):
        raise XrError(400, "bad report") from None


def _stored_lines(p: Path) -> list[str]:
    """The reports in the file, one a line. Only a line feed ends one: a text of a report may hold
    U+2028, U+2029 or U+0085, which `splitlines` would cut at. A byte that is not UTF-8 spoils its
    own line, not the others."""
    try:
        if not p.is_file():
            return []
        text = p.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return []
    return [line for line in text.split("\n") if line.strip()]


def add_probe(
    root: Path,
    report: dict,
    device: str,
    keep: int = LIMITS["probes"],
    moveset_keep: int = LIMITS["moveset_keep"],
) -> dict:
    if not isinstance(report, dict):
        raise XrError(400, "bad report")
    # the movesets leave the report first (own caps); the rest has the report's size limit
    sets = report.get("movesets")
    if "movesets" in report:
        report = {k: v for k, v in report.items() if k != "movesets"}
    if _size(report) > LIMITS["probe_bytes"]:
        # another plugin's answers are dropped before the report is refused
        report = {k: v for k, v in report.items() if not _is_result(k, v)}
        if _size(report) > LIMITS["probe_bytes"]:
            raise XrError(413, "report too large")
    row = _probe_row(report, device)
    if sets is not None:
        kept, bad = _store_movesets(root, sets, device, moveset_keep)
        if kept:
            row["movesets"] = kept
        if bad:
            row["movesets_rejected"] = bad
    p = root / PROBES
    with _locked(p):
        lines = [*_stored_lines(p), json.dumps(row, ensure_ascii=False)][-keep:]
        _write_path(p, "\n".join(lines) + "\n")
    return _copy.deepcopy(row)


def probes(root: Path, n: int = LIMITS["probes"]) -> list:
    if isinstance(n, bool) or not isinstance(n, int) or n <= 0:
        return []
    rows = []
    for line in _stored_lines(root / PROBES):
        try:
            row = json.loads(line)
        except (ValueError, RecursionError):
            continue
        if isinstance(row, dict):
            rows.append(row)
    return rows[-n:]
