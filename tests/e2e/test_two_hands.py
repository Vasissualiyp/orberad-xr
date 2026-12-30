"""Both grips on a sphere: it grows by the ratio of the hand distances, the neighbours fade and
come back, and when one or both grips let go nothing jumps, shrinks or flies off."""

import contextlib
import math
import re

import pytest

from e2e import xrtime
from e2e.livekit import fire, frames_run, hands, log_has, move
from e2e.roomkit import pose
from e2e.spherekit import (
    EYE,
    GID,
    add,
    body_of,
    both_targets,
    enter,
    group_of,
    is_layout_save,
    model,
    opposite,
    pending_done,
    place,
    saved_group,
    saved_layout,
    settled,
    shell_spot,
    two_hands_on,
    two_move,
)
from e2e.xrapp import body

pytestmark = pytest.mark.e2e


def spread_about(c, point, k):
    """`point` at `k` times its offset from `c`."""
    return [c[i] + (point[i] - c[i]) * k for i in range(3)]


def spread(page, c, left, right, k, ms=200):
    a, b = spread_about(c, left, k), spread_about(c, right, k)
    two_move(page, a, b, ms)
    page.wait_for_timeout(250)
    frames_run(page, 3)  # the sphere has followed the hands to where they are now
    return a, b


def test_two_hands_scale_a_sphere_exactly_neighbours_turn_into_faint_symbols_and_come_back(
    xr_app,
):
    page = enter(xr_app, menu=True)
    c, left, right = two_hands_on(xr_app, GID)  # both hands on the glass, on opposite sides

    spread(page, c, left, right, 3)
    # converges under frame lag; same tolerance, the assertion reports the value
    with contextlib.suppress(AssertionError):
        xrtime.settle(page, f"Math.abs({body_of(GID)}.s - 3) < 0.05", timeout=8000)
    b = body(page, GID)
    assert abs(b["s"] - 3) < 0.05, b  # exactly the ratio of the hand distances: no lag
    assert math.dist(b["pos"], c) < 0.05, (b["pos"], c)  # the midpoint stayed on the same point
    spread(page, c, left, right, 8)
    xr_app.until("window.__xr.faded().length > 0", timeout=3000)
    faded = page.evaluate("window.__xr.faded()")
    assert GID not in faded
    spread(page, c, left, right, 1)
    xr_app.until("window.__xr.faded().length === 0", timeout=3000)  # they come back
    b1 = body(page, GID)
    assert abs(b1["s"] - 1) < 0.05, b1
    spread(page, c, left, right, 2.5)
    with page.expect_request(is_layout_save, timeout=4000) as sent:
        fire(page, 1, "squeezeend")
    saved = sent.value.post_data_json["groups"][GID]
    assert abs(saved["scale"] - 2.5) < 0.05, saved  # part of the place, nothing keeps moving
    fire(page, 0, "squeezeend")
    page.wait_for_timeout(500)
    b2 = body(page, GID)
    assert abs(b2["s"] - 2.5) < 0.05 and math.hypot(*b2["v"]) < 1e-6, b2


def test_two_grips_then_one_lets_go_the_other_hand_carries_and_the_scale_stays(xr_app):
    """A sphere scaled by both grips keeps the scale when one grip lets go, the remaining hand
    carries it on (no jump), its release ends the move; scaled up around the user it is neither
    shrunk nor pushed away, saved and kept on redraw."""
    page = enter(xr_app, menu=True)
    c, left, right = two_hands_on(xr_app, GID)
    _, b = spread(page, c, left, right, 2)
    before = body(page, GID)
    fire(page, 0, "squeezeend")  # one grip lets go
    xr_app.until(
        "(() => { const n = window.__xr.near(); return !n.pinch && !!n.grabs.right"
        f" && n.grabs.right.id === '{GID}'; }})()",
        timeout=3000,
    )
    page.wait_for_timeout(150)
    now = body(page, GID)
    assert math.dist(now["pos"], before["pos"]) < 0.01 and abs(now["s"] - before["s"]) < 0.01, (
        before,
        now,
    )  # no jump, same size
    move(page, 1, pose(*b), pose(b[0] + 0.3, b[1], b[2]), 400)
    page.wait_for_timeout(300)
    moved = body(page, GID)
    assert abs(moved["pos"][0] - before["pos"][0] - 0.3) < 0.03 and abs(moved["s"] - 2) < 0.05, (
        before,
        moved,
    )  # carried
    fire(page, 1, "squeezeend")
    rest = settled(xr_app, GID)
    # the landing is saved by the next frame's settle pass: wait for the save itself
    xr_app.until(
        f"(() => {{ const g = (window.__xr.layout().groups || {{}})['{GID}'];"
        " return !!g && Math.abs((g.scale || 1) - 2) < 0.05; })()",
        timeout=4000,
    )
    pending_done(xr_app)
    saved = saved_group(
        page,
        GID,
        lambda g: abs((g.get("scale") or 1) - 2) < 0.05 and math.dist(g["pos"], rest) < 0.02,
    )
    assert abs(saved["scale"] - 2) < 0.05 and math.dist(saved["pos"], rest) < 0.02, saved
    # scaled up around the user: both grips go far apart, then let go one after the other: the
    # size and the place stay
    g = group_of(model(page), GID)
    c, left, right = two_hands_on(xr_app, GID, {**g, "r": g["r"] * g["scale"]})
    spread(page, c, left, right, 5)
    big = body(page, GID)
    assert math.dist(big["pos"], EYE) < big["r"] * big["s"], ("the eye is inside", big)
    fire(page, 1, "squeezeend")
    fire(page, 0, "squeezeend")
    settled(xr_app, GID)
    pending_done(xr_app)
    page.wait_for_timeout(500)
    after = body(page, GID)
    assert abs(after["s"] - big["s"]) < 0.05 and math.dist(after["pos"], big["pos"]) < 0.05, (
        big,
        after,
    )  # not shrunk, not pushed
    page.evaluate("window.__xr.setSide('left')")  # a full re-layout keeps it
    page.evaluate("window.__xr.setSide('front')")
    page.wait_for_timeout(500)
    again = body(page, GID)
    assert abs(again["s"] - big["s"]) < 0.05 and math.dist(again["pos"], after["pos"]) < 0.05, (
        after,
        again,
    )
    saved = saved_layout(page)["groups"][GID]
    assert abs(saved["scale"] - big["s"]) < 0.05, saved


# the left hand runs outward, a pose per frame; the right grip lets go after four frames, the left
# one `gap` ms later: the body before the first release and a frame after it
RELEASE_BOTH_JS = """async ([gid, poses, ms, gap]) => {
  const clock = window.__stepper(), seen = {};
  let right = null, left = false;
  try {
    for (let k = 0; k < poses.length; k++) {
      window.__xrmockPoses = [poses[k], window.__xrmockPoses[1]];
      await clock.frame(ms);
      if (k === 3) {
        seen.pre = window.__xr.body('group', gid).pos;
        window.__xrmockFire(1, 'squeezeend');
        right = clock.now();
        await clock.frame(0);
        seen.first = window.__xr.body('group', gid).pos;
      }
      if (right !== null && !left && clock.now() - right >= gap) {
        window.__xrmockFire(0, 'squeezeend');
        left = true;
      }
    }
  } finally {
    await clock.done();
  }
  return seen;
}"""


@pytest.mark.parametrize("gap", [0, 40, 100, 300])
def test_two_grips_released_together_drop_the_sphere_in_place(xr_app, gap):
    """Both grips resize a sphere; the right one lets go, then the left (gap ms later) while the
    left hand moves outward at 1.5 m/s. Within the 150 ms grace the sphere is dropped exactly where
    the pinch left it (no coast, no throw); a gap of 300 ms is a normal one-hand carry and release
    (the hand's speed counts)."""
    page = enter(xr_app, menu=True)
    c, left, right = two_hands_on(xr_app, GID)
    a, b = spread_about(c, left, 1.3), spread_about(c, right, 1.3)
    two_move(page, a, b, 300)
    page.wait_for_timeout(300)
    out = [a[i] - c[i] for i in range(3)]
    out = [x / math.hypot(*out) for x in out]
    # the left hand starts moving outward (1.5 m/s) just before the grips let go
    n = 36
    poses = [pose(*add(a, out, 0.9 * k / n)) for k in range(1, n + 1)]
    seen = page.evaluate(RELEASE_BOTH_JS, [GID, poses, 600 / n, gap])
    pre, first = seen["pre"], seen["first"]
    assert math.dist(pre, first) < 0.002, ("no snap from two hands to one", pre, first)
    page.wait_for_timeout(1000)
    lines = page.evaluate("window.__xr.log(80)")
    rel = [ln for ln in lines if f"release group {GID}" in ln]
    assert rel, lines
    if gap < 150:
        assert any("(two-hand grace) at 0.00 m/s" in ln for ln in rel), rel
        now = place(page, GID)
        assert math.dist(now, first) < 0.001, ("dropped in place", first, now)
    else:
        speed = float(re.search(r"at ([0-9.]+) m/s", rel[-1]).group(1))
        assert "two-hand grace" not in rel[-1] and speed > 0.5, rel


def angle_between(a, b):
    """Degrees between the turns of two quaternions."""
    d = abs(sum(a[i] * b[i] for i in range(4)))
    return math.degrees(2 * math.acos(min(1.0, d)))


# the body and the left hand sampled each frame (4 ms of the page's clock) while the right grip lets
# go and the hands move: the left one 1000 ms outward, the right one for 100 ms, still held
SNAP_JS = """async ([gid, a, far, b, back]) => {
  const clock = window.__stepper(), S = [];
  const at = (p, q, k) => p.map((v, i) => v + (q[i] - v) * Math.max(0, Math.min(1, k)));
  let released = false;
  try {
    for (let t = 4; t <= 1060; t += 4) {
      window.__xrmockPoses = [at(a, far, t / 1000), at(b, back, t / 100)];
      await clock.frame(4);
      if (t >= 100 && !released) {
        released = true;
        S.push({ mark: 'release', t: clock.now() });
        window.__xrmockFire(1, 'squeezeend');
      }
      const x = window.__xr.body('group', gid), h = window.__xrmockPoses[0];
      S.push({ t: clock.now(), pos: x.pos, q: x.q[0], hand: [h[12], h[13], h[14]],
        held: !!(window.__xr.near().grabs.right) });
    }
  } finally {
    await clock.done();
  }
  return S;
}"""


@pytest.mark.parametrize("grace", [0, 150])
def test_two_hands_to_one_hand_never_snaps_the_sphere(xr_app, grace):
    """Both grips turn the sphere 25 degrees about the forward axis and scale it (the glass now
    differs from the first hand's old one-hand relation); then, with BOTH hands still moving, the
    right grip lets go and the left hand carries on outward at 0.3 m/s. Sampled every 4 ms of the
    page's clock: the glass never turns at the transition (within 0.3 deg of its two-hand pose: the
    left hand does not turn), the centre never jumps (each step within the hand's travel + 3 mm),
    and after the transition (and after the grace window, when there is one) it keeps one offset to
    the left hand (rigid)."""
    page = enter(xr_app, {"grab.releaseGraceMs": grace})
    m = model(page)
    g = group_of(m, GID)
    c = g["pos"]
    left = shell_spot(m, g, xy=True)
    right = opposite(c, left)
    hands(page, pose(*left), pose(*right))
    both_targets(xr_app)
    fire(page, 0, "squeezestart")
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.near().pinch", timeout=3000)
    # the hand line turns 25 degrees about the view axis (z) and spreads 10 %: the glass turns
    th = math.radians(25)
    d0 = [left[i] - c[i] for i in range(3)]
    rd = [
        (d0[0] * math.cos(th) - d0[1] * math.sin(th)) * 1.1,
        (d0[0] * math.sin(th) + d0[1] * math.cos(th)) * 1.1,
        d0[2] * 1.1,
    ]
    a = [c[i] + rd[i] for i in range(3)]
    b = [c[i] - rd[i] for i in range(3)]
    two_move(page, a, b, 400)
    page.wait_for_timeout(200)
    q_two = body(page, GID)["q"][0]
    assert angle_between(q_two, [0, 0, 0, 1]) > 10, ("the two hands turned the glass", q_two)
    out = [a[i] - c[i] for i in range(3)]
    out = [x / math.hypot(*out) for x in out]
    far = add(a, out, 0.3)  # 0.3 m in 1 s: 0.3 m/s
    back = add(b, out, -0.05)
    samples = page.evaluate(SNAP_JS, [GID, pose(*a), pose(*far), pose(*b), pose(*back)])
    fire(page, 0, "squeezeend")
    at = next(i for i, s in enumerate(samples) if s.get("mark") == "release")
    t_rel = samples[at]["t"]
    s = [x for x in samples if "pos" in x]
    assert len(s) > 100, len(s)
    # the glass never turns: the left hand does not turn, and nothing re-locks the first grab's
    # orientation
    worst = max(angle_between(x["q"], q_two) for x in s)
    assert worst < 0.3, ("the glass turned at the two -> one hand transition", worst)
    # the centre never jumps: each change within the hand's travel since the previous change (one
    # frame or more) + 3 mm
    t_chg = s[0]["t"]
    for i in range(1, len(s)):
        step = math.dist(s[i]["pos"], s[i - 1]["pos"])
        if step < 1e-9:
            continue
        # +16 ms: the mock moves the hand in 8 ms timer ticks and the frame / sample phases
        # jitter; a snap is centimetres
        assert step <= 0.3 * (s[i]["t"] - t_chg + 16) / 1000 + 0.003, (
            "a snap",
            step,
            s[i]["t"] - t_chg,
            s[i]["t"] - t_rel,
        )
        t_chg = s[i]["t"]
    # it moved with the hand after all (not left behind)
    assert math.dist(s[-1]["pos"], s[0]["pos"]) > 0.15, (s[0]["pos"], s[-1]["pos"])
    # rigid after the transition (and the grace window): one offset to the left hand, within one
    # frame of hand travel
    after = [x for x in s if x["t"] > t_rel + grace + 120]
    assert len(after) > 20
    offs = [[x["pos"][k] - x["hand"][k] for k in range(3)] for x in after]
    widest = max(math.dist(o, offs[0]) for o in offs)
    assert widest < 0.012, ("it follows the left hand rigidly", widest)
    assert log_has(page, f"carry group {GID} with the left hand", 120)


# the body sampled each frame (4 ms of the page's clock) for 1.2 s around the release of one grip
SCALE_JS = """async ([gid, rel]) => {
  const clock = window.__stepper(), S = [];
  try {
    for (let t = 4; t <= 1260; t += 4) {
      await clock.frame(4);
      if (t === 60) window.__xrmockFire(rel, 'squeezeend');
      const x = window.__xr.body('group', gid), n = window.__xr.near();
      S.push({ t: clock.now(), pos: x.pos, s: x.s, r: x.r,
        held: !!(n.grabs.left || n.grabs.right) });
    }
  } finally {
    await clock.done();
  }
  return S;
}"""


@pytest.mark.parametrize("grace", [0, 150])
@pytest.mark.parametrize("rel_idx", [0, 1])
def test_two_hands_to_one_hand_keeps_the_scale_and_the_remaining_hand_holds(xr_app, grace, rel_idx):
    """Both grips scale a sphere up 1.8x, then one lets go: the scale (sampled every 4 ms of the
    page's clock for 1.2 s) stays within 0.5 %, the centre never jumps (1 mm while the remaining
    hand is still), the remaining hand is still inside the grab padding of the scaled sphere, and
    after its final release the saved place carries the scale (also after a re-layout)."""
    page = enter(xr_app, {"grab.releaseGraceMs": grace})
    c, left, right = two_hands_on(xr_app, GID)
    k = 1.8
    a, b = spread_about(c, left, k), spread_about(c, right, k)
    two_move(page, a, b, 400)
    page.wait_for_timeout(250)
    big = body(page, GID)
    assert abs(big["s"] - k) < 0.05, big
    keep = [a, b][1 - rel_idx]
    samples = page.evaluate(SCALE_JS, [GID, rel_idx])
    s = [x for x in samples if "pos" in x]
    assert len(s) > 100
    worst = max(abs(x["s"] - big["s"]) / big["s"] for x in s)
    assert worst < 0.005, (
        "the scale changed at the two -> one hand transition",
        worst,
        [x["s"] for x in s[::40]],
    )
    jump = max(math.dist(x["pos"], big["pos"]) for x in s)
    assert jump < 0.001, ("the centre jumped with the hand still", jump)
    fin = s[-1]
    assert fin["held"], "the remaining hand still holds the sphere"
    assert math.dist(keep, fin["pos"]) <= fin["r"] * fin["s"] + 0.15 + 0.02, (
        "the remaining hand is outside the grab padding",
        math.dist(keep, fin["pos"]),
        fin["r"] * fin["s"],
    )
    fire(page, 1 - rel_idx, "squeezeend")
    settled(xr_app, GID)
    pending_done(xr_app)
    page.wait_for_timeout(400)
    after = body(page, GID)
    assert abs(after["s"] - big["s"]) / big["s"] < 0.005, (big, after)
    saved = saved_layout(page)["groups"][GID]
    assert abs(saved["scale"] - big["s"]) / big["s"] < 0.005, saved
    page.evaluate("window.__xr.setSide('left')")
    page.evaluate("window.__xr.setSide('front')")
    page.wait_for_timeout(500)
    again = body(page, GID)
    assert abs(again["s"] - big["s"]) / big["s"] < 0.005, (after, again)
