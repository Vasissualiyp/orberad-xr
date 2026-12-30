"""Both grips turn a sphere while the hands move and the grip poses drop out now and then: the
glass turns as one body with its agents, and after the release it stays exactly where it is."""

import itertools
import math

import pytest

from e2e.livekit import tune
from e2e.roomkit import pose
from e2e.spherekit import (
    GID,
    agents_drawn,
    body_of,
    both_targets,
    enter,
    group_of,
    model,
    opposite,
    pulled_into_user_space,
    radius,
    settled,
    shell_spot,
)

pytestmark = pytest.mark.e2e

# The right grip joins at 50 ms, the left at 1 s; both let go later. Both hands are scripted in the
# page: sway and turn of the pair, seeded noise, and a grip dropout on alternating hands.
DRIVER_JS = """async ([gid, agents, plan]) => {
  // plan: events {at: ms, i, type}; the hands move by a script: centre-relative spots + slow 3D
  // motion + noise, both sources
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const qm = (a, b) => [
    a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1], a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
    a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3], a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
  const qa = (ax, a) => {
    const s = Math.sin(a / 2);
    return [ax[0]*s, ax[1]*s, ax[2]*s, Math.cos(a / 2)];
  };
  const mat = (q, p) => {
    const [x, y, z, w] = q;
    return [1-2*(y*y+z*z), 2*(x*y+z*w), 2*(x*z-y*w), 0, 2*(x*y-z*w), 1-2*(x*x+z*z), 2*(y*z+x*w), 0,
      2*(x*z+y*w), 2*(y*z-x*w), 1-2*(x*x+y*y), 0, p[0], p[1], p[2], 1];
  };
  const gq = m => { const t = m[0] + m[5] + m[10]; let x, y, z, w;
    if (t > 0) {
      const S = Math.sqrt(t + 1) * 2;
      w = S / 4; x = (m[6] - m[9]) / S; y = (m[8] - m[2]) / S; z = (m[1] - m[4]) / S; }
    else if (m[0] > m[5] && m[0] > m[10]) {
      const S = Math.sqrt(1 + m[0] - m[5] - m[10]) * 2;
      w = (m[6] - m[9]) / S; x = S / 4; y = (m[4] + m[1]) / S; z = (m[8] + m[2]) / S; }
    else if (m[5] > m[10]) {
      const S = Math.sqrt(1 + m[5] - m[0] - m[10]) * 2;
      w = (m[8] - m[2]) / S; x = (m[4] + m[1]) / S; y = S / 4; z = (m[9] + m[6]) / S; }
    else {
      const S = Math.sqrt(1 + m[10] - m[0] - m[5]) * 2;
      w = (m[1] - m[4]) / S; x = (m[8] + m[2]) / S; y = (m[9] + m[6]) / S; z = S / 4; }
    return [x, y, z, w]; };
  // on a clock of the page's own, a frame every 11 ms of it
  const clock = window.__stepper();
  const P = plan.P, S = [], fired = new Set();
  const handAt = (i, ms) => {
    // P.freezeAt: the motion stops there (the noise goes on)
    const s = Math.min(ms, P.freezeAt || Infinity) / 1000, base = P.base[i];
    // the hands sway together (a carry) and the line between them turns slowly about y and z
    const yaw = P.turn * Math.sin(s * 1.3), roll = P.turn * 0.5 * Math.sin(s * 0.9);
    const c = P.c, d = [base[0] - c[0], base[1] - c[1], base[2] - c[2]];
    const q = qm(qa([0, 1, 0], yaw), qa([0, 0, 1], roll));
    const x = q[0], y = q[1], z = q[2], w = q[3];
    const r = [d[0]*(1-2*(y*y+z*z)) + d[1]*2*(x*y-z*w) + d[2]*2*(x*z+y*w),
      d[0]*2*(x*y+z*w) + d[1]*(1-2*(x*x+z*z)) + d[2]*2*(y*z-x*w),
      d[0]*2*(x*z-y*w) + d[1]*2*(y*z+x*w) + d[2]*(1-2*(x*x+y*y))];
    const sway = [P.sway * Math.sin(s * 2.1), P.sway * 0.5 * Math.sin(s * 1.7),
      P.sway * 0.4 * Math.cos(s * 1.1)];
    const n = () => rnd() * 2 * P.noise;
    const pos = [c[0] + r[0] + sway[0] + n(), c[1] + r[1] + sway[1] + n(),
      c[2] + r[2] + sway[2] + n()];
    const qn = qm(qa([1, 0, 0], rnd() * 2 * P.rnoise), qm(qa([0, 1, 0], rnd() * 2 * P.rnoise), q));
    return mat(qn, pos);
  };
  try {
    for (let ms = 0; ms <= plan.end; ms += 11) {
      const m = [handAt(0, ms), handAt(1, ms)];
      // the target ray is the grip turned 40 degrees down and 6 cm forward (a controller's ray is
      // not its grip)
      const ray = g => {
        const q = qm(gq(g), qa([1, 0, 0], -0.7));
        const f = [-g[8] * 0.06, -g[9] * 0.06, -g[10] * 0.06];
        return mat(q, [g[12] + f[0], g[13] + f[1], g[14] + f[2]]);
      };
      window.__xrmockPoses = [ray(m[0]), ray(m[1])];
      // a one-frame grip dropout every P.dropEvery ms on alternating hands (the ray answers alone)
      if (P.dropEvery && ms > 300) {
        const k = Math.floor(ms / P.dropEvery);
        if (ms - k * P.dropEvery < 12) m[k % 2] = null;
      }
      window.__xrmockGrips = m;
      for (const [k, ev] of plan.events.entries()) if (!fired.has(k) && ms >= ev.at) {
        fired.add(k); window.__xrmockFire(ev.i, ev.type); S.push({ mark: ev.type + ev.i, t: ms }); }
      const b = window.__xr.body('group', gid);
      if (b) S.push({ t: ms, pos: b.pos, q0: b.q ? b.q[0] : null, q1: b.q ? b.q[1] : null, s: b.s,
        held: b.held, ag: agents.map(a => window.__xr.drawnAt('agent', a)) });
      await clock.frame(11);
    }
  } finally {
    await clock.done();
  }
  return S;
}"""


def two_hand_run(app, plan_extra=None, params=None, pulled=True):
    """The script above on the sphere of GID, in the user space or at its place."""
    page = enter(app)
    c = pulled_into_user_space(app, GID) if pulled else settled(app, GID)
    m = model(page)
    g = group_of(m, GID)
    now = dict(g, pos=c, r=radius(page, GID))
    drawn_now = dict(
        m, agents=[dict(a, pos=p) for a, p in zip(m["agents"], agents_drawn(page), strict=True)]
    )
    left = shell_spot(drawn_now, now)
    right = opposite(c, left)
    agents = [a["id"] for a in m["agents"] if a.get("gid") == GID][:6]
    script = {
        "c": c,
        "base": [left, right],
        "turn": 0.5,
        "sway": 0.08,
        "noise": 0.0005,
        "rnoise": 0.0015,
        "dropEvery": 300,
    }
    script.update(params or {})
    page.evaluate("ps => { window.__xrmockPoses = ps; }", [pose(*left), pose(*right)])
    both_targets(app)
    events = [
        {"at": 50, "i": 1, "type": "squeezestart"},
        {"at": 1000, "i": 0, "type": "squeezestart"},
        {"at": 2600, "i": 1, "type": "squeezeend"},
        {"at": 3000, "i": 0, "type": "squeezeend"},
    ]
    plan = {"P": script, "end": 4200, "events": events, **(plan_extra or {})}
    return page, page.evaluate(DRIVER_JS, [GID, agents, plan])


def quat_angle(a, b):
    d = abs(sum(a[i] * b[i] for i in range(4)))
    return math.degrees(2 * math.acos(min(1.0, d)))


def turn_between(a, b):
    """The angle (deg) of a * inverse(b)."""
    ib = [-b[0], -b[1], -b[2], b[3]]
    q = [
        a[3] * ib[0] + a[0] * ib[3] + a[1] * ib[2] - a[2] * ib[1],
        a[3] * ib[1] - a[0] * ib[2] + a[1] * ib[3] + a[2] * ib[0],
        a[3] * ib[2] + a[0] * ib[1] - a[1] * ib[0] + a[2] * ib[3],
        a[3] * ib[3] - a[0] * ib[0] - a[1] * ib[1] - a[2] * ib[2],
    ]
    return quat_angle(q, [0, 0, 0, 1])


def marked(samples, mark):
    return next(x["t"] for x in samples if x.get("mark") == mark)


def bodies(samples):
    return [x for x in samples if "pos" in x and x["q0"]]


@pytest.mark.parametrize("pulled", [True, False])
def test_a_second_grip_turns_the_sphere_as_one_body_through_grip_dropouts(xr_app, pulled):
    """The right grip carries the sphere, the left grip joins after 1 s, both hands keep moving
    (sway 8 cm, the hand line turning +-29 degrees about y and +-14 about z, 0.5 mm / 0.1 degree
    noise) and every 300 ms one hand's grip pose drops out for a frame (the target ray, 6 cm and 40
    degrees off, answers alone). Reading the two-hand poses with a fallback to the ray would throw
    the sphere ~3 cm and turn it for a frame at each dropout. Every frame step of the centre is
    within the hands' travel (no jump), the glass turns no faster than the hands, and the agents
    never turn relative to the glass from the second grip on (they turn with it as one body)."""
    page, samples = two_hand_run(xr_app, pulled=pulled)
    t2 = marked(samples, "squeezestart0")
    t_end = marked(samples, "squeezeend1")
    s = bodies(samples)
    two = [x for x in s if t2 + 40 < x["t"] < t_end]
    assert len(two) > 80, len(two)
    # no jump: the hands move at most ~0.25 m/s (sway + turn); a held frame catches up the next one
    # (+ one frame); a dropout jump was 30 mm
    for a, b in itertools.pairwise(s):
        if t2 - 40 < b["t"] < t_end:
            step = math.dist(a["pos"], b["pos"])
            assert step <= 0.25 * (b["t"] - a["t"] + 34) / 1000 + 0.0015, (
                "a jump",
                b["t"] - t2,
                step,
            )
    # continuity at the second grip itself: the last sample before it and the first after it
    # differ by the hands' travel only
    pre = [x for x in s if x["t"] <= t2][-1]
    post = next(x for x in s if x["t"] > t2 + 20)
    assert math.dist(pre["pos"], post["pos"]) <= 0.25 * (post["t"] - pre["t"] + 34) / 1000 + 0.0015
    assert turn_between(post["q0"], pre["q0"]) <= 40 * (post["t"] - pre["t"] + 34) / 1000 + 0.1
    # the glass turns no faster than the hands (their line turns <= ~45 deg/s): over every 100 ms
    for a in two:
        b = next((x for x in two if x["t"] >= a["t"] + 100), None)
        if b:
            rate = turn_between(b["q0"], a["q0"]) / ((b["t"] - a["t"]) / 1000)
            assert rate < 90, ("the glass spun", a["t"] - t2, turn_between(b["q0"], a["q0"]))
    # the agents turn WITH the glass: their orientation relative to it never changes while both
    # hands hold
    rel0 = None
    for x in two:
        r = turn_between(x["q1"], x["q0"])
        rel0 = r if rel0 is None else rel0
        assert abs(r - rel0) < 0.1, (
            "the agents turned relative to the glass",
            x["t"] - t2,
            r,
            rel0,
        )
    lines = page.evaluate("window.__xr.log(200)")
    assert any(f"pinch {GID} " in ln and "(held)" in ln for ln in lines), "the dropouts were held"


@pytest.mark.parametrize("mode", ["one-then-other", "both"])
def test_releasing_a_two_hand_grip_leaves_the_sphere_where_it_is(xr_app, mode):
    """After the two-hand turn (hands moving, dropouts) the right grip lets go and the left hand
    carries on; then the left lets go too, after holding still for 250 ms (one-then-other), or both
    let go 40 ms apart (both: inside the grace window). From 120 ms after the last release the
    sphere's centre, its glass and its agents' orientation stay exactly where they are (1 mm, 0.1
    degree) for a second: no snap to a saved place, no re-facing, no spin left over."""
    events = [
        {"at": 50, "i": 1, "type": "squeezestart"},
        {"at": 1000, "i": 0, "type": "squeezestart"},
        {"at": 2600, "i": 1, "type": "squeezeend"},
        {"at": 3000 if mode == "one-then-other" else 2640, "i": 0, "type": "squeezeend"},
    ]
    # the layers' ambient turn would drift the 0.1 degree window; this test measures the physics
    # one-then-other: the carrying hand holds still for 250 ms before it lets go (a moving release
    # is a coast, rightly; the grace release of `both` is zero velocity whatever the hands do, so
    # they keep moving there)
    tune(xr_app, {"amb.on": 0})
    page, samples = two_hand_run(
        xr_app,
        plan_extra={"events": events, "end": 4400},
        params={"freezeAt": 2750} if mode == "one-then-other" else None,
    )
    t_last = max(x["t"] for x in samples if x.get("mark", "").startswith("squeezeend"))
    s = bodies(samples)
    # the right grip's release itself: no jump while the left hand carries on (or the grace holds)
    t1 = marked(samples, "squeezeend1")
    for a, b in itertools.pairwise(s):
        if t1 - 40 < b["t"] < t_last + 40:
            step = math.dist(a["pos"], b["pos"])
            assert step <= 0.25 * (b["t"] - a["t"] + 34) / 1000 + 0.0015, (
                "a jump at the release",
                b["t"] - t1,
            )
    after = [x for x in s if x["t"] > t_last + 120]
    assert len(after) > 50
    first = after[0]
    for x in after:
        since = x["t"] - t_last
        assert math.dist(x["pos"], first["pos"]) < 0.001, (
            "the sphere moved after the release",
            since,
            x["pos"],
            first["pos"],
        )
        assert turn_between(x["q0"], first["q0"]) < 0.1, ("the glass turned after release", since)
        assert turn_between(x["q1"], first["q1"]) < 0.1, ("the agents kept spinning", since)
    assert not page.evaluate(f"{body_of(GID)}.held")
