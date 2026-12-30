"""Crystals and the agents around them in the user space: the scene with or without the docs
project's crystal, a grip that takes exactly one object, and a ray that reaches a crystal. On the
live session of livekit.py."""

import json
import math

from e2e.livekit import add, hands, near_pose, norm, pad_reach, set_aim, sub
from e2e.roomkit import aim_pose, api_post
from e2e.spherekit import GID, enter, pulled_into_user_space
from e2e.xrapp import drawn

# the fixture fleet's project in the group of GID: two members and no master, so its head is a
# crystal with its ring
PID = "p-docs"
MEMBERS = ("box1/claude-fx08", "box1/fake-fx12")

SIDES = (
    (0, 0, 1),
    (1, 0, 1),
    (-1, 0, 1),
    (0, 1, 1),
    (0, -1, 1),
    (1, 1, 0),
    (-1, 1, 0),
    (1, -1, 0),
    (-1, -1, 0),
    (0, 1, 0),
    (0, -1, 0),
    (1, 0, 0),
    (-1, 0, 0),
    (1, 1, 1),
    (-1, 1, 1),
    (1, -1, 1),
    (-1, -1, 1),
)


def crystal_scene(app, tuning=None, project=True):
    """The live session with the menu out of the way, in Ray aim, the sphere of GID pulled into
    the user space: (page, where the sphere is). Without `project` its crystal is taken away."""
    page = enter(app, tuning)
    if not project:
        res = api_post(page, "/api/groups", {"op": "project", "action": "rm", "project": PID})
        assert "error" not in res, res
    there = f"window.__xr.model().projects.some(q => q.id === '{PID}')"
    app.until(there if project else "!" + there, timeout=8000)
    set_aim(page, "ray")
    return page, pulled_into_user_space(app, GID)


def projects(page):
    return page.evaluate("window.__xr.model().projects")


def project_of(page, pid=PID):
    return next(q for q in projects(page) if q["id"] == pid)


def clear_side(page, kind, ref, at, k):
    """The direction from which a hand `k` m from the object at `at` has nothing else in its way:
    the candidate whose hand spot and ray keep the most distance from every other drawn agent and
    crystal."""
    model = page.evaluate("window.__xr.model()")
    others = [
        drawn(page, "agent", a["id"])
        for a in model["agents"]
        if not (kind == "agent" and a["id"] == ref)
    ]
    others += [
        drawn(page, "project", q["id"])
        for q in model["projects"]
        if not (kind == "project" and q["id"] == ref)
    ]

    def gap(q, hand):
        d = sub(at, hand)
        t = sum((q[i] - hand[i]) * d[i] for i in range(3)) / (sum(x * x for x in d) or 1)
        return math.dist(q, add(hand, d, max(0.0, min(1.0, t))))

    def score(u):
        hand = add(at, u, k)
        return min([gap(q, hand) for q in others] or [9])

    return max((norm(v) for v in SIDES), key=score)


def grip_grab(app, kind, ref, at, k=0.1):
    """The right hand `k` m from the object at `at`, on the side where nothing else is in reach
    (inside its grab padding), and a grip press: a near grab of it. Returns the hand's pose."""
    page = app.page
    k = pad_reach(page, kind, ref, k)
    start = near_pose(at, add(at, clear_side(page, kind, ref, at, k)), k)
    page.evaluate(
        "m => { const ps = (window.__xrmockPoses || [null, null]).slice(); ps[1] = m;"
        " window.__xrmockPoses = ps; }",
        start,
    )
    app.until(f"(window.__xr.near().targets.right || {{}}).id === {json.dumps(ref)}", timeout=4000)
    page.evaluate("window.__xrmockFire(1, 'squeezestart')")
    app.until(f"(window.__xr.near().grabs.right || {{}}).id === {json.dumps(ref)}", timeout=3000)
    return start


def ray_on_project(app, pid, at, k=0.7):
    """The right hand `k` m from the crystal at `at` with its ray on the crystal (the hover names
    it as `project`): the first side, best first, where no agent stands in the ray's way. Returns
    the hand's pose."""
    page = app.page
    best = clear_side(page, "project", pid, at, k)
    for u in [best, *(norm(v) for v in SIDES)]:
        pose = aim_pose(add(at, u, k), at)
        hands(page, None, pose)
        page.wait_for_timeout(350)
        if (page.evaluate("window.__xr.hover().right") or {}).get("project") == pid:
            return pose
    raise AssertionError(("no side where the ray is on the crystal", at))
