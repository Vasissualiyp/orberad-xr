"""What the trigger and the grip carry: the trigger never moves an agent and carries a sphere in the
user space rigidly; a grip takes what the hand touches, holds it still in its own frame and lets it
go by the same rules; a flick on an agent drags it and pulls nothing."""

import math

import pytest

from e2e.livekit import (
    OTHER_GID,
    add,
    fire,
    focus_group_of,
    hands,
    log_has,
    move,
    near_pose,
    norm,
    ray_agent,
    set_aim,
)
from e2e.roomkit import aim_pose, pose
from e2e.spherekit import (
    GID,
    NO_LAYERS,
    body_of,
    drags,
    enter,
    free_dirs,
    group_of,
    is_layout_save,
    model,
    near_is,
    place,
    pose_rpy,
    posed,
    pulled_into_user_space,
    radius,
    rel_of,
    settled,
    shell_spot,
    stroke,
    yaw_pitch,
)
from e2e.xrapp import IDLE, body, chat_panel, drawn, gid_of

pytestmark = pytest.mark.e2e

ORIGIN = [0.1, 1.3, -0.2]
AIMS = ("ray", "gravity", "alyx")
CHAT = f"window.__xr.panels().some(x => x.kind === 'chat' && x.agent === '{IDLE}')"
NEWGROUP = "window.__xr.panels().some(x => x.kind === 'newgroup')"


def drawn_agent(page):
    return drawn(page, "agent", IDLE)


def close_chat(app):
    cid = chat_panel(app, IDLE)["id"]
    app.page.evaluate("id => window.__xr.press(id, 'close')", cid)
    app.until("!" + CHAT, timeout=4000)


def test_a_flick_on_an_agent_in_the_user_space_is_a_plain_grip_drag_never_a_pull(xr_app):
    """An agent is a target only in the user space, where the grip drags it and no flick is
    classified: a flick toward the body carries the agent's ghost, nothing is pulled."""
    page = enter(xr_app, menu=True)
    o0 = [0.2, 1.3, -0.3]
    at = focus_group_of(xr_app, IDLE, o0)
    start = near_pose(at, o0)  # within the agent's grab padding
    o0 = [start[12], start[13], start[14]]
    posed(page, None, start)
    near_is(xr_app, IDLE, timeout=3000)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(120)
    toward = norm([0 - o0[0], 1.6 - o0[1], 0 - o0[2]])
    move(page, 1, start, aim_pose(add(o0, toward, 0.32), at), 120)
    page.wait_for_timeout(600)
    assert not page.evaluate(f"!!window.__xr.pulled()['{IDLE}']"), "no pull"
    grab = page.evaluate("window.__xr.near().grabs.right") or {}
    assert grab.get("kind") == "agent", page.evaluate("window.__xr.near()")
    page.evaluate("window.__xr.ev({ t: 'cancel', hand: 'right' })")
    fire(page, 1, "squeezeend")


def test_near_grab_takes_what_the_hand_touches_drops_by_the_same_rules_and_throws(xr_app):
    page = enter(xr_app, menu=True)
    m = model(page)
    other = group_of(m, OTHER_GID)
    # an agent is the hand's only when its group is in the user space
    at = pose(*focus_group_of(xr_app, IDLE, [0.1, 1.3, -0.2]))
    posed(page, None, at)
    near_is(xr_app, IDLE)
    assert page.evaluate("window.__xr.near().beamHidden[1]") is True  # no ray while it touches
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.near().grabs.right")
    # low in the sphere: its middle holds a project crystal, and a drop on one joins the project
    low = [other["pos"][0], other["pos"][1] - 0.65 * other["r"], other["pos"][2]]
    move(page, 1, at, pose(*low), 250)
    page.wait_for_timeout(350)
    to = page.evaluate("window.__xr.near().grabs.right.to")
    assert math.dist(to, low) < 0.05, (to, low)  # the ghost follows the hand

    def is_group_write(request):
        return request.method == "POST" and request.url.split("?")[0].endswith("/api/groups")

    with page.expect_request(is_group_write) as sent:
        fire(page, 1, "squeezeend")
    op = sent.value.post_data_json
    assert op.get("op") == "set" and op.get("ids") == [IDLE] and op.get("group") == OTHER_GID, op
    # a sphere taken by its glass moves with the hand and keeps the hand's velocity when let go
    m = model(page)
    # a group still at its place (GID was pulled into the user space above)
    g = next(
        (x for x in m["groups"] if x["id"] not in (GID, OTHER_GID) and x.get("r", 0) > 0.15), None
    ) or group_of(m, OTHER_GID)
    gid = g["id"]
    spot = shell_spot(m, g)
    posed(page, None, pose(*spot))
    near_is(xr_app, gid)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(100)
    end = [spot[0] + 0.35, spot[1], spot[2]]
    with page.expect_request(is_layout_save, timeout=4000) as sent:
        stroke(page, pose(*spot), pose(*end), 110)
        v = body(page, gid)["v"]
    saved = sent.value.post_data_json["groups"][gid]
    assert saved["pos"][0] > g["pos"][0] + 0.2, (g["pos"], saved)
    assert math.hypot(*v) > 0.3, v  # thrown: it keeps moving into the viscous physics
    xr_app.until(f"Math.hypot(...{body_of(gid)}.v) < 0.05", timeout=12000)  # and slows down


def test_the_trigger_held_on_an_agent_never_moves_it_and_the_grip_does(xr_app):
    """In the user space the trigger held 1 s on an agent with a slight drift drags nothing, the
    agent does not move, its chat opens on the release (the ray is still on it); the grip on the
    same agent drags it."""
    page = enter(xr_app)
    o = ORIGIN
    focus_group_of(xr_app, IDLE, o)
    for mode in AIMS:
        set_aim(page, mode)
        a = drawn_agent(page)
        posed(page, None, aim_pose(o, a))
        assert ray_agent(page) == IDLE, mode
        fire(page, 1, "selectstart")
        for k in range(10):
            hands(page, None, aim_pose(o, [a[0] + 0.002 * k, a[1], a[2]]))
            page.wait_for_timeout(100)
            assert not drags(page), mode
        fire(page, 1, "selectend")
        xr_app.until(CHAT, timeout=4000)
        assert page.evaluate("window.__xr.ghost('right')") is None
        assert not page.evaluate(NEWGROUP), "nothing was carried"
        close_chat(xr_app)
        a = drawn_agent(page)
        s0 = near_pose(a, o)  # the grip takes the agent from within its padding
        hands(page, None, s0)
        near_is(xr_app, IDLE, timeout=3000)
        fire(page, 1, "squeezestart")
        xr_app.until("(window.__xr.near().grabs.right || {}).kind === 'agent'", timeout=3000)
        aside = aim_pose([a[0] + 0.15, a[1], a[2] + 0.08], [a[0] + 0.15, a[1], a[2]])
        move(page, 1, s0, aside, 200)
        page.wait_for_timeout(300)
        assert page.evaluate("window.__xr.ghost('right')") is not None, "the grip carries it"
        # carried back and let go where it was: no move, no new group (a hand grab is not ended by
        # a cancel)
        hands(page, None, s0)
        page.wait_for_timeout(300)
        fire(page, 1, "squeezeend")
        page.wait_for_timeout(300)
        assert not page.evaluate(NEWGROUP)


def rel_to_group(page):
    """The agent's drawn place relative to its sphere's centre (a pulled sphere may still drift:
    the agent must not move inside it). The agents' layer trails a drifting glass by a few mm; that
    lag is not the agent moving inside its sphere."""
    a = drawn_agent(page)
    gid = gid_of(page, IDLE)
    c = place(page, gid)
    lag = (page.evaluate("g => window.__xr.lag(g)", gid) or [[0, 0, 0]] * 3)[1]
    return [a[i] - c[i] - lag[i] for i in range(3)]


def test_the_trigger_never_moves_an_agent_in_any_aim_mode(xr_app):
    """In Ray, Gravity and Alyx, in the user space: the trigger held 600 ms on an agent while the
    hand moves 0.3 m along the ray moves nothing (no drag, the agent where it was) and the release
    opens its chat; a source that carries an XRHand and a 7-button gamepad does not near-grab with
    its trigger either."""
    # the layers turn on their own; this test compares the agent's place over time
    page = enter(xr_app, {**NO_LAYERS, "near.agentPadK": 4})
    c = pulled_into_user_space(xr_app, GID)
    o = [c[0] + 0.1, c[1] - 0.05, c[2] + 0.9]
    for aim in AIMS:
        set_aim(page, aim)
        a = drawn_agent(page)
        yaw, pitch = yaw_pitch(o, a)
        s0 = pose_rpy(o, yaw, pitch)
        posed(page, None, s0)
        xr_app.until(
            "(() => { const h = window.__xr.hover().right || {};"
            f" return (h.kind === 'agent' ? h.id : h.agent) === '{IDLE}'; }})()",
            timeout=6000,
        )
        page.wait_for_timeout(500)  # let the pull's settling glide (a few mm) end first
        rel0 = rel_to_group(page)
        fire(page, 1, "selectstart")
        fwd = norm([a[i] - o[i] for i in range(3)])
        move(page, 1, s0, pose_rpy(add(o, fwd, 0.3), yaw, pitch), 600)
        seen = drags(page)
        assert not seen, (aim, seen)
        page.wait_for_timeout(100)
        assert not drags(page), aim
        rel1 = rel_to_group(page)
        assert math.dist(rel1, rel0) < 0.004, (aim, "the agent moved in its sphere", rel0, rel1)
        fire(page, 1, "selectend")
        xr_app.until(CHAT, timeout=6000)
        close_chat(xr_app)
        assert not any("drag-start agent" in ln for ln in page.evaluate("window.__xr.log(200)"))
    # a source that has an XRHand AND a 7-button gamepad: its trigger at an orb opens the chat, no
    # near grab
    page.evaluate(
        """() => { const s = (window.__xrmockSessions || []).filter(x => x.fire).slice(-1)[0];
          for (const src of s.inputSources) src.hand = new Map(
            ['wrist', 'index-finger-tip', 'thumb-tip'].map(n => [n, { jointName: n }]));
          s.swap(); }"""
    )
    page.wait_for_timeout(800)
    a = drawn_agent(page)
    s0 = near_pose(a, o, 0.08)  # inside the padding: near.agentPadK 4 above
    posed(page, None, s0)
    near_is(xr_app, IDLE, timeout=6000)
    fire(page, 1, "selectstart")
    page.wait_for_timeout(120)
    fire(page, 1, "selectend")
    xr_app.until(CHAT, timeout=6000)
    assert not page.evaluate("window.__xr.near().grabs.right")


# a pose per frame of the page's clock, `expr` read after each: what it reads is of one frame,
# however slowly the machine draws
PLAY_SAMPLE_JS = """async ([poses, ms, expr]) => {
  const clock = window.__stepper(), out = [];
  const f = new Function('return (' + expr + ')');
  try {
    for (const pose of poses) {
      const ps = (window.__xrmockPoses || [null, null]).slice();
      ps[1] = pose;
      window.__xrmockPoses = ps;
      await clock.frame(ms);
      out.push(f());
    }
  } finally {
    await clock.done();
  }
  return out;
}"""


@pytest.mark.parametrize("aim", ["alyx", "ray"])
def test_trigger_carry_in_the_user_space_is_rigid(xr_app, aim):
    """The trigger on a sphere in the user space, pointing 80 degrees down, the pose sweeping
    2.5 m/s with a 45 degree roll: the carry is the grip's rigid grab. Its controller-frame offset
    stays within 2 mm, and the sphere's first held position is the one it had before the press (no
    teleport to the controller)."""
    # the carry is under test: with the 3D layout agents sit all over the glass and the tip would
    # take the one near the hand
    page = enter(xr_app, NO_LAYERS)
    set_aim(page, aim)
    c = pulled_into_user_space(xr_app, GID)
    tgt = [c[0] + radius(page, GID) * 0.7, c[1], c[2]]  # beside the agents, near the centre
    o = [tgt[0], tgt[1] + 0.5, tgt[2] + 0.08]
    yaw, pitch = yaw_pitch(o, tgt)
    assert pitch < -math.radians(70), pitch
    posed(page, None, pose_rpy(o, yaw, pitch))
    xr_app.until(
        "(window.__xr.hover().right || {}).kind === 'group'"
        " && window.__xr.hover().right.near === true",
        timeout=6000,
    )
    c = place(page, GID)  # where it is just before the press
    fire(page, 1, "selectstart")
    page.wait_for_timeout(600)  # held still: past holdMs the drag begins
    assert (drags(page).get("right") or {}).get("kind") == "group"
    held0 = place(page, GID)
    assert math.dist(held0, c) < 0.005, ("no teleport at the press", held0, c)
    poses = []
    for k in range(60):
        t = k * 0.011
        x = 0.2 * math.sin(2 * math.pi * 2 * t)  # peak 2.5 m/s
        roll = math.radians(45) * math.sin(2 * math.pi * 2 * t)
        poses.append(pose_rpy([o[0] + x, o[1], o[2]], yaw, pitch, roll))
    rels = page.evaluate(
        PLAY_SAMPLE_JS, [poses, 11, "(window.__xr.grabs().right || {}).rel || null"]
    )
    rels = [r for r in rels if r]
    assert len(rels) >= 10, rels
    for r in rels:
        assert math.dist(r, rels[0]) < 0.002, (r, rels[0])
    fire(page, 1, "selectend")


PLAY_GRIPS_JS = """async ([poses, ms]) => {
  const t0 = performance.now(), n = poses.length;
  let k = -1, last = -1;
  while (k < n - 1) {
    k = Math.min(n - 1, Math.floor((performance.now() - t0) / ms));
    if (k !== last) { window.__xrmockGrips = [null, poses[k]]; last = k; }
    await new Promise((r) => setTimeout(r, 8));
  }
}"""


def test_a_gripped_sphere_stays_rigid_through_fast_motion_and_a_dropout(xr_app):
    """A near grab on a sphere with the grip pose moving 4 m/s, with a frame where the grip has no
    pose (the ray answers alone) and a pose jump: the sphere keeps its place in the controller's
    frame on every frame with a valid grip pose, is never NaN; and the Ray-mode grip with the ray
    on an agent (hand far) holds the sphere at its own centre."""
    page = enter(xr_app)
    set_aim(page, "ray")
    c = pulled_into_user_space(xr_app, GID)
    rad = radius(page, GID)
    # (a) the Ray-mode grip with the ray on an agent, the hand far: the held sphere is at its
    # centre at the grab
    a = drawn_agent(page)
    o = [c[0] + 0.1, c[1] - 0.05, c[2] + 0.9]
    yaw, pitch = yaw_pitch(o, a)
    posed(page, None, pose_rpy(o, yaw, pitch))
    xr_app.until(
        "(() => { const h = window.__xr.hover().right || {};"
        f" return h.kind === 'group' && h.agent === '{IDLE}'; }})()",
        timeout=6000,
    )
    c = place(page, GID)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(250)
    held = place(page, GID)
    assert math.dist(held, c) < 0.005, ("the sphere's own centre, not the agent's spot", held, c)
    fire(page, 1, "squeezeend")
    c = settled(xr_app, GID)
    page.wait_for_timeout(
        500
    )  # that was a short still press: a sooner second one would be a double
    # (b) a near grab with the grip space driven: 4 m/s, a dropout frame, a jump
    page.evaluate("() => { window.__xrmockGrips = [null, null]; }")
    # the hand on the glass where no agent is in reach (an agent in reach is the near target, not
    # the sphere)
    u = free_dirs(page, c, rad, 1)[0]
    near_o = add(c, u, rad)
    g0 = pose(*near_o)
    page.evaluate(
        "([a, b]) => { window.__xrmockGrips = [null, a]; window.__xrmockPoses = [null, b]; }",
        [g0, aim_pose(near_o, c)],
    )
    xr_app.until("(window.__xr.near().targets.right || {}).kind === 'group'", timeout=6000)
    fire(page, 1, "squeezestart")
    xr_app.until("(window.__xr.grabs().right || {}).src === 'grip'", timeout=4000)
    poses = [
        pose(
            near_o[0] + 4 * 0.011 * k * 0.5 * math.cos(k / 6.0),
            near_o[1],
            near_o[2] + 0.1 * math.sin(k / 6.0),
        )
        for k in range(50)
    ]
    poses[20] = None  # the grip has no pose this frame: the ray answers alone
    poses[35] = pose(near_o[0] + 0.5, near_o[1], near_o[2])  # a jump of 0.5 m in one frame
    page.evaluate(PLAY_GRIPS_JS, [poses, 33])
    # every rendered frame of the grab is in the trace: the pose the hand had, the place the sphere
    # was given
    trace = page.evaluate("window.__xr.grabTrace('right')")
    ok = [f for f in trace if f["why"] == "ok" and f["pose"]]
    assert len(ok) >= 15, [f["why"] for f in trace]
    rel0 = rel_of(ok[0]["pose"], ok[0]["pos"])
    for f in ok:
        assert math.dist(rel_of(f["pose"], f["pos"]), rel0) < 0.002, (f, rel0)
    others = [f for f in trace if f["why"] != "ok"]
    assert {f["why"] for f in others} & {"bad", "jump", "src"}, "the dropout and jump were held"
    for i, f in enumerate(trace):
        assert all(math.isfinite(x) for x in f["pos"]), "never NaN"
        if f["why"] != "ok" and i:
            assert math.dist(f["pos"], trace[i - 1]["pos"]) < 1e-9, ("a held frame keeps it", f)
    assert all(math.isfinite(x) for x in place(page, GID))
    fire(page, 1, "squeezeend")
    page.evaluate("() => { window.__xrmockGrips = undefined; }")


# the controllers carry an XRHand whose index-tip joint is the grip + `off` m with `nz` m of noise
# per frame
FINGERS_JS = """([off, nz]) => {
  if (window.__jointTimer) clearInterval(window.__jointTimer);
  window.__jointTimer = setInterval(() => {
    window.__xrmockJoints = [0, 1].map((i) => {
      const m = (Array.isArray(window.__xrmockGrips) && window.__xrmockGrips[i])
        || (window.__xrmockPoses || [])[i];
      if (!m) return null;
      const o = m.slice();
      o[12] += off + (Math.random() - 0.5) * nz;
      o[13] += (Math.random() - 0.5) * nz;
      o[14] += (Math.random() - 0.5) * nz;
      return o;
    });
  }, 8);
}"""


def test_a_controller_with_fingers_grabs_by_its_grip_and_holds_still(xr_app):
    """Controllers that carry an XRHand (the index tip wiggles with the finger on the trigger): a
    near grab of a user-space sphere from four sides, each held 1.5 s, takes the GRIP pose (src
    'grip'), the object holds still in the grip's frame (the jitter hook < 1 mm) and the log has
    the hook's line."""
    page = enter(xr_app, hands=[True, True])
    page.evaluate(FINGERS_JS, [0.03, 0.004])
    c = pulled_into_user_space(xr_app, GID)
    rad = radius(page, GID)
    assert log_has(page, "grab path rigid")
    for u in free_dirs(page, c, rad, 4):
        o = add(c, u, rad)
        posed(page, None, aim_pose(o, c))
        xr_app.until("(window.__xr.near().targets.right || {}).kind === 'group'", timeout=6000)
        fire(page, 1, "squeezestart")
        xr_app.until("(window.__xr.grabs().right || {}).src === 'grip'", timeout=4000)
        page.wait_for_timeout(1500)
        jitter = page.evaluate("window.__xr.jitter('right')")
        assert jitter and jitter["n"] >= 20 and jitter["rmsMm"] < 1, (u, jitter)
        fire(page, 1, "squeezeend")
        c = settled(xr_app, GID)
    lines = [ln for ln in page.evaluate("window.__xr.log(300)") if "grab jitter right" in ln]
    assert lines and all("pose source grip path rigid" in ln for ln in lines), lines
    assert any("(release)" in ln for ln in lines)
    assert "grab jitter right" in (page.evaluate("window.__xr.grabLine()") or "")
    page.evaluate("() => clearInterval(window.__jointTimer)")
