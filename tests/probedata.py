"""Made-up uploads of a headset: probe reports, movesets and pictures, all built here."""

from orberad_xr.movesets import MOVESET_NF

PADS = ("pad-a", "pad-b")


def rows(n: int = 5, width: int = MOVESET_NF) -> list:
    """Delta rows: a tick of 33 ms, then every other field steps by a little."""
    return [[33 if i else 0] + [i % 3] * (width - 1) for i in range(n)]


def moveset(**over) -> dict:
    found = {
        "id": "made01",
        "name": "one slow wave",
        "t0": 1_900_000_000_000,
        "dur": 1000,
        "rate": 30,
        "enc": "d1",
        "frames": rows(),
    }
    found.update(over)
    return found


def rooms_block() -> dict:
    """A `rooms` block with good members and some the server has to drop."""
    requested = ["anchors", "bounded-floor", "x" * 60] + [f"f{i}" for i in range(20)]
    tried = [
        {"call": "createAnchor", "ok": False, "ms": 8, "err": "absent", "extra": 1},
        {"call": "x" * 50, "ok": "yes", "ms": -1, "err": 5},
        "nope",
    ] + [{"call": f"c{i}", "ok": True, "ms": 1, "err": ""} for i in range(30)]
    return {
        "requested": requested,
        "granted": ["anchors"],
        "api": {
            "createAnchor": True,
            "trackedAnchors": False,
            "bogus": True,
            "persistentAnchors": "yes",
        },
        "tried": tried,
        "stage": {
            "n": 4,
            "area": 6.0,
            "perim": 10.0,
            "pose": {"pos": [0, 0, 0], "rot": [0, 0, 0, 1]},
        },
        "resets": 2,
        "emulated": False,
        "tip": {"grip": True, "fingertip": False},
        "room": {
            "strategy": "calib",
            "residual_cm": 1.5,
            "floor_dy_cm": 0.5,
            "stage_dcm": 2.5,
            "anchor_dcm": None,
            "extra": 1,
        },
        "drift": [{"n": 1, "kind": "cube", "cm": 0.5, "deg": 0.25, "via": "calib"}],
        "restart": "browser",
        "bogus": "SECRET",
    }


def report(n: int = 1) -> dict:
    """A small report of the start page."""
    return {
        "ua": "MadeBrowser/1",
        "xr": True,
        "vr": False,
        "ar": True,
        "blend": "alpha-blend",
        "spaces": {"local": True, "local-floor": False},
        "features": ["local-floor"],
        "inputs": [
            {
                "profiles": ["example-touch"],
                "hand": False,
                "handedness": "none",
                "buttons": 4,
                "axes": 2,
            }
        ],
        "fps": 72.5,
        "frame_ms_p95": 14.25,
        "mic": "granted",
        "note": f"made {n}",
    }


def jpeg(w: int = 64, h: int = 48, pad: int = 0) -> bytes:
    """A JPEG header with a real SOF0 (no scan data: the server only looks at the first bytes and
    the size)."""
    sof = (
        b"\xff\xc0\x00\x11\x08"
        + h.to_bytes(2, "big")
        + w.to_bytes(2, "big")
        + b"\x03\x01\x22\x00\x02\x11\x01\x03\x11\x01"
    )
    head = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    return head + sof + b"\xff\xda\x00\x02" + b"\x00" * pad + b"\xff\xd9"


def png(w: int = 64, h: int = 48) -> bytes:
    return (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
        + w.to_bytes(4, "big")
        + h.to_bytes(4, "big")
        + b"\x08\x06\x00\x00\x00"
        + b"\x00" * 8
    )
