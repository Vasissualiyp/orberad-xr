"""The head inside a sphere: a double grip expands a sphere of the user space around the user; free
spots for the hands in it, and samples of its body. On the live session of livekit.py."""

import json
import math

from e2e.crystalkit import crystal_scene
from e2e.livekit import add, fire, hands, norm, tune
from e2e.roomkit import aim_pose
from e2e.spherekit import EYE, GID, hand_up, near_is
from e2e.test_immerse import double_grip, group_in_the_user_space, immersed
from e2e.test_two_hands_turn import turn_between
from e2e.xrapp import body

KINDS = ("agent", "project")
SPOT_DIRS = tuple(
    norm(v)
    for v in (
        (1, 0, 0),
        (-1, 0, 0),
        (0, 1, 0),
        (0, -1, 0),
        (0, 0, 1),
        (0, 0, -1),
        (1, 1, 0),
        (-1, 1, 0),
        (1, 0, 1),
        (-1, 0, 1),
        (0.6, 0.2, 0.8),
        (-0.6, 0.2, 0.8),
    )
)


def items(page):
    """The agents and crystals that are targets: (position, radius)."""
    return [
        (c["pos"], c.get("r", 0.05))
        for c in page.evaluate("window.__xr.cands()")
        if c["kind"] in KINDS
    ]


def cands(page, *kinds):
    return [c for c in page.evaluate("window.__xr.cands()") if c["kind"] in (kinds or KINDS)]


def clearest(found, among):
    """The one of `found` whose drawn surface is farthest from every other of `among`."""

    def gap(c):
        return min(
            [math.dist(c["pos"], o["pos"]) - c["r"] - o["r"] for o in among if o is not c] or [9]
        )

    return max(found, key=gap)


def inside(app, project=False, tuning=None):
    """The sphere of GID in the user space, expanded by a double grip (the head inside it), the
    right hand released and away: (page, the sphere's body). With `project` the scene is the one
    with the docs crystal."""
    if project:
        page, _ = crystal_scene(app, tuning)
    else:
        if tuning:
            tune(app, tuning)
        page, _, _ = group_in_the_user_space(app)
    b = body(page, GID)
    # the glass spot farthest from every drawn item (the hand touches the sphere only)
    radius = b["r"] * b["s"]
    drawn = items(page)
    spot = max(
        (add(b["pos"], d, radius) for d in SPOT_DIRS),
        key=lambda q: min([math.dist(q, a) - r for a, r in drawn] or [9]),
    )
    hands(page, None, hand_up(spot))
    near_is(app, GID)
    double_grip(page)
    immersed(app)
    fire(page, 1, "squeezeend")
    hands(page, None, None)
    page.wait_for_timeout(300)
    return page, body(page, GID)


def free_spots(page, big, n=1, sep=0.5):
    """n spots inside the expanded sphere whose distance to every agent's and crystal's drawn
    surface is the largest (the tip and the grip touch nothing there), at least `sep` apart."""
    radius = big["r"] * big["s"]
    drawn = items(page)
    scored = []
    for i in range(-7, 8):
        for j in range(-4, 5):
            for k in range(-7, 8):
                q = [EYE[0] + 0.12 * i, EYE[1] + 0.12 * j, EYE[2] + 0.12 * k]
                if math.dist(q, big["pos"]) > radius * 0.7 or math.dist(q, EYE) < 0.3:
                    continue
                scored.append((min([math.dist(q, a) - r for a, r in drawn] or [9]), q))
    scored.sort(key=lambda t: -t[0])
    out = []
    for d, q in scored:
        if all(math.dist(q, o) >= sep for o in out):
            assert d > 0.15, ("no free spot", d)
            out.append(q)
        if len(out) == n:
            return out
    raise AssertionError(("not enough free spots", n, len(out)))


def tip_in(page, at):
    """The right controller's tip at `at`, its ray going up."""
    hands(page, None, aim_pose(at, [at[0], at[1] + 1, at[2]]))


def tip_on(app, ref, timeout=4000):
    app.until(f"(window.__xr.tip('right') || {{}}).id === {json.dumps(ref)}", timeout=timeout)


def rel_angle(b):
    """The turn of layer 1 relative to the glass (layer 0), radians."""
    return math.radians(turn_between(b["q"][1], b["q"][0]))


def sample_body(page, ms, every=100):
    return page.evaluate(
        """async ([gid, ms, every]) => {
          const out = [], t0 = performance.now();
          while (performance.now() - t0 < ms) {
            out.push(window.__xr.body('group', gid));
            await new Promise((r) => setTimeout(r, every));
          }
          return out;
        }""",
        [GID, ms, every],
    )


def layer_drift(samples):
    """The largest turn (degrees) of any layer of the sampled bodies away from the first sample."""
    first = samples[0]["q"]
    return max(turn_between(b["q"][i], first[i]) for b in samples for i in range(3))
