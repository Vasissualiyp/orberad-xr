"""Spheres in the hands: where to put a hand on the glass or aim a ray at a sphere, the body the
page's physics gives it, and the saved layout. On the live session of livekit.py."""

import json
import math

from e2e import xrtime
from e2e.livekit import add, calm, fire, hands, live, norm, still, sub, tune
from e2e.roomkit import aim_pose, pose, qrot
from e2e.xrapp import body, drawn

# the group of the fixture agent the tests take (xrapp.IDLE): it stands at eye level and no project
# crystal is at its centre, so it is also the far sphere where a ray goes to the middle of one
GID = "g-docs"
EYE = [0, 1.6, 0]
# the hand-position tests keep the world without these: agents at the controller tip, agents
# spread over the whole glass and the layers that turn on their own
NO_LAYERS = {"tip.on": 0, "layout.shell3d": 0, "amb.on": 0}
# directions from a sphere's centre in which a hand can be put on its glass
SPOTS = (
    (1, 0, 0),
    (-1, 0, 0),
    (0, 1, 0),
    (0, -1, 0),
    (0, 0, 1),
    (0.7, 0.7, 0),
    (-0.7, 0.7, 0),
    (0.6, 0, 0.8),
    (-0.6, 0, 0.8),
)
DIRS = tuple(
    norm(v)
    for v in (
        (1, 0, 0),
        (-1, 0, 0),
        (0, 1, 0),
        (0, -1, 0),
        (0, 0, 1),
        (1, 1, 0),
        (-1, 1, 0),
        (1, -1, 0),
        (-1, -1, 0),
        (1, 0, 1),
        (-1, 0, 1),
        (0, 1, 1),
        (0, -1, 1),
    )
)


def enter(app, tuning=None, menu=False, **kwargs):
    """The live session, with `tuning` saved first; the menu out of the way unless `menu`."""
    if tuning:
        tune(app, tuning)
    page = live(app, menu=menu, **kwargs)
    page.evaluate(CLOCK_JS)
    return page


def posed(page, left=None, right=None):
    """Put the controllers there and wait until the frame loop is steady again: what a hand first
    points at is first drawn then, and on the software renderer that can stall for a second, in
    which a press and what follows it would fall into one frame."""
    hands(page, left, right)
    page.wait_for_timeout(300)
    calm(page)


def model(page):
    return page.evaluate("window.__xr.model()")


def group_of(m, gid):
    return next(g for g in m["groups"] if g["id"] == gid)


def body_of(gid):
    """The JS expression of a group's body."""
    return f"window.__xr.body('group', {json.dumps(gid)})"


def place(page, gid):
    return body(page, gid)["pos"]


def radius(page, gid):
    b = body(page, gid)
    return b["r"] * b["s"]


def settled(app, gid, timeout=8000):
    """Not held and slower than 5 mm/s: where the sphere is then."""
    app.until(
        f"(() => {{ const b = {body_of(gid)};"
        " return !!b && !b.held && Math.hypot(...b.v) < 0.005; })()",
        timeout=timeout,
    )
    return place(app.page, gid)


def pulled_into_user_space(app, gid):
    """Pull a group's sphere to the hand's reach and wait until it is still (it overshoots and
    swings back before it stays): where it is then."""
    app.page.evaluate("g => window.__xr.pull('group', g)", gid)
    app.until(f"window.__xr.userSpace({json.dumps(gid)})", timeout=10000)
    still(app, gid)
    return settled(app, gid)


def saved_layout(page):
    """The layout as the server has it."""
    return page.evaluate("fetch('/api/x/xr/').then(r => r.json()).then(d => d.layout)")


def pending_done(app, timeout=4000):
    app.until("window.__xr.pending() === 0", timeout=timeout)


def saved_group(page, gid, ready=lambda g: True, timeout=4000, kinds=("groups",)):
    """A group's place as the server has it, once `ready` accepts it: pending() counts the changes
    not yet sent, so the last one may still be on its way. After `timeout` whatever is there."""
    g = None
    for _ in range(timeout // 100):
        layout = saved_layout(page)
        g = next(filter(None, ((layout.get(k) or {}).get(gid) for k in kinds)), None)
        if g is not None and ready(g):
            break
        page.wait_for_timeout(100)
    return g


def is_layout_save(request):
    return request.method == "POST" and "/api/x/xr/layouts/" in request.url


def coast(page, ms, real=300):
    """Let the page's physics run `ms` on the mock's warped clock, then `real` ms of real time so
    that timers and the server's echoes get their turn."""
    if page.evaluate("typeof window.__xrmockWarp === 'function'"):
        xrtime.coast(page, ms)
    else:
        page.wait_for_timeout(ms)
    page.wait_for_timeout(real)


# ---- where the hands go


def shell_spot(m, g, k=1.0, xy=False):
    """The point on the sphere's glass (times `k`) that is farthest from every agent's home."""

    def gap(q):
        return min([math.dist(a["pos"], q) for a in m["agents"]] or [9])

    # `xy`: a spot in the view plane (a turn about the view axis is not degenerate there)
    dirs = [d for d in SPOTS if d[2] == 0] if xy else SPOTS
    return max((add(g["pos"], d, g["r"] * k) for d in dirs), key=gap)


def opposite(c, p):
    return [2 * c[i] - p[i] for i in range(3)]


def agents_drawn(page, gid=None):
    agents = model(page)["agents"]
    return [drawn(page, "agent", a["id"]) for a in agents if gid in (None, a["gid"])]


def free_dirs(page, c, rad, n, gid=None):
    """The `n` directions whose glass point keeps the most distance from every drawn agent."""
    agents = agents_drawn(page, gid)

    def gap(v):
        return min([math.dist(add(c, v, rad), q) for q in agents] or [9])

    return sorted(DIRS, key=gap, reverse=True)[:n]


def yaw_pitch(o, t):
    d = norm(sub(t, o))
    return math.atan2(-d[0], -d[2]), math.asin(max(-1.0, min(1.0, d[1])))


def _times(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3)] for i in range(3)]


def pose_rpy(o, yaw, pitch, roll=0.0):
    """A column-major 4x4 at `o`: R = Ry(yaw) Rx(pitch) Rz(roll), the roll about the pointing
    axis."""
    cy, sy, cp, sp = math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch)
    cr, sr = math.cos(roll), math.sin(roll)
    r = _times(
        _times([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], [[1, 0, 0], [0, cp, -sp], [0, sp, cp]]),
        [[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]],
    )
    columns = [[r[0][i], r[1][i], r[2][i], 0] for i in range(3)]
    return [*columns[0], *columns[1], *columns[2], o[0], o[1], o[2], 1]


def rel_of(grab, pos):
    """`pos` in the frame of the pose `grab` = {pos, rot}: the constant of a rigid grab."""
    q = grab["rot"]
    return qrot([-q[0], -q[1], -q[2], q[3]], sub(pos, grab["pos"]))


def hand_up(p):
    """A hand pose at `p` whose ray points up and away: no panel on the ray takes the grip."""
    return pose(*p, pitch=1.0)


def two_hands_on(app, gid, k_spot=None):
    """Both hands on opposite sides of the sphere's glass, both grips, until the pinch: the
    centre and the two hand spots."""
    page = app.page
    m = model(page)
    g = group_of(m, gid)
    c = g["pos"]
    left = shell_spot(m, k_spot or g)
    right = opposite(c, left)
    hands(page, pose(*left), pose(*right))
    both_targets(app)
    fire(page, 0, "squeezestart")
    fire(page, 1, "squeezestart")
    app.until("!!window.__xr.near().pinch", timeout=3000)
    return c, left, right


def both_targets(app, timeout=4000):
    app.until(
        "(() => { const n = window.__xr.near(); return !!(n.targets.left && n.targets.right); })()",
        timeout=timeout,
    )


def near_is(app, ref, timeout=4000, hand="right"):
    app.until(
        f"(window.__xr.near().targets.{hand} || {{}}).id === {json.dumps(ref)}", timeout=timeout
    )


def cone_on(app, gid, timeout=3000):
    """The right hand's cone (Gravity, Alyx) is on the sphere."""
    app.until(
        "(() => { const t = window.__xr.grav().targets.right;"
        f" return !!t && t.id === {json.dumps(gid)}; }})()",
        timeout=timeout,
    )


def hover_group(app, gid, timeout=6000):
    app.until(
        "(window.__xr.hover().right || {}).kind === 'group'"
        f" && window.__xr.hover().right.id === {json.dumps(gid)}",
        timeout=timeout,
    )


def two_move(page, a, b, ms):
    """Both controllers from where they are to the poses at `a` and `b`."""
    page.evaluate(
        "([a, b, ms]) => Promise.all([window.__xrmockMove(0, window.__xrmockPoses[0], a, ms),"
        " window.__xrmockMove(1, window.__xrmockPoses[1], b, ms)])",
        [pose(*a), pose(*b), ms],
    )


# A clock of the page's own: each `frame(ms)` moves Date.now and performance.now on by `ms` and runs
# one frame of the session, so that a hand's speed is the written one however slowly the machine
# draws, and what is sampled is sampled frame by frame. `done()` hands the real clock back, never
# backwards.
CLOCK_JS = """() => {
  window.__stepper = () => {
    const date = Date.now, perf = performance.now;
    const d0 = Date.now(), p0 = performance.now();
    let t = 0;
    Date.now = () => d0 + t;
    performance.now = () => p0 + t;
    return {
      now: () => t,
      frame: async (ms) => {
        t += ms;
        const live = (window.__xrmockSessions || []).filter((s) => s.runNow);
        live[live.length - 1].runNow();
        await new Promise((r) => setTimeout(r, 0));
      },
      done: async () => {
        Date.now = date;
        performance.now = perf;
        const behind = p0 + t - performance.now();
        if (behind > 0) await window.__xrmockWarp(behind, behind);
      },
    };
  };
}"""
# poses of one hand, one per frame, then the release with the frame after the last pose
STROKE_JS = """async ([hand, poses, ms, release]) => {
  const clock = window.__stepper();
  try {
    for (const pose of poses) {
      const ps = (window.__xrmockPoses || [null, null]).slice();
      ps[hand] = pose;
      window.__xrmockPoses = ps;
      await clock.frame(ms);
    }
    if (release) {
      window.__xrmockFire(hand, release);
      await clock.frame(ms);
    }
  } finally {
    await clock.done();
  }
}"""


def played(page, poses, ms, release="squeezeend", hand=1):
    page.evaluate(STROKE_JS, [hand, poses, ms, release])


def stroke(page, a, b, ms, release="squeezeend", hand=1):
    """The hand from pose `a` to pose `b` in `ms` of the page's clock, then `release`."""
    n = max(1, round(ms / 16))
    poses = [[x + (y - x) * k / n for x, y in zip(a, b, strict=True)] for k in range(1, n + 1)]
    played(page, poses, ms / n, release, hand)


def grip_move(page, a, b, ms, hand=1, pause=150):
    """Grip, carry the hand from pose `a` to pose `b`, let go while it is there."""
    fire(page, hand, "squeezestart")
    page.wait_for_timeout(pause)
    stroke(page, a, b, ms, hand=hand)


def drags(page):
    return page.evaluate("window.__xr.drags()")["drag"]


def trigger_hold(page, gid, ms=700):
    """The right trigger held on a sphere until it is a drag of it."""
    fire(page, 1, "selectstart")
    page.wait_for_timeout(ms)
    assert (drags(page).get("right") or {}).get("kind") == "group", drags(page)


def aim_at_group(app, gid, origin):
    """The right ray from `origin` on a far sphere's centre, until the hover is on it."""
    c = place(app.page, gid)
    hands(app.page, None, aim_pose(origin, c))
    hover_group(app, gid)
    return c


def toward_head(o, up=0.0):
    return norm([-o[0], 1.6 - o[1] + up, -o[2]])
