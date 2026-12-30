"""Made-up rooms for the room tests: every name, point and number is built here."""

from orberad_xr import rooms

STAMP = "2030-01-02T03:04:00Z"
LATER = "2030-01-02T03:30:00Z"
PLACE = {"pos": [0.0, 1.0, -2.0], "rot": [0, 0, 0, 1], "space": "local-floor"}
# three corners of a made-up bench: far enough apart to be frame points
CORNERS = ([0.0, 0.8, 0.0], [2.0, 1.1, 0.0], [1.0, 0.0, -1.5])


def calib(n=3):
    points = [{"label": f"Mark {'ABC'[i]}", "pos": list(CORNERS[i])} for i in range(n)]
    return {"points": points, "created": STAMP}


def aligned(**over):
    a = {
        "at": LATER,
        "strategy": "calib",
        "residual_cm": 1.5,
        "floor_dy_cm": 0.5,
        "device": "dddd0001",
    }
    a.update(over)
    return a


def anchor(**over):
    a = {
        "id": "a-0000a1",
        "handle": "00000000-1111-2222-3333-444444444444",
        "pos": [0, 0, 0],
        "rot": [0, 0, 0, 1],
        "created": STAMP,
    }
    a.update(over)
    return a


def fingerprint():
    return {
        "floor_y": 0.0,
        "stage": {"pos": [0.5, 0.0, -1.0], "rot": [0, 0.6, 0, 0.8]},
        "bounds": {"area": 12.0, "perim": 14.0, "n": 4},
    }


def obj(**over):
    o = {
        "id": "o-0000a1",
        "kind": "cube",
        "n": 1,
        "pos": [0.25, 0.5, 0.75],
        "rot": [0, 0, 0, 1],
        "created": STAMP,
        "label": "",
        "ref": True,
    }
    o.update(over)
    return o


def test_row(**over):
    t = {
        "at": LATER,
        "restart": "browser",
        "strategy": "calib",
        "residual_cm": 2.5,
        "rows": [{"id": "o-0000a1", "cm": 0.5, "deg": 0.25}],
    }
    t.update(over)
    return t


test_row.__test__ = False  # a builder, not a test


def manual(**over):
    m = {"pos": [0.25, 0.0, -0.5], "yaw": 0.5, "at": STAMP, "device": "dddd0001"}
    m.update(over)
    return m


def preset(pid="p1", name="Near set", n=3, **over):
    points = [
        {"label": f"Near {i + 1}", "pos": [1.0 + 0.5 * i, 1.0, -1.0], "use": True} for i in range(n)
    ]
    p = {"id": pid, "name": name, "points": points, "created": STAMP}
    p.update(over)
    return p


def sample(**over):
    s = {"d": [0.03, 0.0, -0.01], "pair": [0, 1], "at": STAMP}
    s.update(over)
    return s


def with_room(js, device="dev1"):
    return rooms.room_create(js, "Room A", device)
