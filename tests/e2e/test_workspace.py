"""Spheres brought near and sent away, and two hands on one: the old grab path behind its switch,
the count of what is near, stale entries of a saved layout, the excitement a two-hand turn leaves,
and arms that cross while they grip."""

import json
import math

import pytest

from e2e.livekit import OTHER_GID, fire, hands, log_has, norm, shifted, tune
from e2e.roomkit import aim_pose, api_post, pose
from e2e.spherekit import (
    EYE,
    GID,
    enter,
    free_dirs,
    pulled_into_user_space,
    radius,
    settled,
    two_hands_on,
)
from e2e.test_two_hands_turn import quat_angle, turn_between, two_hand_run
from e2e.xrapp import body

pytestmark = pytest.mark.e2e

# Both hands round the sphere on the page's clock: a frame every 16 ms of it, each leg 100 ms,
# the body sampled after every frame.
CROSS_JS = """async ([gid, legs]) => {
  const clock = window.__stepper(), S = [];
  const sample = () => {
    const x = window.__xr.body('group', gid);
    S.push({ pos: x.pos, q: x.q[0], s: x.s });
  };
  let from = window.__xrmockPoses;
  try {
    for (const leg of legs) {
      for (let k = 1; k <= 6; k++) {
        window.__xrmockPoses = leg.map((to, i) => from[i].map((v, j) => v + (to[j] - v) * k / 6));
        await clock.frame(100 / 6);
        sample();
      }
      from = leg;
    }
    for (let k = 0; k < 6; k++) {
      await clock.frame(100 / 6);
      sample();
    }
  } finally {
    await clock.done();
  }
  return S;
}"""


def test_the_legacy_grab_switch_restores_the_old_path(xr_app):
    """Tuning grab.legacy 1: the log names the old grab path and a near grab follows the hand's
    0.2 m move."""
    page = enter(xr_app, {"grab.legacy": 1}, hands=[True, True])
    c = pulled_into_user_space(xr_app, GID)
    rad = radius(page, GID)
    u = free_dirs(page, c, rad, 1)[0]
    origin = [c[i] + u[i] * rad for i in range(3)]
    start = aim_pose(origin, c)
    hands(page, None, start)
    xr_app.until("(window.__xr.near().targets.right || {}).kind === 'group'", timeout=6000)
    fire(page, 1, "squeezestart")
    xr_app.until(f"(window.__xr.near().grabs.right || {{}}).id === '{GID}'", timeout=3000)
    assert log_has(page, "grab path older-grab")
    assert not log_has(page, "grab path rigid")
    p0 = body(page, GID)["pos"]
    page.evaluate(
        "([a, b]) => window.__xrmockMove(1, a, b, 300)", [start, shifted(start, [0.2, 0, 0])]
    )
    page.wait_for_timeout(200)
    p1 = body(page, GID)["pos"]
    assert abs((p1[0] - p0[0]) - 0.2) < 0.03, (p0, p1)
    fire(page, 1, "squeezeend")


def test_the_workspace_counts_only_what_is_near(xr_app):
    """space.wsMax 2. Four spheres are pulled and thrown away one after the other: every pull
    succeeds (landed ones must not stay as ghosts that fill the workspace) and each landing leaves
    no pulled entry outside the user space."""
    page = enter(xr_app, {"space.wsMax": 2})
    for k in range(4):
        gid = (GID, OTHER_GID)[k % 2]
        pulled = page.evaluate("g => window.__xr.pullRef('group', g)", gid)
        assert pulled is True, ("the pull of cycle", k, page.evaluate("window.__xr.toasts()"))
        xr_app.until(f"window.__xr.userSpace({json.dumps(gid)})", timeout=6000)
        c = settled(xr_app, gid)
        out = norm([c[0] - EYE[0], 0.2, c[2] - EYE[2]])
        page.evaluate(
            "([g, v]) => window.__xr.throwRef('group', g, v)", [gid, [x * 4.0 for x in out]]
        )
        xr_app.until(f"!window.__xr.pulled()[{json.dumps(gid)}]", timeout=15000)
        end = settled(xr_app, gid, timeout=12000)
        assert math.dist(end, EYE) > 1.2, ("it landed away from the user", end)
        for ref, place in page.evaluate("window.__xr.pulled()").items():
            inside = page.evaluate("r => window.__xr.userSpace(r)", ref)
            assert inside, ("a pulled entry outside the user space", ref, place)
        toasts = page.evaluate("window.__xr.toasts()")
        assert not any("full" in t for t in toasts or []), toasts
    assert log_has(page, "workspace leave " + GID), page.evaluate("window.__xr.log(60)")


def test_stale_pulled_entries_are_healed_at_load(xr_app):
    """A layout saved with 9 pulled entries outside the user space is healed once the model is
    known: `workspace pruned 9 stale`, none of them left."""
    page = xr_app.page
    layout = page.evaluate("fetch('/api/x/xr/').then(r => r.json())")["layout"]
    stale = {
        f"g-gone{i}": {
            "pos": [3 + i * 0.1, 1.6, -4],
            "rot": [0, 0, 0, 1],
            "space": "local-floor",
            "pulled": True,
        }
        for i in range(9)
    }
    keys = ("home", "background", "groups", "agents", "panels")
    op = {k: layout[k] for k in keys if k in layout}
    op.update({"expect_rev": layout["rev"], "pulled": stale})
    res = api_post(page, f"/api/x/xr/layouts/{layout['id']}", op)
    assert "error" not in res, res
    page = enter(xr_app, menu=True)
    xr_app.until(
        "(window.__xr.log(200) || []).some(l => l.includes('workspace pruned 9 stale'))",
        timeout=6000,
    )
    assert not [k for k in page.evaluate("window.__xr.pulled()") if k.startswith("g-gone")]


def test_a_two_hand_turn_excites_the_layers_and_they_die_away(xr_app):
    """A user turn of the sphere (the two-hand turn) kicks the layers' amplitude; after the release
    the agents turn against the glass, slow below 0.5 degree/s within 3 x sphere.ambDecayS and then
    stop exactly (amplitude 0)."""
    tune(xr_app, {"sphere.ambDecayS": 1.5})
    page, _ = two_hand_run(xr_app)
    b = body(page, GID)
    assert b["ambA"] > 0.05, ("the turn excited the sphere", b["ambA"])

    def rel(x):  # the inner layer against the glass (degrees)
        return turn_between(x["q"][2], x["q"][0])

    def sample(ms):
        return page.evaluate(
            """async ([gid, ms]) => {
              const out = [], t0 = performance.now();
              while (performance.now() - t0 < ms) {
                out.push(window.__xr.body('group', gid));
                await new Promise((r) => setTimeout(r, 100));
              }
              return out;
            }""",
            [GID, ms],
        )

    seen = sample(7000)
    t = [i * 0.1 for i in range(len(seen))]
    turned = abs(rel(seen[min(len(seen) - 1, 20)]) - rel(seen[0]))
    assert turned > 0.2, (
        "the excited layers turned after the release",
        turned,
        [x["ambW"] for x in seen[:20:4]],
    )
    late = [x for x, tt in zip(seen, t, strict=True) if tt >= 3 * 1.5]
    rate = abs(rel(late[-1]) - rel(late[0])) / max(0.1, (len(late) - 1) * 0.1)
    assert rate < 0.5, ("slowed after 3 decay times", rate)
    assert seen[-1]["ambA"] == 0 and seen[-1]["ambW"] == 0, (seen[-1]["ambA"], seen[-1]["ambW"])
    stop = sample(1000)
    drift = max(turn_between(b["q"][i], stop[0]["q"][i]) for b in stop for i in range(3))
    assert drift < 0.01, "stopped"


def test_crossing_the_arms_while_gripping_a_sphere_turns_it_continuously(xr_app):
    """Both grips on a sphere, then the hands swap sides by swinging round the sphere's centre (the
    left hand passes to the right of the right one: the arms cross). Sampled every frame: the glass
    turns about the vertical by half a revolution without one step larger than 8 degrees (it used
    to flip across the plane through the hands), the scale and the centre never jump."""
    page = enter(xr_app)
    c, left, right = two_hands_on(xr_app, GID)
    d = [left[i] - c[i] for i in range(3)]
    rad = math.hypot(d[0], d[2])
    phase = math.atan2(d[2], d[0])
    legs = []
    for k in range(1, 13):
        t = phase + math.pi * k / 12
        off = 0.08 * math.sin(math.pi * k / 12)  # one above the other, never through one point
        a = [c[0] + rad * math.cos(t), left[1] + off, c[2] + rad * math.sin(t)]
        b = [c[0] - rad * math.cos(t), right[1] - off, c[2] - rad * math.sin(t)]
        legs.append([pose(*a), pose(*b)])
    seen = page.evaluate(CROSS_JS, [GID, legs])
    assert len(seen) > 70, len(seen)
    steps = [quat_angle(seen[i]["q"], seen[i - 1]["q"]) for i in range(1, len(seen))]
    assert max(steps) < 8, ("the glass flipped", max(steps), sorted(steps)[-6:], len(seen))
    turned = quat_angle(seen[-1]["q"], seen[0]["q"])
    assert turned > 120, ("the glass turned with the half revolution", turned)
    assert max(abs(x["s"] - seen[0]["s"]) for x in seen) < 0.05, "the scale stayed"
    jumps = [math.dist(seen[i]["pos"], seen[i - 1]["pos"]) for i in range(1, len(seen))]
    assert max(jumps) < 0.05, "no jump of the centre"
    fire(page, 0, "squeezeend")
    fire(page, 1, "squeezeend")
