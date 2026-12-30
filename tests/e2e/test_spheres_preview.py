"""The fleet's spheres in the desktop preview: dragging one saves the layout, the ray picks an orb
inside its sphere and the glass elsewhere, the first arrangement is a hemisphere, the trigger turns
the glass and the agents lag behind, and a master agent is its project's crystal."""

import json
import math

import pytest

from e2e.livekit import norm
from e2e.spherekit import GID, coast, is_layout_save
from e2e.test_page import until
from e2e.xrapp import IDLE, open_preview

pytestmark = pytest.mark.e2e

# the arrangement's sides: yaw and pitch of where the fleet stands
SIDES = {
    "front": (0.0, 0.0),
    "left": (math.pi / 2, 0.0),
    "right": (-math.pi / 2, 0.0),
    "behind": (math.pi, 0.0),
    "up": (0.0, math.pi / 2),
}
EYE = [0, 1.6, 1.8]  # where the preview's ray starts
MASTER_PID = "p-demo-project"
MASTER = "box1/claude-fx13"
MEMBER = "box1/claude-fx01"

# drag the sphere of `gid` by `dx` m with the mouse's grip
DRAG_JS = """([gid, dx]) => {
  const xr = window.__xr;
  const hs = xr.hitAt('group', gid);
  const pt = hs.point, dist = hs.dist;
  const target = [pt[0] + dx, pt[1], pt[2]];
  const rayAt = (p) => ({ origin: [p[0], p[1], p[2] + dist], dir: [0, 0, -1] });
  const ht = Object.assign({}, hs, { point: target });
  xr.ev({ t: 'hover', hand: 'mouse', hit: hs, ray: rayAt(pt) });
  xr.ev({ t: 'squeezestart', hand: 'mouse' });
  xr.ev({ t: 'hover', hand: 'mouse', hit: ht, ray: rayAt(target) });
  xr.ev({ t: 'squeezeend', hand: 'mouse' });
}"""
# grip the sphere and let go of it behind the head
DROP_BEHIND_JS = """(gid) => {
  const xr = window.__xr;
  const hs = xr.hitAt('group', gid);
  const dist = hs.dist;
  const rayAt = (q) => ({ origin: [q[0], q[1], q[2] + dist], dir: [0, 0, -1] });
  const to = [hs.point[0], 1.6, 3.0];
  xr.ev({ t: 'hover', hand: 'mouse', hit: hs, ray: rayAt(hs.point) });
  xr.ev({ t: 'squeezestart', hand: 'mouse' });
  xr.ev({ t: 'hover', hand: 'mouse', hit: Object.assign({}, hs, { point: to }), ray: rayAt(to) });
  xr.ev({ t: 'squeezeend', hand: 'mouse' });
}"""
HOVER_JS = """([h, d]) => window.__xr.ev({ t: 'hover', hand: 'mouse', hit: h,
  ray: { origin: [0, 1.6, 1.8], dir: d } })"""


def model(page):
    return page.evaluate("window.__xr.model()")


def group_of(m, gid=GID):
    return next(g for g in m["groups"] if g["id"] == gid)


def pick(page, at):
    """What the ray from the preview's eye through `at` picks."""
    return page.evaluate(
        "([o, d]) => window.__xr.pickAt(o, d)", [EYE, [at[i] - EYE[i] for i in range(3)]]
    )


def body_of(page, gid=GID):
    return page.evaluate("g => window.__xr.body('group', g)", gid)


def test_drag_group_saves_layout(xr_app):
    """A sphere moved by the grip is saved at its new place, and stands there after a reload."""
    page = open_preview(xr_app)
    start = group_of(model(page))["pos"]
    with page.expect_response(lambda r: is_layout_save(r.request), timeout=8000) as got:
        page.evaluate(DRAG_JS, [GID, 0.5])
    response = got.value
    assert response.status == 200, response.status
    body = response.request.post_data_json
    assert GID in body["groups"], body
    new = body["groups"][GID]["pos"]
    assert abs((new[0] - start[0]) - 0.5) < 0.02, (start, new)
    assert abs(new[1] - start[1]) < 0.02, (start, new)
    assert abs(new[2] - start[2]) < 0.02, (start, new)
    open_preview(xr_app)
    again = group_of(model(page))["pos"]
    assert abs(again[0] - (start[0] + 0.5)) < 0.02, (start, again)


def test_the_ray_picks_an_orb_inside_its_group_sphere_and_the_shell_elsewhere(xr_app):
    """The glass is hit first along the ray, but the agent inside wins; the glass's empty part
    takes the group."""
    page = open_preview(xr_app)
    m = model(page)
    g = group_of(m)
    agent = next(a for a in m["agents"] if a["id"] == IDLE)
    hit = pick(page, agent["pos"])
    assert hit["kind"] == "agent" and hit["id"] == IDLE, hit
    # aim at the part of the sphere farthest from every orb: the group
    mine = [a for a in m["agents"] if a["gid"] == GID]
    dirs = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0)]
    dirs += [(0.7, 0.7, 0), (-0.7, 0.7, 0), (0.7, -0.7, 0), (-0.7, -0.7, 0)]
    spots = [[g["pos"][i] + g["r"] * 0.9 * d[i] for i in range(3)] for d in dirs]

    def gap(q):
        return min(math.dist(a["pos"], q) for a in m["agents"])

    top = max(spots, key=gap)
    assert gap(top) > 0.18, gap(top)
    hit = pick(page, top)
    assert hit["kind"] == "group" and hit["id"] == GID, hit
    # the agent orbs are at least 4.5 cm for the ray and sit inside their sphere
    for a in mine:
        assert a["r"] >= 0.045
        assert math.dist(a["pos"], g["pos"]) + a["r"] <= g["r"] + 1e-6


def in_hemisphere(g, side, eye=(0, 1.6, 0)):
    yaw, pitch = side
    front = [-math.sin(yaw) * math.cos(pitch), math.sin(pitch), -math.cos(yaw) * math.cos(pitch)]
    v = [g["pos"][i] - eye[i] for i in range(3)]
    d = math.hypot(*v)
    angle = math.acos(max(-1, min(1, sum(v[i] * front[i] for i in range(3)) / d)))
    return angle + math.asin(min(1, g["r"] * g.get("scale", 1) / d)) <= math.pi / 2 + 1e-3


def test_agents_start_in_one_hemisphere_and_a_group_dropped_behind_the_head_stays(xr_app_full):
    """The hemisphere is only the first arrangement: a group moved by hand may be placed behind
    the user, and stays there when the agents' side turns."""
    xr_app = xr_app_full
    page = open_preview(xr_app)
    for key, side in SIDES.items():
        page.evaluate("k => window.__xr.setSide(k)", key)
        m = model(page)
        assert m["groups"], key
        for g in m["groups"]:
            assert in_hemisphere(g, side), (key, g)
            assert g["pos"][1] >= g["r"] + 0.04, (key, g)
        assert abs(m["side"]["yaw"] - side[0]) < 1e-3 and abs(m["side"]["pitch"] - side[1]) < 1e-3
    pitch = page.evaluate("JSON.parse(localStorage.getItem('xr-prefs')).side.pitch")
    assert pitch > 1.5  # kept per device
    page.evaluate("window.__xr.setSide('front')")
    with page.expect_response(lambda r: is_layout_save(r.request), timeout=4000) as got:
        page.evaluate(DROP_BEHIND_JS, GID)
    saved = got.value.request.post_data_json["groups"][GID]
    # behind the head, where it was dropped
    assert saved["pos"][2] > 2.9 and abs(saved["pos"][1] - 1.6) < 0.02, saved
    coast(page, 1500)
    g = group_of(model(page))
    assert math.dist(g["pos"], saved["pos"]) < 0.01, (g, saved)  # no pull back into the hemisphere
    b = body_of(page)
    assert math.dist(b["pos"], saved["pos"]) < 0.01, b
    for key in ("left", "up"):  # turning the agent side does not move it either
        page.evaluate("k => window.__xr.setSide(k)", key)
        g = group_of(model(page))
        assert math.dist(g["pos"], saved["pos"]) < 0.01, (key, g)


def turn_of(q):
    return 2 * math.acos(min(1, abs(q[3])))


def rotated(q, v):
    x, y, z, w = q
    t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])]
    return [
        v[0] + w * t[0] + (y * t[2] - z * t[1]),
        v[1] + w * t[1] + (z * t[0] - x * t[2]),
        v[2] + w * t[2] + (x * t[1] - y * t[0]),
    ]


def test_trigger_on_the_glass_turns_the_sphere_and_its_agents_lag_and_stay_pickable(xr_app):
    page = open_preview(xr_app)
    m = model(page)
    g = group_of(m)
    c = g["pos"]
    hit = page.evaluate("gid => window.__xr.hitAt('group', gid)", GID)
    page.evaluate(HOVER_JS, [hit, [0, 0, -1]])
    # a trigger held still for 350 ms takes the sphere along instead: the press is dated ahead, so
    # the sweep counts as quicker than that however long the machine takes over it
    page.evaluate("window.__xr.ev({ t: 'tdown', hand: 'mouse', now: Date.now() + 60000 })")
    # sweep the ray across the sphere from its left to its right edge: the glass turns about the
    # vertical
    for k in range(14):
        x = c[0] - g["r"] * 0.8 + k * g["r"] * 1.6 / 13
        d = norm([x - EYE[0], c[1] - EYE[1], c[2] - EYE[2]])
        page.evaluate(HOVER_JS, [hit, d])
        page.wait_for_timeout(16)
    b = body_of(page)
    assert turn_of(b["q"][0]) > 0.5, b["q"]
    assert turn_of(b["q"][1]) < turn_of(b["q"][0]), b["q"]  # the agents lag behind the glass
    page.evaluate("window.__xr.ev({ t: 'tup', hand: 'mouse', now: Date.now() })")
    page.wait_for_timeout(300)
    assert body_of(page)["spinning"] is True  # inertia after the release
    panels = page.evaluate("window.__xr.panels()")
    assert not any(x["kind"] == "chat" for x in panels)  # a turn is not a select
    # an agent is picked where it is drawn now (the rotated place), not where the model put it
    until(page, f"!window.__xr.body('group', {json.dumps(GID)}).spinning")
    b = body_of(page)
    agent = max((a for a in m["agents"] if a["gid"] == GID), key=lambda a: math.dist(a["pos"], c))
    q1 = b["q"][agent["layer"]]
    rel = rotated(q1, [agent["pos"][i] - b["home"][i] for i in range(3)])
    drawn = [b["pos"][i] + rel[i] * b["s"] for i in range(3)]
    assert math.dist(drawn, agent["pos"]) > 0.03, (drawn, agent["pos"])
    picked = pick(page, drawn)
    assert picked["kind"] == "agent" and picked["id"] == agent["id"], (picked, agent["id"])
    assert turn_of(q1) > 0.05, q1  # the interior stays turned (cosmetic, not saved)


def test_a_master_agent_is_its_project_crystal_and_the_crystal_folds_its_members(xr_app_full):
    """The fleet's demo project has a master: it is drawn as the project's crystal; the fold switch
    (the crystal's badge) folds the other members away and keeps the master."""
    page = open_preview(xr_app_full)
    xr_app_full.until("window.__xr.model().projects.some(p => p.master)", timeout=8000)
    m = model(page)
    project = next(q for q in m["projects"] if q["master"])
    assert project["id"] == MASTER_PID and project["master"] == MASTER, project
    master = next(a for a in m["agents"] if a["id"] == MASTER)
    assert master["shape"] == "octa" and sum(1 for a in m["agents"] if a["id"] == MASTER) == 1
    assert page.evaluate("window.__xr.debugInfo().fleet.masters") >= 1
    hit = pick(page, master["pos"])
    # the octahedron is the agent, not a project
    assert hit["kind"] == "agent" and hit["id"] == MASTER, hit

    def is_group_write(request):
        return request.method == "POST" and request.url.split("?")[0].endswith("/api/groups")

    with page.expect_request(is_group_write) as sent:
        fold_hit = {
            "kind": "project",
            "id": "fold:" + MASTER_PID,
            "point": [0, 1.6, -1],
            "dist": 2,
        }
        page.evaluate(HOVER_JS, [fold_hit, [0, 0, -1]])
        page.evaluate("window.__xr.ev({ t: 'select', hand: 'mouse' })")
    op = sent.value.post_data_json
    assert op["action"] == "collapse" and op["collapsed"] is True, op
    xr_app_full.until(
        f"window.__xr.model().projects.some(p => p.id === '{MASTER_PID}' && p.collapsed)",
        timeout=8000,
    )
    ids = {a["id"] for a in model(page)["agents"]}
    assert MASTER in ids and MEMBER not in ids, ids
