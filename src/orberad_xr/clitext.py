"""What `orberad xr` prints. The values come from devices and from files on disk, so nothing reaches
the terminal with its control characters.
"""

from __future__ import annotations

import json
import re

from orberad_xr.probes import REPORT_KEYS

# control characters (C0, C1, DEL), line and paragraph separators, direction overrides, surrogates
_UNSAFE = r"\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069\ud800-\udfff"
_LINE_RE = re.compile(rf"[\x00-\x1f{_UNSAFE}]")
_JSON_RE = re.compile(rf"[{_UNSAFE}]")


def clean(v) -> str:
    """One value on one line."""
    if isinstance(v, (dict, list)):
        v = json.dumps(v, ensure_ascii=False)
    return _LINE_RE.sub(" ", str(v))


def as_json(value, indent: int | None = None) -> str:
    """JSON with the same data; what a terminal would act on is written as an escape."""
    text = json.dumps(value, ensure_ascii=False, indent=indent)
    return _JSON_RE.sub(lambda m: f"\\u{ord(m.group()):04x}", text)


def _list(v) -> list:
    return v if isinstance(v, list) else []


def _dict(v) -> dict:
    return v if isinstance(v, dict) else {}


def rooms_lines(r: dict) -> list:
    """The `rooms` block of a probe report."""
    lines = ["  rooms:"]
    lines.append(f"    requested: {clean(r.get('requested'))}")
    lines.append(f"    granted: {clean(r.get('granted'))}")
    api = _dict(r.get("api"))
    if api:
        lines.append(
            "    api: " + "  ".join(f"{clean(k)}={'yes' if v else 'no'}" for k, v in api.items())
        )
    else:
        lines.append("    api: none")
    tried = _list(r.get("tried"))
    fails = [t for t in tried if isinstance(t, dict) and t.get("ok") is False]
    if fails:
        lines.append("    tried failures:")
        for t in fails:
            lines.append(
                f"      {clean(t.get('call'))}  {clean(t.get('ms'))} ms  {clean(t.get('err'))}"
            )
    elif tried:
        lines.append("    tried: all ok")
    else:
        lines.append("    tried: none")
    if "stage" in r:
        lines.append(f"    stage: {clean(r.get('stage'))}")
    if "resets" in r or "emulated" in r:
        lines.append(f"    resets: {clean(r.get('resets'))}  emulated: {clean(r.get('emulated'))}")
    if "tip" in r:
        lines.append(f"    tip: {clean(r.get('tip'))}")
    room = r.get("room")
    if isinstance(room, dict):
        lines.append(
            f"    room: strategy {clean(room.get('strategy'))}  "
            f"residual {clean(room.get('residual_cm'))} cm  "
            f"floor_dy {clean(room.get('floor_dy_cm'))} cm"
        )
    elif "room" in r:
        lines.append("    room: none")
    drift = _list(r.get("drift"))
    if drift:
        lines.append("    drift:")
        for d in drift:
            if isinstance(d, dict):
                lines.append(
                    f"      {clean(d.get('n'))}  {clean(d.get('kind'))}  {clean(d.get('cm'))} cm  "
                    f"{clean(d.get('deg'))} deg  {clean(d.get('via'))}"
                )
    if "restart" in r:
        lines.append(f"    restart: {clean(r.get('restart'))}")
    return lines


def _moveset_word(m: dict) -> str:
    dur = m.get("dur")
    secs = dur / 1000 if isinstance(dur, (int, float)) else 0
    return f"{clean(m.get('name'))} ({secs:.1f} s, {clean(m.get('id'))})"


def probe_text(row: dict) -> str:
    lines = [
        f"ts: {clean(row.get('ts'))}  device: {clean(row.get('device'))}",
        f"  ua: {clean(row.get('ua'))}",
        f"  ar: {clean(row.get('ar'))}  vr: {clean(row.get('vr'))}",
        f"  blend: {clean(row.get('blend'))}",
        f"  spaces: {clean(row.get('spaces'))}",
        f"  features: {clean(row.get('features'))}",
        f"  inputs: {clean(row.get('inputs'))}",
        f"  fps: {clean(row.get('fps'))}  p95: {clean(row.get('frame_ms_p95'))}",
        f"  mic: {clean(row.get('mic'))}",
        f"  note: {clean(row.get('note'))}",
    ]
    # layers, the granted framebuffer, the floor offset, the frame cost breakdown, the hand binder,
    # grab, tip and visibility lines
    for k in ("layers", "fb", "floor", "perf", "bind", "grab", "tip", "vis"):
        if k in row:
            lines.append(f"  {k}: {clean(row.get(k))}")
    sets = _list(row.get("movesets"))
    if sets:
        lines.append(
            "  movesets: " + ", ".join(_moveset_word(m) for m in sets if isinstance(m, dict))
        )
    if row.get("movesets_rejected"):
        lines.append(f"  movesets rejected: {clean(row['movesets_rejected'])}")
    cr = row.get("crash")
    if isinstance(cr, dict):
        lines.append(
            f"  crash: {clean(cr.get('message'))}  "
            f"(build {clean(cr.get('build'))}, {clean(cr.get('lines'))} lines)"
        )
        for ln in str(cr.get("stack") or "").split("\n")[:12]:
            if ln.strip():
                lines.append("    " + clean(ln.strip()))
    if isinstance(row.get("rooms"), dict):
        lines.extend(rooms_lines(row["rooms"]))
    for k, v in row.items():
        if k not in REPORT_KEYS and isinstance(v, dict):
            lines.append(f"  {clean(k)}: {clean(v)}")
    return "\n".join(lines)


def probes_text(rows: list) -> str:
    text = "\n\n".join(probe_text(r) for r in rows)
    log = _list(rows[-1].get("log"))
    if log:  # the newest report's log tail (--json has all of it)
        text += "\n\nlog (newest report, last 20 lines):\n" + "\n".join(
            "  " + clean(x) for x in log[-20:]
        )
    return text
