"""`orberad xr ...`: the saved headset layouts and rooms of this machine, and what the headset sent
(probe reports, recorded movesets and screenshots). Nothing is changed; a file is written only
with -o.
"""

from __future__ import annotations

import argparse
import copy
import os
from pathlib import Path
from typing import TextIO

from orberad.kernel.errors import OrberadError, NotFound
from orberad.kernel.store import JsonStore

from orberad_xr import movesets, probes, rooms, settings, shots, store
from orberad_xr.clitext import as_json, clean, probes_text


def open_store(booted) -> JsonStore:
    """The file that `api.store` names for the plugin."""
    return JsonStore(booted.paths.plugin_state_dir / "xr" / f"{store.FILE}.json")


def _root(booted) -> Path:
    return booted.paths.plugin_state_dir / "xr"


def _keep(booted, name: str) -> int:
    return settings.keep(booted.config.section("plugins.xr"), name)


def _ls(data: dict, json_out: bool) -> str:
    active_ids = {v for v in data["active"].values() if isinstance(v, str)}
    rows = []
    for lid in data["order"]:
        lay = data["layouts"].get(lid)
        if not isinstance(lay, dict):
            continue
        rows.append(
            {
                "id": lid,
                "name": lay["name"],
                "rev": lay["rev"],
                "updated": lay.get("updated"),
                "panels": len(lay.get("panels") or []),
                "groups": len(lay.get("groups") or {}),
                "active": lid in active_ids,
            }
        )
    if json_out:
        return as_json({"rev": data["rev"], "layouts": rows, "active": dict(data["active"])})
    if not rows:
        return "no layouts"
    return "\n".join(
        f"{'*' if r['active'] else ''}{clean(r['id'])}  {clean(r['name'])}  rev {r['rev']}  "
        f"{r['panels']} panels  {r['groups']} groups  updated {clean(r['updated'])}"
        for r in rows
    )


def _table(data: dict, key: str, kind: type):
    value = data.get(key)
    return value if isinstance(value, kind) else kind()


def _size(value) -> int:
    return len(value) if isinstance(value, list) else 0


def _rooms(data: dict, json_out: bool) -> str:
    found = _table(data, "rooms", dict)
    active = _table(data, "room_active", dict)
    order = data.get("room_order")
    if not isinstance(order, list):
        order = list(found.keys())
    active_ids = {v for v in active.values() if isinstance(v, str) and v in found}
    rows = []
    for rid in order:
        r = found.get(rid) if isinstance(rid, str) else None
        if not isinstance(r, dict):
            continue
        calib = r.get("calib") if isinstance(r.get("calib"), dict) else None
        rows.append(
            {
                "id": rid,
                "name": r.get("name"),
                "rev": r.get("rev"),
                "last_used": r.get("last_used"),
                "objects": _size(r.get("objects")),
                "calibrated": calib is not None,
                "calib_points": _size(calib.get("points")) if calib else 0,
                "aligned": r.get("aligned"),
                "active": rid in active_ids,
            }
        )
    travel = sorted(k for k, v in active.items() if v == rooms.TRAVEL)
    if json_out:
        return as_json(
            {"rev": data["rev"], "rooms": rows, "active": dict(active), "travel": travel}
        )
    if not rows:
        return "no rooms"
    lines = []
    for row in rows:
        parts = [
            ("*" if row["active"] else "") + clean(row["id"]),
            clean(row["name"]),
            f"rev {clean(row['rev'])}",
            f"{row['objects']} objects",
        ]
        if row["calibrated"]:
            parts.append(f"calib {row['calib_points']} pts")
        al = row["aligned"]
        if isinstance(al, dict):
            res = al.get("residual_cm")
            how = f"{clean(al.get('strategy'))} {clean(al.get('at'))}"
            parts.append(f"aligned {clean(res)} cm {how}" if res is not None else f"aligned {how}")
        else:
            parts.append("never aligned")
        lines.append("  ".join(parts))
    if travel:
        lines.append("travel: " + ", ".join(clean(k) for k in travel))
    return "\n".join(lines)


def _room(data: dict, rid: str, json_out: bool) -> str:
    room = _table(data, "rooms", dict).get(rid)
    if not isinstance(room, dict):
        raise NotFound("no such room")
    if json_out:
        return as_json(room)
    shown = copy.deepcopy(room)
    for a in _table(shown, "anchors", list):
        if isinstance(a, dict) and isinstance(a.get("handle"), str):
            a["handle"] = "…" + a["handle"][-4:]
    return as_json(shown, indent=2)


def _probes(booted, n: int | None, json_out: bool) -> str:
    rows = probes.probes(_root(booted), _keep(booted, "probes_keep") if n is None else n)
    if json_out:
        return as_json(rows)
    return probes_text(rows) if rows else "no probe reports"


def _movesets(booted, n: int | None, json_out: bool) -> str:
    rows = movesets.movesets(_root(booted), n or _keep(booted, "movesets_keep"))
    if json_out:
        return as_json(rows)
    if not rows:
        return "no movesets"
    return "\n".join(
        f"{r['id']}  {clean(r['name'])}  {r['dur'] / 1000:.1f} s  {r['n']} rows  {r['marks']} marks"
        f"  aim {clean(r['aim'] or '-')}  {clean(r['device'])}  {clean(r['ts'])}"
        for r in rows
    )


def _shots(booted, n: int | None, json_out: bool) -> str:
    rows = shots.shots(_root(booted), n or _keep(booted, "shots_keep"))
    if json_out:
        return as_json(rows)
    if not rows:
        return "no screenshots"
    return "\n".join(
        f"{r['id']}  {clean(r['name'])}  {r['w']}x{r['h']}  {round(r['bytes'] / 1024)} KB"
        f"  aim {clean(r['aim'] or '-')}  {clean(r['device'])}  {clean(r['ts'])}"
        for r in rows
    )


def _write_image(source: Path, target: str) -> None:
    """To the file the person named, readable by them only."""
    try:
        data = source.read_bytes()
        fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as f:
            os.fchmod(f.fileno(), 0o600)
            f.write(data)
    except OSError as exc:
        raise OrberadError(f"cannot write the picture: {exc.strerror}") from None


def _shot(booted, ref: str, out: str | None, json_out: bool) -> str:
    hit = shots.shot(_root(booted), ref)
    if hit is None:
        raise NotFound("no such screenshot")
    record, source = hit
    indent = None if json_out else 2
    if out:
        _write_image(source, out)
        return as_json({**record, "out": out}) if json_out else clean(out)
    return as_json(record | {"path": str(source)}, indent)


class Command:
    @staticmethod
    def configure(parser: argparse.ArgumentParser) -> None:
        sub = parser.add_subparsers(dest="xr_command")
        parser.set_defaults(xr_command="ls")
        sub.add_parser("ls", help="list the saved layouts")
        show = sub.add_parser("show", help="one layout as JSON")
        show.add_argument("id")
        sub.add_parser("rooms", help="list the rooms")
        room = sub.add_parser("room", help="one room as JSON")
        room.add_argument("id")
        found = sub.add_parser("probes", help="probe reports, newest last")
        found.add_argument("-n", type=int, help="how many reports (default: all that are kept)")
        recorded = sub.add_parser("movesets", help="recorded movesets, newest last")
        recorded.add_argument("-n", type=int)
        one = sub.add_parser(
            "moveset", help="one moveset as JSON (absolute rows; --raw keeps the deltas)"
        )
        one.add_argument("ref", help="id or exact name (newest)")
        one.add_argument("--raw", action="store_true", help="the stored delta rows")
        taken = sub.add_parser("shots", help="headset screenshots, newest last")
        taken.add_argument("-n", type=int)
        picture = sub.add_parser(
            "shot", help="one screenshot: its metadata as JSON, or -o FILE writes the image"
        )
        picture.add_argument("ref", help="id, exact name (newest) or 'last'")
        picture.add_argument("-o", "--out", help="write the image to this file")

    @staticmethod
    def run(args: argparse.Namespace, out: TextIO) -> int:
        booted, command = args.booted, args.xr_command
        json_out = bool(getattr(args, "json", False))
        indent = None if json_out else 2
        if command == "probes":
            text = _probes(booted, args.n, json_out)
        elif command == "movesets":
            text = _movesets(booted, args.n, json_out)
        elif command == "moveset":
            found = movesets.moveset(_root(booted), args.ref, raw=args.raw)
            if found is None:
                raise NotFound("no such moveset")
            text = as_json(found, indent)
        elif command == "shots":
            text = _shots(booted, args.n, json_out)
        elif command == "shot":
            text = _shot(booted, args.ref, args.out, json_out)
        else:
            data = store.load(open_store(booted))
            if command == "show":
                lay = data["layouts"].get(args.id)
                if not isinstance(lay, dict):
                    raise NotFound("no such layout")
                text = as_json(lay, indent)
            elif command == "rooms":
                text = _rooms(data, json_out)
            elif command == "room":
                text = _room(data, args.id, json_out)
            else:
                text = _ls(data, json_out)
        print(text, file=out)
        return 0
