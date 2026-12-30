"""Throwing a sphere: a small flick drifts, a deliberate throw flies a parabola on its own line into
the far region, the throw force scales it, a flick in Alyx pulls, and a sphere that was nudged or
thrown stays where its motion ends."""

import math
import re

import pytest
from orberad.testing import plugins, web

from e2e import xrtime
from e2e.conftest import ROOT
from e2e.livekit import OTHER_GID, calm, fire, frames_run, log_has, set_aim
from e2e.roomkit import App, aim_pose, pose
from e2e.spherekit import (
    DIRS,
    EYE,
    GID,
    NO_LAYERS,
    add,
    agents_drawn,
    coast,
    cone_on,
    enter,
    grip_move,
    group_of,
    model,
    near_is,
    pending_done,
    place,
    played,
    posed,
    pulled_into_user_space,
    radius,
    saved_layout,
    settled,
    stroke,
)
from e2e.xrapp import body

pytestmark = pytest.mark.e2e


def release_lines(page, gid, n=200):
    return [
        ln for ln in page.evaluate("n => window.__xr.log(n)", n) if f"release group {gid}" in ln
    ]


def test_a_small_flick_moves_a_group_a_little_and_a_deliberate_throw_goes_far(xr_app):
    """A group in the user space carried by the grip and let go with a 1 m/s flick (up, over the
    head) drifts under 0.3 m (the response curve, no throw, no pull); a group outside the user
    space thrown OUT at ~3.5 m/s flies far (past 2 m from the eye)."""
    page = enter(xr_app)
    gid = OTHER_GID
    c = pulled_into_user_space(xr_app, gid)
    o = [c[0] + 0.05, c[1] - 0.25, c[2] + 0.35]
    s0 = aim_pose(o, c)
    posed(page, None, s0)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(200)
    up = [o[0], o[1] + 0.1, o[2]]
    stroke(page, s0, aim_pose(up, [c[0], c[1] + 0.1, c[2]]), 100)
    rel = settled(xr_app, gid)
    assert math.dist(rel, c) < 0.3, ("a small flick drifts", math.dist(rel, c))
    lines = page.evaluate("window.__xr.log(30)")
    assert any(" near" in ln or ", near" in ln for ln in lines), [
        ln for ln in lines if "release" in ln
    ]
    # a far group (outside the user space, inside the far region) thrown outward at ~3.5 m/s: a
    # parabola, far. First the grip pushes it out to ~1.7 m with the stick (a plain carry, let go
    # still)
    o2 = [0.15, 1.3, -0.15]
    s2 = aim_pose(o2, place(page, gid))
    posed(page, None, s2)
    fire(page, 1, "squeezestart")
    # a single grip on a sphere in the user space is taken after a move or a pause: the stick
    # pushes what is held
    xr_app.until(
        "!!(window.__xr.near().grabs.right || window.__xr.bodyDrags().right"
        " || window.__xr.drags().drag.right)",
        timeout=4000,
    )
    for _ in range(12):
        page.evaluate("window.__xr.ev({ t: 'stick', hand: 'right', x: 0, y: -1, dt: 0.05 })")
    page.wait_for_timeout(200)
    page.evaluate("window.__xr.ev({ t: 'cancel', hand: 'right' })")
    fire(page, 1, "squeezeend")
    far0 = settled(xr_app, gid)
    assert not page.evaluate("g => window.__xr.userSpace(g)", gid), ("pushed out", far0)
    s3 = aim_pose(o2, far0)
    posed(page, None, s3)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(200)
    out = [far0[i] - EYE[i] for i in range(3)]
    out = [x / math.hypot(*out) for x in out]
    o3 = add(o2, out, 0.35)
    stroke(page, s3, aim_pose(o3, add(far0, out, 0.35)), 100)
    end = settled(xr_app, gid, timeout=12000)
    assert math.dist(end, EYE) > 2.0, (
        "a deliberate throw goes far",
        math.dist(end, EYE),
        math.dist(far0, EYE),
    )


def throw_start(app, gid):
    """A hand at the glass of a pulled sphere on the side of the eye, its ray up and back, out of
    the sphere (an agent under the ray would get its padding): the centre, where the hand is, the
    throw's direction and the way the ray points."""
    c = pulled_into_user_space(app, gid)
    r = radius(app.page, gid)
    toward = [EYE[i] - c[i] for i in range(3)]
    toward = [x / math.hypot(*toward) for x in toward]
    h0 = add(c, toward, r - 0.03)
    out = [c[0] - EYE[0], 0.25, c[2] - EYE[2]]
    out = [x / math.hypot(*out) for x in out]
    up = [toward[0] * 0.3, 1.0, toward[2] * 0.3]
    return c, h0, out, up


def det3(m):
    return (
        m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
        - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    )


def fit_parabola(points):
    """Least squares y = c0 + c1 s + c2 s^2 over the points (s, y): the coefficients and the
    largest residual."""
    s = [sum(x**k for x, _ in points) for k in range(5)]
    y = [sum(v * x**k for x, v in points) for k in range(3)]
    m = [[s[0], s[1], s[2]], [s[1], s[2], s[3]], [s[2], s[3], s[4]]]
    d0 = det3(m)
    coef = [
        det3([[y[i] if j == k else m[i][j] for j in range(3)] for i in range(3)]) / d0
        for k in range(3)
    ]
    resid = max(abs(coef[0] + coef[1] * x + coef[2] * x * x - v) for x, v in points)
    return coef, resid


# the body's flight, sampled in the page every 30 ms from the release until it has landed
FLY_JS = """async (gid) => {
  const path = [], t0 = performance.now();
  const rel = window.__xr.body('group', gid);
  while (performance.now() - t0 < 8000) {
    const b = window.__xr.body('group', gid);
    path.push(b);
    if (!b.flying && path.length > 3) break;
    await new Promise((r) => setTimeout(r, 30));
  }
  return { rel, path };
}"""


def test_a_hand_throw_from_the_user_space_flies_a_parabola_into_the_far_region(xr_app):
    """A sphere held by the hand in the user space, swung out at ~3.5 m/s and let go: a THROW,
    whose sampled path is a parabola (y quadratic in the horizontal distance, no drag) and which
    lands past the shell distance (2 m from the eye) inside the far region (centred on the spheres
    outside the user space)."""
    page = enter(xr_app, NO_LAYERS)  # the throw is under test
    gid = OTHER_GID
    _, h0, out, up = throw_start(xr_app, gid)
    s0 = aim_pose(h0, add(h0, up))
    posed(page, None, s0)
    near_is(xr_app, gid, timeout=3000)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(250)
    h1 = add(h0, out, 0.35)
    stroke(page, s0, aim_pose(h1, add(h1, up)), 100)
    flown = page.evaluate(FLY_JS, gid)
    rel, path = flown["rel"], flown["path"]
    lines = page.evaluate("window.__xr.log(40)")
    assert any(f"release group {gid}" in ln and " throw" in ln for ln in lines), [
        ln for ln in lines if "release" in ln
    ]
    end = settled(xr_app, gid, timeout=12000)
    p0 = rel["pos"]
    flen = math.hypot(end[0] - p0[0], end[2] - p0[2])
    assert flen >= 1.2, ("a real throw goes far", flen)
    print(f"# hand throw: flight {flen:.2f} m, landing {math.dist(end, EYE):.2f} m from the eye")
    # the parabola: on the free part (constant horizontal speed) y is a quadratic of the
    # horizontal distance s
    speed = math.hypot(path[0]["v"][0], path[0]["v"][2])
    free = [q for q in path if q["flying"] and abs(math.hypot(q["v"][0], q["v"][2]) - speed) < 1e-3]
    assert len(free) >= 6, len(free)
    points = [(math.hypot(q["pos"][0] - p0[0], q["pos"][2] - p0[2]), q["pos"][1]) for q in free]
    coef, resid = fit_parabola(points)
    assert resid < 0.005, ("the sampled path is a parabola", resid, len(points))
    assert coef[2] < 0, ("it curves down", coef)
    region = page.evaluate("window.__xr.farRegion()")
    assert region is not None
    if not region["fallback"]:
        assert math.dist(end, region["c"]) <= region["R"] + 0.05, (end, region)
    assert math.dist(end, EYE) >= 2.0 - 0.05, end


# the throw and the peak speed of the body in the 0.2 s after the release, both on the page's own
# clock, so that no frame of the launch passes unread
LAUNCH_JS = """async ([gid, a, b]) => {
  const clock = window.__stepper();
  let peak = 0;
  const read = () => {
    const v = window.__xr.body('group', gid).v;
    peak = Math.max(peak, Math.hypot(v[0], v[1], v[2]));
  };
  try {
    for (let k = 1; k <= 6; k++) {
      const pose = a.map((x, i) => x + (b[i] - x) * k / 6);
      window.__xrmockPoses = [window.__xrmockPoses[0], pose];
      await clock.frame(100 / 6);
    }
    window.__xrmockFire(1, 'squeezeend');
    for (let t = 0; t <= 200; t += 15) {
      await clock.frame(t ? 15 : 0);
      read();
    }
  } finally {
    await clock.done();
  }
  return peak;
}"""


def hand_throw(app, force):
    """One throw outward at the given throw force: the peak launch speed."""
    page = enter(app, {**NO_LAYERS, "phys.throwForce": force})
    gid = OTHER_GID
    c = pulled_into_user_space(app, gid)
    rad = radius(page, gid)
    agents = agents_drawn(page, gid)
    # the hand on the glass where no agent is in reach: a near grab of the sphere
    u = max(DIRS, key=lambda v: min([math.dist(add(c, v, rad), q) for q in agents] or [9]))
    o = add(c, u, rad)
    s0 = aim_pose(o, c)
    posed(page, None, s0)
    app.until("(window.__xr.near().targets.right || {}).kind === 'group'", timeout=6000)
    fire(page, 1, "squeezestart")
    app.until("(window.__xr.near().grabs.right || {}).kind === 'group'", timeout=4000)
    page.wait_for_timeout(200)
    out = [c[0], 0, c[2] - 1.0]  # away from the user
    out = [x / math.hypot(*out) for x in out]
    to = aim_pose(add(o, out, 0.45), add(c, out, 0.45))
    peak = page.evaluate(LAUNCH_JS, [gid, s0, to])
    lines = [ln for ln in page.evaluate("window.__xr.log(200)") if " release group " in ln]
    assert lines, "\n".join(page.evaluate("window.__xr.log(30)")[-12:])
    m = re.search(r"at ([0-9.]+) m/s (\w+)", lines[-1])
    assert m and m.group(2) == "throw", lines[-1]
    # the release velocity is the grab point's (the hand's 4.5 m/s here), above the launch cap at
    # both forces (pathMax x throwForce), so the launch peaks themselves are compared; the
    # released speed must clear the cap
    assert float(m.group(1)) > 3.5, lines[-1]
    return peak


@pytest.fixture
def second_app(tmp_path, open_page):
    """Another server with its own home, so that nothing of one throw is in the next."""
    env = {"ORBERAD_HOME": str(plugins.home_with(ROOT, tmp_path / "orberad-home-2"))}
    with web.ServerProcess("--fixture", "--seed", "0", env=env) as running:
        page = open_page(
            running,
            "/x/xr/",
            viewport={"viewport": xrtime.XR_VIEWPORT},
            scheme="dark",
            env=env,
        )
        page.set_default_timeout(20_000)
        yield App(page, running)
        page.close()


def test_throw_force_scales_the_flight(xr_app, second_app):
    """Two identical hand throws (fast, outward) with phys.throwForce 1 and 2: the peak speed of
    the sphere in the 0.2 s after the release (its launch, before the brake at the far region) is
    ~2x."""
    slow = hand_throw(second_app, 1)
    second_app.page.close()  # two live sessions on the software renderer are too slow
    fast = hand_throw(xr_app, 2)
    assert slow > 0.2, slow
    assert 1.8 <= fast / slow <= 2.2, (slow, fast)


def turned_y(v, a):
    c, s = math.cos(a), math.sin(a)
    return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]


@pytest.mark.parametrize("yaw_deg", [0, 37])
def test_a_throw_lands_on_its_own_line(xr_app, yaw_deg):
    """A user-space sphere gripped at its glass (a lever arm of the sphere's radius), a straight
    4 m/s throw (margin over the 2.5 m/s throw threshold under a slow frame rate) outward with a
    6 rad/s wrist yaw in the last 100 ms, the user turned 0 or 37 degrees (the head yaw, then
    recenter): the landing's azimuth from the eye is the throw's within 2 degrees (adding
    omega x r of the wrist's turn would be ~30 degrees off) and the release log says the velocity
    came from the hand."""
    page = enter(xr_app, NO_LAYERS)  # the hand at a small sphere's glass may be near an agent
    hy = math.radians(yaw_deg)
    if yaw_deg:
        page.evaluate("y => { window.__xrmockHeadYaw = y; }", hy)
        frames_run(page, 3)
        page.wait_for_timeout(300)
        page.evaluate("window.__xr.ev({ t: 'recenter' })")
        xr_app.until(f"Math.abs(window.__xr.view().yaw - {hy}) < 0.02", timeout=4000)
    gid = OTHER_GID
    _, h0, out, up = throw_start(xr_app, gid)  # local
    # the controller in WORLD coordinates (the scene is turned by the home yaw)
    wh0, wout, wup = (turned_y(v, hy) for v in (h0, out, up))
    base_yaw = math.atan2(-wup[0], -wup[2])
    base_pitch = math.asin(wup[1] / math.hypot(*wup))
    posed(page, None, pose(*wh0, yaw=base_yaw, pitch=base_pitch))
    near_is(xr_app, gid)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(250)
    total, dt = 0.16, 0.011
    poses = []
    for k in range(int(total / dt) + 1):
        t = k * dt
        yaw = base_yaw + 6.0 * max(0.0, t - (total - 0.1))  # 6 rad/s in the last 100 ms
        poses.append(pose(*add(wh0, wout, 4.0 * t), yaw=yaw, pitch=base_pitch))
    played(page, poses, dt * 1000)
    end = settled(xr_app, gid, timeout=12000)
    rel = release_lines(page, gid, 60)
    assert rel and " throw" in rel[-1] and "from hand" in rel[-1], rel

    def azimuth(v):
        return math.degrees(math.atan2(v[0], v[2]))

    want = azimuth([out[0], 0, out[2]])
    got = azimuth([end[0] - EYE[0], 0, end[2] - EYE[2]])
    d = (got - want + 180) % 360 - 180
    assert abs(d) < 2.0, ("the landing azimuth differs by", d, want, got, end)
    assert math.dist([end[0], end[2]], [EYE[0], EYE[2]]) > 1.5, ("a real throw", end)


def test_alyx_toward_the_body_flick_pulls(xr_app):
    """In Alyx a flick straight back toward the body (horizontal, 2.7 m/s peak) is inside the pull
    arc (up .. toward you, 35 deg) and pulls a far sphere (`pull (arc)` in the log); the same move
    at 0.8 m/s is a nudge."""
    page = enter(xr_app)
    set_aim(page, "alyx")
    gid = OTHER_GID

    def flick(ms, length=0.4):
        c0 = place(page, gid)
        o0 = [0.2, 1.3, -0.3]
        s0 = aim_pose(o0, c0)
        posed(page, None, s0)
        cone_on(xr_app, gid)
        back = [-c0[0], 0, -c0[2]]  # the horizontal direction from the target to the head
        back = [x / math.hypot(*back) for x in back]
        end = add(o0, back, length)
        fire(page, 1, "squeezestart")
        xr_app.until("!!window.__xr.alyx().holds.right", timeout=3000)
        page.wait_for_timeout(250)
        stroke(page, s0, aim_pose(end, c0), ms)
        return page.evaluate("window.__xr.alyx().last.right")

    last = flick(900, 0.12)  # 0.13 m/s: a stalled-timer jump stays under the 1.8 m/s a pull needs
    assert last["release"] == "nudge", last
    settled(xr_app, gid)
    assert not page.evaluate("window.__xr.pulled()")
    last = flick(150)  # 2.7 m/s
    assert last["release"] == "pull", last
    xr_app.until(f"!!window.__xr.pulled()['{gid}']", timeout=3000)
    assert log_has(page, "alyx pull (arc)"), [
        ln for ln in page.evaluate("window.__xr.log(80)") if "alyx" in ln
    ]


def test_a_nudged_or_thrown_group_stays_where_its_motion_ends(xr_app):
    """A sideways nudge flick (Gravity) and a throw away (Ray drag) fly on with inertia and
    viscosity, come to rest, are saved there, and never drift back: 10 s later the sphere is
    within 1 cm of where it stopped."""
    page = enter(xr_app)
    page.evaluate("window.__xr.setAim('gravity')")
    g = group_of(model(page), OTHER_GID)
    o0 = [0.2, 1.3, -0.3]
    s0 = aim_pose(o0, g["pos"])
    posed(page, None, s0)
    cone_on(xr_app, OTHER_GID)
    # a quick sideways nudge: the hand moves 0.15 m right in 120 ms and lets go while moving
    o1 = [o0[0] + 0.15, o0[1], o0[2]]
    s1 = aim_pose(o1, [g["pos"][0] + 0.3, g["pos"][1], g["pos"][2]])
    grip_move(page, s0, s1, 120)
    last = page.evaluate("window.__xr.grav().last.right")
    assert last["release"] == "throw", last
    rest = settled(xr_app, OTHER_GID)
    assert rest[0] > g["pos"][0] + 0.1, (g["pos"], rest)  # on past where the hand let go
    pending_done(xr_app)
    coast(page, 10000)  # 10 s of simulation: no spring, no re-layout, no echo brings it back
    now = body(page, OTHER_GID)["pos"]
    assert math.dist(now, rest) < 0.01, (rest, now)
    saved = saved_layout(page)["groups"][OTHER_GID]
    assert math.dist(saved["pos"], rest) < 0.01, (saved, rest)
    # Ray mode: a fast drag away from the user, released while moving, flies further away and
    # stays there
    page.evaluate("window.__xr.setAim('ray')")
    other = group_of(model(page), GID)
    s1 = aim_pose(o0, other["pos"])
    posed(page, None, s1)
    away = [other["pos"][i] - o0[i] for i in range(3)]
    away = [x / math.hypot(*away) for x in away]
    o2 = [o0[0] + 0.12, o0[1] + 0.05, o0[2]]
    shift = [0.12, 0.05, 0]
    tgt = [other["pos"][i] + away[i] * 0.3 + shift[i] for i in range(3)]
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(150)
    assert page.evaluate("window.__xr.bodyDrags().right") is not None
    calm(page)
    stroke(page, s1, aim_pose(o2, tgt), 120)
    rest2 = settled(xr_app, GID)
    assert math.dist(rest2, other["pos"]) > 0.15, (other["pos"], rest2)
    coast(page, 5000)
    now2 = body(page, GID)["pos"]
    assert math.dist(now2, rest2) < 0.01, (rest2, now2)
