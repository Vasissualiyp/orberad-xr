"""What is drawn over what: the harness symbol of an orb close to the eye is whole, and a sphere
nearer than a chat is drawn over it."""

import math

import pytest

from e2e.roomkit import hand_select
from e2e.xrapp import IDLE, chat_panel, open_preview

pytestmark = pytest.mark.e2e

# four renders in one synchronous block (no frame runs between them: the bob and the drift stand
# still): all, no glyphs, glyphs alone, neither
RENDERS_JS = """([pts]) => {
  const X = window.__xr, parts = ['auras', 'labels'];
  for (const k of parts) X.fleetShow(k, false);
  const show = (orbs, glyphs) => {
    X.fleetShow('orbs', orbs);
    X.fleetShow('octas', orbs);
    X.fleetShow('glyphs', glyphs);
  };
  const out = {};
  show(true, true); out.A = X.readPixels(pts);
  show(true, false); out.B = X.readPixels(pts);
  show(false, true); out.C = X.readPixels(pts);
  show(false, false); out.D = X.readPixels(pts);
  show(true, true); for (const k of parts) X.fleetShow(k, true);
  return out;
}"""


def unit(v):
    length = math.hypot(*v) or 1.0
    return [x / length for x in v]


def cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def differ(x, y):
    return max(abs(x[k] - y[k]) for k in range(3))


def drawn(page):
    return page.evaluate("r => window.__xr.drawnAt('agent', r)", IDLE)


@pytest.mark.parametrize("off_deg", [0, 32])
def test_the_harness_symbol_is_whole_on_an_orb_5_cm_from_the_eye(xr_app_full, off_deg):
    """An agent 5 cm in front of the eye and off the view axis (as inside a big sphere): every
    pixel the harness glyph covers when drawn alone is also changed by it when drawn on its orb (a
    quad in the view plane sank partly into the orb and those pixels showed the orb's colour; a
    breathing orb could cover it head-on)."""
    page = open_preview(xr_app_full)
    page.wait_for_timeout(800)
    model = page.evaluate("window.__xr.model()")
    agent = next(a for a in model["agents"] if a["id"] == IDLE)
    at = drawn(page)
    body = page.evaluate("g => window.__xr.body('group', g)", agent["gid"]) or {"s": 1}
    radius = agent.get("r", 0.05) * min(body.get("s", 1) or 1, 0.14 / 0.05)
    to_cam = unit([0 - at[0], 1.6 - at[1], 1.8 - at[2]])
    eye = [at[i] + to_cam[i] * (radius + 0.05) for i in range(3)]
    th = math.radians(off_deg)
    f = [at[i] - eye[i] for i in range(3)]
    # the orb `off_deg` off the view axis
    look = [
        f[0] * math.cos(th) - f[2] * math.sin(th),
        f[1],
        f[0] * math.sin(th) + f[2] * math.cos(th),
    ]
    page.evaluate(
        "([pos, frm]) => window.__xr.lookAt(pos, null, frm)",
        [[eye[i] + look[i] for i in range(3)], eye],
    )
    page.wait_for_timeout(300)
    at = drawn(page)
    right = unit(cross([0, 1, 0], to_cam))
    up = cross(to_cam, right)
    size = 1.3 * radius
    world = []
    for i in range(15):
        for j in range(15):
            u, v = (i / 14 - 0.5) * size * 0.9, (j / 14 - 0.5) * size * 0.9
            world.append(
                [at[k] + to_cam[k] * 1.02 * radius + right[k] * u + up[k] * v for k in range(3)]
            )
    xy = page.evaluate("ps => ps.map(pos => window.__xr.screenOfPoint(pos))", world)
    points = [[q["x"], q["y"]] for q in xy]
    out = page.evaluate(RENDERS_JS, [points])
    glyph = [i for i in range(len(points)) if differ(out["C"][i], out["D"][i]) > 40]
    assert len(glyph) >= 10, ("the glyph is drawn", len(glyph))
    shown = [i for i in glyph if differ(out["A"][i], out["B"][i]) > 15]
    lost = [points[i] for i in glyph if i not in shown]
    assert len(shown) >= 0.95 * len(glyph), (
        "glyph pixels hidden by the orb",
        len(lost),
        len(glyph),
        lost[:6],
    )
    page.evaluate("window.__xr.lookAt(null)")


def test_a_group_sphere_in_front_of_a_chat_is_drawn_over_it(xr_app_full):
    """The group glass writes no depth, so by draw order it sorted before every panel and a chat
    behind a nearer sphere was painted over it. Seen through the sphere the pixel carries the
    glass; with the old orders (zorder off) it is the bare chat."""
    xr_app = xr_app_full
    page = open_preview(xr_app)
    hand_select(xr_app, IDLE)
    at = chat_panel(xr_app, IDLE)["pos"]
    model = page.evaluate("window.__xr.model()")
    best = None
    for g in model["groups"]:
        d = [g["pos"][i] - at[i] for i in range(3)]
        dist = math.hypot(*d)
        if dist > g["r"] + 0.5 and (best is None or g["r"] > best[0]["r"]):
            best = (g, [x / dist for x in d])
    assert best, "a group away from the chat"
    group, u = best
    eye = [group["pos"][i] + u[i] * (group["r"] + 1.2) for i in range(3)]
    page.evaluate("([pos, frm]) => window.__xr.lookAt(pos, null, frm)", [at, eye])
    page.wait_for_timeout(300)
    state = page.evaluate("window.__xr.zorderState()")
    assert state["on"] and state["fleet"]["shell"] > 6, state
    # points on the way from the sphere's centre towards the chat: the sphere's front face lies
    # over the chat's pixels
    xy = page.evaluate(
        "pos => window.__xr.screenOfPoint(pos)",
        [group["pos"][i] + u[i] * group["r"] * 0.6 for i in range(3)],
    )
    points = [[xy["x"] + dx, xy["y"] + dy] for dx in (-14, 0, 14) for dy in (-14, 0, 14)]
    new = page.evaluate("q => window.__xr.readPixels(q)", points)
    page.evaluate("window.__xr.zorder(false)")
    old = page.evaluate("q => window.__xr.readPixels(q)", points)
    page.evaluate("window.__xr.zorder(true)")
    changed = sum(1 for a, b in zip(new, old, strict=True) if differ(a, b) >= 4)
    assert changed >= 1, (new, old)
    page.evaluate("window.__xr.lookAt(null)")
