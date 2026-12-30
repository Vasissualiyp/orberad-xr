"""Swimming: a stroke grip on the empty inside of an expanded sphere moves it with the hand and
lets it glide, a second grip in a stroke is another stroke, two still grips zoom, and the sliders
that turn swimming off give the zoom back."""

import math

import pytest

from e2e.insidekit import free_spots, inside, tip_in
from e2e.livekit import add, fire, hands, norm, sub
from e2e.spherekit import CLOCK_JS, EYE, GID, hand_up, pending_done
from e2e.xrapp import body

pytestmark = pytest.mark.e2e

# Both hands on the page's clock, a frame every 16 ms of it: each hand goes from its first pose to
# its second in [start, start + length] ms; the events fire at their times.
TIMELINE_JS = """async ([moves, events, end]) => {
  const clock = window.__stepper(), fired = new Set();
  const at = (m, t) => {
    const k = Math.max(0, Math.min(1, (t - m.start) / m.length));
    return m.from.map((v, i) => v + (m.to[i] - v) * k);
  };
  try {
    for (let t = 0; t <= end; t += 16) {
      window.__xrmockPoses = moves.map((m) => at(m, t));
      for (const [k, ev] of events.entries()) if (!fired.has(k) && t >= ev.at) {
        fired.add(k);
        window.__xrmockFire(ev.hand, ev.type);
      }
      await clock.frame(16);
    }
  } finally {
    await clock.done();
  }
}"""
# a stroke of the right hand, the release while the hand still moves: the body as held just before
# the release, the glide's speed 150 ms and 600 ms after it
SWIM_STROKE_JS = """async ([poses, ms, gid]) => {
  const sleep = (n) => new Promise((r) => setTimeout(r, n));
  const clock = window.__stepper();
  let held;
  try {
    for (const pose of poses) {
      window.__xrmockPoses = [null, pose];
      await clock.frame(ms);
    }
    held = window.__xr.body('group', gid);
    window.__xrmockFire(1, 'squeezeend');
    await clock.frame(ms);
  } finally {
    await clock.done();
  }
  const swim = window.__xr.swim();
  const v = () => (window.__xr.swim() || { v: [0, 0, 0] }).v;
  await sleep(150);
  const v1 = v();
  await sleep(450);
  return { held, swim, v1, v2: v() };
}"""


def start(app, tuning=None):
    page, big = inside(app, tuning=tuning)
    page.evaluate(CLOCK_JS)
    page.evaluate("window.__xr.menu().hide()")  # no hand at a free spot takes the menu instead
    return page, big


def timeline(page, moves, events, end):
    plan = [{"from": a, "to": b, "start": s, "length": n} for a, b, s, n in moves]
    page.evaluate(TIMELINE_JS, [plan, [{"at": t, "hand": h, "type": e} for t, h, e in events], end])


def test_swim_strokes_move_the_sphere_and_glide_to_a_stop(xr_app):
    """A stroke grip on the empty inside of an expanded sphere moves the sphere 1:1 with the hand
    (grab the world); the release glides it on and it stops (the place is saved once); the head
    stays inside."""
    page, big = start(xr_app)
    hand = free_spots(page, big)[0]
    hands(page, None, hand_up(hand))
    pending_done(xr_app, 8000)  # the expansion's own write has gone out
    page.wait_for_timeout(350)
    dv = norm(sub(EYE, big["pos"]))  # toward the user: never into the wall
    to = add(hand, dv, 0.3)
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.swim()", timeout=2000)
    assert page.evaluate("window.__xr.swim().held") == 1
    assert page.evaluate("window.__xr.pending()") == 0, "swimming writes nothing until it rests"
    n = 19  # 300 ms
    a, b = hand_up(hand), hand_up(to)
    poses = [[x + (y - x) * k / n for x, y in zip(a, b, strict=True)] for k in range(1, n + 1)]
    out = page.evaluate(SWIM_STROKE_JS, [poses, 300 / n, GID])
    moved = sum((out["held"]["pos"][i] - big["pos"][i]) * dv[i] for i in range(3))
    assert abs(moved - 0.3) < 0.03, ("1:1 with the hand", moved)
    sw = out["swim"]
    assert sw and sw["gliding"] and sw["held"] == 0, sw
    v1, v2 = out["v1"], out["v2"]
    assert math.hypot(*v1) > 0.2 and math.hypot(*v2) < math.hypot(*v1), (v1, v2)
    xr_app.until("!window.__xr.swim()", timeout=2500)
    pending_done(xr_app, 8000)
    end = body(page, GID)
    radius = end["r"] * end["s"]
    gap = math.dist(EYE, end["pos"])
    assert gap <= 0.9 * radius + 0.02, ("the head stays inside", gap, radius)
    saved = page.evaluate(f"window.__xr.placeOf('{GID}').pos")
    assert math.dist(saved, end["pos"]) < 0.05  # the place is saved where the glide ended
    assert any("rest (saved)" in ln for ln in page.evaluate("window.__xr.logTail(40)"))


def test_alternate_grips_swim_and_simultaneous_still_grips_zoom(xr_app):
    """The second grip 300 ms after the first (hands moving) is another stroke, never a pinch; two
    grips pressed within 60 ms with still hands zoom (the two-hand pinch)."""
    page, big = start(xr_app)
    left, right = free_spots(page, big, 2)
    dv = norm(sub(EYE, big["pos"]))
    hands(page, hand_up(left), hand_up(right))
    page.wait_for_timeout(450)
    timeline(
        page,
        [
            (hand_up(left), hand_up(add(left, dv, 0.3)), 0, 600),
            (hand_up(right), hand_up(add(right, dv, 0.3)), 300, 400),
        ],
        [(0, 0, "squeezestart"), (300, 1, "squeezestart")],
        700,
    )
    assert page.evaluate("window.__xr.near().pinch") is None, "a second grip in a stroke, no zoom"
    assert page.evaluate("window.__xr.swim().held") == 2
    b1 = body(page, GID)
    moved = sum((b1["pos"][i] - big["pos"][i]) * dv[i] for i in range(3))
    assert moved > 0.2, ("both strokes moved the sphere", moved)
    fire(page, 0, "squeezeend")
    fire(page, 1, "squeezeend")
    xr_app.until("!window.__xr.swim()", timeout=4000)
    hands(page, None, None)
    page.wait_for_timeout(300)
    # both together, hands still: the pinch
    left, right = free_spots(page, body(page, GID), 2)
    hands(page, hand_up(left), hand_up(right))
    page.wait_for_timeout(450)
    timeline(
        page,
        [(hand_up(left), hand_up(left), 0, 1), (hand_up(right), hand_up(right), 0, 1)],
        [(0, 0, "squeezestart"), (60, 1, "squeezestart")],
        96,
    )
    xr_app.until("!!window.__xr.near().pinch", timeout=3000)
    assert not page.evaluate("window.__xr.swim()"), "the zoom took the sphere from the swim"
    s0 = body(page, GID)["s"]
    mid = [(left[i] + right[i]) / 2 for i in range(3)]

    def closer(v):
        return [v[i] + (mid[i] - v[i]) * 0.4 for i in range(3)]

    page.evaluate(
        "([a, b, c, d]) => Promise.all("
        "[window.__xrmockMove(0, a, b, 300), window.__xrmockMove(1, c, d, 300)])",
        [hand_up(left), hand_up(closer(left)), hand_up(right), hand_up(closer(right))],
    )
    page.wait_for_timeout(300)
    s1 = body(page, GID)["s"]
    assert abs(s1 - s0) > 0.05 * s0, ("the scale follows the hands' distance", s0, s1)
    fire(page, 0, "squeezeend")
    fire(page, 1, "squeezeend")


def test_with_swimming_and_the_tip_off_a_second_grip_zooms_and_the_near_rules_pick(xr_app):
    """swim.on 0: a second grip zooms; tip.on 0: no tip target, the near rules pick the agent."""
    page, big = start(xr_app, {"swim.on": 0, "tip.on": 0})
    left, right = free_spots(page, big, 2)
    hands(page, hand_up(left), hand_up(right))
    page.wait_for_timeout(450)
    moved = add(left, sub(EYE, big["pos"]), 0.1)
    timeline(
        page,
        [
            (hand_up(left), hand_up(moved), 0, 600),
            (hand_up(right), hand_up(right), 0, 1),
        ],
        [(0, 0, "squeezestart"), (300, 1, "squeezestart")],
        620,
    )
    xr_app.until("!!window.__xr.near().pinch", timeout=3000)
    assert page.evaluate("window.__xr.swim()") is None
    fire(page, 0, "squeezeend")
    fire(page, 1, "squeezeend")
    hands(page, None, None)
    page.wait_for_timeout(400)
    agent = next(c for c in page.evaluate("window.__xr.cands()") if c["kind"] == "agent")
    tip_in(page, agent["pos"])
    page.wait_for_timeout(500)
    assert page.evaluate("window.__xr.tip('right')") is None
    xr_app.until(f"(window.__xr.near().targets.right || {{}}).id === '{agent['id']}'", 3000)
