"""A project's crystal and the agents next to it in the user space: the grip moves the crystal or
an agent and it stays where dropped, a dragged agent pushes its neighbours aside, a carried one is
drawn as itself, and a trigger on the crystal folds the project."""

import math

import pytest

from e2e.crystalkit import (
    MEMBERS,
    PID,
    crystal_scene,
    grip_grab,
    project_of,
    ray_on_project,
)
from e2e.livekit import add, click, fire, hands, log_has, move, norm, shifted, sub
from e2e.roomkit import aim_pose
from e2e.spherekit import GID, saved_group
from e2e.xrapp import IDLE, body, drawn

pytestmark = pytest.mark.e2e

# samples of a member's displacement, the running animation and whether it is in the model, every
# 16 ms; with `fire` a trigger click starts it
SAMPLE_JS = """async ([ms, member, fire]) => {
  const out = [], t0 = performance.now();
  const sleep = (n) => new Promise((r) => setTimeout(r, n));
  if (fire) {
    window.__xrmockFire(1, 'selectstart');
    await sleep(60);
    window.__xrmockFire(1, 'selectend');
  }
  while (performance.now() - t0 < ms) {
    await sleep(16);
    out.push({ t: Math.round(performance.now() - t0), d: window.__xr.disp('agent', member),
      a: window.__xr.foldAnim(), in: window.__xr.model().agents.some((x) => x.id === member) });
  }
  return out;
}"""
# carry the gripped hand slowly from `a` to `b`, sample where the neighbour B is while the ghost
# is in contact and while it rests beyond B, let go, and sample until B is still again. On the
# page's clock, a frame every 16 ms of it: a stalled frame would make the hand appear to jump, and
# a jump holds the drag where it is
BOUNCE_JS = """async ([a, b, B]) => {
  const clock = window.__stepper();
  const rec = [];
  const snap = (ph) => rec.push({ ph, t: clock.now(),
    d: window.__xr.disp('agent', B), at: window.__xr.drawnAt('agent', B),
    keys: window.__xr.spring().keys.length });
  const mag = (d) => Math.hypot(d[0], d[1], d[2]);
  let peak = null, u0 = 0;
  try {
    for (let t = 16; t <= 1200 + 16; t += 16) {
      const k = Math.min(1, t / 1200), ps = (window.__xrmockPoses || [null, null]).slice();
      ps[1] = a.map((v, j) => v + (b[j] - v) * k);
      window.__xrmockPoses = ps;
      await clock.frame(16);
      snap('drag');
      const d = rec[rec.length - 1].d;
      if (!peak || mag(d) > mag(peak)) peak = d;
    }
    // the ghost rests beyond B: B swings free (until it has crossed its place, or 6 s)
    const th = clock.now();
    while (clock.now() - th < 6000) {
      await clock.frame(16);
      snap('hold');
      const d = rec[rec.length - 1].d;
      if (peak && d[0] * peak[0] + d[1] * peak[1] + d[2] * peak[2] < 0 && mag(d) > 1e-3) break;
    }
    u0 = window.__xr.paints().updates;
    window.__xrmockFire(1, 'squeezeend');
    const td = clock.now();
    while (clock.now() - td < 6000) {
      await clock.frame(16);
      snap('drop');
      if (mag(rec[rec.length - 1].d) < 1e-3 && clock.now() - td > 600) break;
    }
  } finally {
    await clock.done();
  }
  return { rec, u0, u1: window.__xr.paints().updates };
}"""


def agents_of(page):
    return page.evaluate("window.__xr.model().agents")


def group_agents(page):
    return [a["id"] for a in agents_of(page) if a["gid"] == GID]


def saved_offsets(page, ref):
    return page.evaluate("r => window.__xr.layout().agents[r] || null", ref)


def test_a_project_head_moves_inside_its_group_and_stays(xr_app):
    """The grip on a crystal (a near grab) moves it; dropped inside its own group it stays where
    dropped (the layout keeps it), the ring members move by the same delta; a trigger held on a
    crystal is the precise ray drag; a quick trigger folds it."""
    page, _ = crystal_scene(xr_app)
    at = drawn(page, "project", PID)
    # a pulled sphere is drawn small (x ~0.5): the ring members sit ~6 cm to the crystal's sides
    # and the item nearest the tip wins, so the hand stands 4.5 cm from the crystal, nearer than
    # any agent's surface
    start = grip_grab(xr_app, "project", PID, at, 0.045)
    at = drawn(page, "project", PID)  # where it is at the press
    ring = {r: drawn(page, "agent", r) for r in MEMBERS}
    # the members are on every side of the head: the drop spot is the free one
    others = [drawn(page, "agent", a["id"]) for a in agents_of(page)]
    axes = ([1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1])
    ball = body(page, GID)
    inside = ball["r"] * ball["s"]  # and it lies inside its own sphere
    steps = [[0.15 * u[0], 0.15 * u[1], 0.15 * u[2]] for u in axes]
    step = max(
        (v for v in steps if math.dist(add(at, v), ball["pos"]) < inside),
        key=lambda v: min(math.dist(add(at, v), o) for o in others),
    )
    move(page, 1, start, shifted(start, step), 250)
    page.wait_for_timeout(100)
    to = page.evaluate("window.__xr.near().grabs.right.to")  # where the hand holds the crystal
    assert math.dist(to, add(at, step)) < 0.01, (to, at)
    fire(page, 1, "squeezeend")
    xr_app.until(f"!!(window.__xr.layout().projects || {{}})['{PID}']", timeout=4000)
    xr_app.until("window.__xr.pending() === 0", timeout=6000)
    page.wait_for_timeout(500)
    now = drawn(page, "project", PID)
    assert math.dist(now, to) < 0.02, ("stays where it was dropped", now, to)
    for r, was in ring.items():
        after = drawn(page, "agent", r)
        # the ring went with its crystal: the members are a cap around the head (re-spread when
        # the head moves) and keep their distance to it
        assert abs(math.dist(after, to) - math.dist(was, at)) < 0.05
        along = sum((after[i] - was[i]) * step[i] for i in range(3)) / 0.15
        assert along > 0.03, ("the ring member followed", r, was, after)
    xr_app.until("window.__xr.pending() === 0", timeout=4000)
    assert saved_group(page, PID, kinds=("projects",))["gid"] == GID
    # the trigger held on the crystal from afar: the precise ray drag
    at2 = drawn(page, "project", PID)
    start2 = ray_on_project(xr_app, PID, at2)
    fire(page, 1, "selectstart")
    page.wait_for_timeout(500)
    drag = page.evaluate("window.__xr.drags()")["drag"]
    assert (drag.get("right") or {}).get("kind") == "project", drag
    up = [0.0, 0.12, 0.0]
    move(page, 1, start2, shifted(start2, up), 250)
    page.wait_for_timeout(100)
    fire(page, 1, "selectend")
    xr_app.until(
        f"Math.abs(window.__xr.drawnAt('project', '{PID}')[1] - {at2[1] + up[1]}) < 0.03",
        timeout=4000,
    )
    # a quick trigger folds it
    ray_on_project(xr_app, PID, drawn(page, "project", PID))
    click(page, 1, 80)
    xr_app.until(
        f"window.__xr.model().projects.some(q => q.id === '{PID}' && q.collapsed)", timeout=6000
    )


def test_a_carried_agent_is_drawn_as_its_own_object(xr_app_full):
    """While an agent is carried it is drawn as itself (a ghost that exists, the carried list names
    it) and the real one is hidden: the original spot shows no orb; after the drop nothing is
    carried."""
    xr_app = xr_app_full
    page, _ = crystal_scene(xr_app, project=False)
    at = drawn(page, "agent", IDLE)
    points = [
        [at[0] + dx, at[1] + dy, at[2]]
        for dx in (-0.015, 0.0, 0.015)
        for dy in (-0.015, 0.0, 0.015)
    ]
    spots = page.evaluate("ps => ps.map(q => window.__xr.screenOfPoint(q))", points)
    xy = [[s["x"], s["y"]] for s in spots]
    before = page.evaluate("q => window.__xr.readPixels(q)", xy)
    start = grip_grab(xr_app, "agent", IDLE, at, 0.1)
    move(page, 1, start, shifted(start, [0.2, 0.1, 0.0]), 250)
    page.wait_for_timeout(150)
    assert page.evaluate("window.__xr.ghost('right')") is not None, "the ghost exists"
    assert [x["id"] for x in page.evaluate("window.__xr.carried()")] == [IDLE]
    during = page.evaluate("q => window.__xr.readPixels(q)", xy)
    change = sum(
        abs(x - y)
        for u, v in zip(before, during, strict=True)
        for x, y in zip(u[:3], v[:3], strict=True)
    )
    assert change > 60, ("the original orb is hidden", before, during)
    fire(page, 1, "squeezeend")
    xr_app.until("window.__xr.carried().length === 0", timeout=3000)
    assert page.evaluate("window.__xr.ghost('right')") is None


def test_an_agent_dropped_next_to_a_crystal_stays_there(xr_app):
    """An agent dropped 7 cm from a crystal joins its project and stays where it was dropped (it
    used to snap to the member ring, at least 13 cm out)."""
    page, _ = crystal_scene(xr_app)
    crystal = drawn(page, "project", PID)
    at = drawn(page, "agent", IDLE)
    # in front of it: away from the ring members at its sides and from IDLE below
    spot = [crystal[0], crystal[1], crystal[2] + 0.07]
    start = grip_grab(xr_app, "agent", IDLE, at, 0.1)
    move(page, 1, start, shifted(start, sub(spot, at)), 300)
    page.wait_for_timeout(100)
    fire(page, 1, "squeezeend")
    xr_app.until(
        f"window.__xr.model().agents.some(x => x.id === '{IDLE}' && x.pid === '{PID}')",
        timeout=8000,
    )
    xr_app.until(f"!!((window.__xr.layout().agents || {{}})['{IDLE}'])", timeout=4000)
    page.wait_for_timeout(500)
    now = drawn(page, "agent", IDLE)
    assert math.dist(now, spot) < 0.02, (now, spot)
    assert IDLE in project_of(page)["members"]


def relax_drop(app, tuning=None):
    """IDLE gripped, carried onto another agent of its group (one at least 7 cm away) and let go:
    (page, the drop spot, IDLE drawn, the other drawn before and a second later, its layout offset
    before and after, its ref)."""
    page, _ = crystal_scene(app, tuning, project=False)
    at = drawn(page, "agent", IDLE)
    others = [r for r in group_agents(page) if r != IDLE]
    target = next(r for r in others if math.dist(drawn(page, "agent", r), at) >= 0.07)
    before = drawn(page, "agent", target)
    offset0 = saved_offsets(page, target)
    start = grip_grab(app, "agent", IDLE, at, 0.1)
    spot = [before[0] + 0.01, before[1], before[2]]
    move(page, 1, start, shifted(start, sub(spot, at)), 300)
    page.wait_for_timeout(100)
    fire(page, 1, "squeezeend")
    app.until(f"!!((window.__xr.layout().agents || {{}})['{IDLE}'])", timeout=4000)
    page.wait_for_timeout(1200)
    offset1 = saved_offsets(page, target)
    now, moved = drawn(page, "agent", IDLE), drawn(page, "agent", target)
    return page, spot, now, before, moved, offset0, offset1, target


def test_a_drop_onto_another_agent_pushes_the_other_one_away(xr_app):
    """Agent A dropped onto agent B: A stays, B slides away to at least the touching distance
    within a second, and both offsets are saved."""
    page, spot, a1, b0, b1, lay0, lay1, _target = relax_drop(xr_app)
    assert math.dist(a1, spot) < 0.01, (a1, spot)
    radius = next(a for a in agents_of(page) if a["id"] == IDLE)["r"]
    scale = body(page, GID)["s"]  # the pulled sphere is drawn smaller: so is the touching distance
    assert math.dist(a1, b1) >= 2 * radius * scale - 0.003, (a1, b1, radius, scale)
    assert math.dist(b1, b0) > 0.03
    assert lay1 and lay1 != lay0, ("the other agent's offset is saved", lay0, lay1)
    assert log_has(page, "relax " + GID + " moved")


def test_with_relax_off_a_drop_onto_another_agent_moves_nothing_else(xr_app):
    """With relax.on 0 (Tuning) the same drop writes no offset for the other agent."""
    page, spot, a1, _b0, _b1, lay0, lay1, _target = relax_drop(xr_app, {"relax.on": 0})
    assert page.evaluate("window.__xr.tunedTable('relax.on')") == 0
    assert math.dist(a1, spot) < 0.01
    assert lay1 == lay0, ("relax.on 0: no offset is written for the other agent", lay0, lay1)
    assert not log_has(page, "relax " + GID + " moved")


def test_dragging_an_agent_pushes_neighbours_and_they_bounce_back(xr_app):
    """The ghost of a carried agent pushes the others of its group out of the way (their
    displacement grows) and when it has passed they overshoot; the drop writes the relaxation once,
    the displacement dies away and no drawn step is a jump."""
    page, _ = crystal_scene(xr_app, project=False)
    refs = group_agents(page)
    pos = {r: drawn(page, "agent", r) for r in refs}
    first = refs[0]
    second = min((r for r in refs if r != first), key=lambda r: math.dist(pos[r], pos[first]))
    u = norm(sub(pos[second], pos[first]))
    # through B and 20 cm beyond it (out of its reach)
    step = add(sub(pos[second], pos[first]), u, 0.2)
    start = grip_grab(xr_app, "agent", first, pos[first], 0.1)
    out = page.evaluate(BOUNCE_JS, [start, shifted(start, step), second])
    rec = out["rec"]

    def size(x):
        return math.hypot(*x["d"][:3])

    drag = [x for x in rec if x["ph"] in ("drag", "hold")]
    peak = max(drag, key=size)
    assert size(peak) > 0.01, ("the neighbour is pushed", size(peak))
    after = drag[drag.index(peak) + 1 :]
    assert any(
        sum(x["d"][i] * peak["d"][i] for i in range(3)) < 0 and size(x) > 1e-3 for x in after
    ), (
        "and it bounces back past its place",
        [(x["t"], round(size(x), 4)) for x in drag[::6]],
    )
    assert out["u1"] - out["u0"] <= 3, ("the drop is one write, not three timed steps", out)
    tail = [x for x in rec if x["ph"] == "drop"]
    assert size(tail[-1]) < 2e-3, ("the displacement dies away after the drop", size(tail[-1]))
    # smooth: no step above 3 cm between two frames that are not far apart (a stalled frame moves
    # it by its gap)
    steps = [
        math.dist(rec[i]["at"], rec[i + 1]["at"])
        for i in range(len(rec) - 1)
        if rec[i + 1]["t"] - rec[i]["t"] <= 120
    ]
    assert max(steps or [0]) < 0.03, ("no jump", max(steps or [0]))
    xr_app.until("window.__xr.spring().keys.length === 0", timeout=4000)


def test_a_project_folds_in_half_a_second_and_unfolds_from_its_head(xr_app):
    """A trigger on a crystal folds it at once: the members fly to the head in ~450 ms (the
    displacement, then the override removes them); the next click unfolds: they start at the head
    and reach their places in the same time."""
    page, _ = crystal_scene(xr_app)
    member = MEMBERS[0]
    local = "([k, r]) => window.__xr.itemLocal(k, r).pos"
    head = page.evaluate(local, ["project", PID])
    there = page.evaluate(local, ["agent", member])
    to_head = sub(head, there)
    crystal = next(
        c for c in page.evaluate("window.__xr.cands()") if c["kind"] == "project" and c["id"] == PID
    )
    at = crystal["pos"]
    hands(page, None, aim_pose(at, [at[0], at[1] + 1, at[2]]))  # the tip on the crystal
    tip = f"(window.__xr.tip('right') || {{}}).id === '{PID}'"
    xr_app.until(tip, timeout=4000)
    s = page.evaluate(SAMPLE_JS, [1500, member, True])
    moving = [x for x in s if x["d"] and math.hypot(*x["d"][:3]) > 1e-3]
    assert moving and moving[0]["t"] <= 400, ("the members move toward the head at once", s[:6])
    assert sum(moving[0]["d"][i] * to_head[i] for i in range(3)) > 0
    assert max(x["d"][3] for x in moving) > 0.05
    assert any(x["a"] for x in s), "an animation ran"
    gone = [x for x in s if not x["in"]]
    assert gone and gone[0]["t"] <= 60 + 450 + 600, ("the members are gone when it ends", gone[:1])
    assert page.evaluate("window.__xr.foldAnim()") is None
    assert project_of(page)["collapsed"] is True
    # unfold
    xr_app.until(tip, timeout=4000)
    u = page.evaluate(SAMPLE_JS, [1500, member, True])
    start = next(x for x in u if x["in"] and x["d"] and math.hypot(*x["d"][:3]) > 1e-4)
    assert math.hypot(*start["d"][:3]) > 0.5 * math.hypot(*to_head), (
        "the members start at the head",
        start,
        to_head,
    )
    assert project_of(page)["collapsed"] is False
    last = u[-1]
    assert last["a"] is None and math.hypot(*last["d"][:3]) < 1e-3, ("and reach their places", last)
