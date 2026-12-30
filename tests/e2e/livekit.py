"""Hands in the emulated immersive session: controller poses and rays, grips, triggers and stick
clicks, the chat a hand opens and the pose it has. On an app of the `xr_app` fixtures."""

import json
import math

from e2e import xrtime
from e2e.roomkit import aim_pose, api_post, hand_select, pose, qrot
from e2e.xrapp import IDLE, chat_panel, enter_live

# a sphere of the fixture fleet that the agent of the long chat (IDLE, in `docs`) is not in
OTHER_GID = "g-demo-project"

CLOSE_CHAT = "window.__xr.panels().some(x => x.kind === 'chat' && x.agent === %s)"
NEWGROUP = "window.__xr.panels().some(x => x.kind === 'newgroup')"

TURNS = [
    {
        "id": f"t{i}",
        "role": "assistant" if i % 2 else "user",
        "text": f"Row {i} of the seed list says which tray goes to which bed and when, and then"
        " some more. " * 6,
    }
    for i in range(80)
]


def norm(v):
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


def add(a, b, k=1.0):
    """a + b * k"""
    return [a[i] + b[i] * k for i in range(3)]


def sub(a, b):
    return [a[i] - b[i] for i in range(3)]


def dot(a, b):
    return sum(a[i] * b[i] for i in range(3))


def yaw_of(q):
    return math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] * q[1] + q[0] * q[0]))


def angle_diff(a, b):
    return abs(math.atan2(math.sin(a - b), math.cos(a - b)))


def facing_head(at):
    """A panel place at `at`, turned towards the standing head."""
    yaw = math.atan2(0 - at[0], 0 - at[2])
    return {"pos": at, "rot": [0, math.sin(yaw / 2), 0, math.cos(yaw / 2)]}


def shifted(matrix, d):
    out = list(matrix)
    out[12:15] = [matrix[12] + d[0], matrix[13] + d[1], matrix[14] + d[2]]
    return out


# ---- the hands


def hands(page, left=None, right=None):
    """Put both controllers somewhere (None: not tracked)."""
    page.evaluate("ps => { window.__xrmockPoses = ps; }", [left, right])


def ray(page, matrix, hand=1):
    """Move one controller, the other stays."""
    page.evaluate(
        "([i, m]) => { const ps = (window.__xrmockPoses || [null, null]).slice(); ps[i] = m;"
        " window.__xrmockPoses = ps; }",
        [hand, matrix],
    )


def move(page, hand, a, b, ms):
    """Carry one controller from pose `a` to pose `b` in `ms`."""
    page.evaluate("([i, a, b, t]) => window.__xrmockMove(i, a, b, t)", [hand, a, b, ms])


def move_both(page, left_a, left_b, right_a, right_b, ms):
    page.evaluate(
        "([a, b, c, d, t]) => Promise.all("
        "[window.__xrmockMove(0, a, b, t), window.__xrmockMove(1, c, d, t)])",
        [left_a, left_b, right_a, right_b, ms],
    )


def fire(page, hand, what):
    """A controller event (selectstart, selectend, squeezestart, squeezeend) of hand 0 or 1."""
    page.evaluate("([i, t]) => window.__xrmockFire(i, t)", [hand, what])


def click(page, hand=1, ms=80):
    """A trigger press of `ms`, timed inside the page: from 350 ms on the page takes it as a hold,
    and on a busy machine two calls from the test can be further apart than that."""
    page.evaluate(
        "async ([i, t]) => { window.__xrmockFire(i, 'selectstart');"
        " await new Promise((r) => setTimeout(r, t)); window.__xrmockFire(i, 'selectend'); }",
        [hand, ms],
    )


def buttons(page, hand, **down):
    """Set gamepad buttons of a controller, e.g. buttons(page, 1, b3=True)."""
    values = {name[1:]: value for name, value in down.items()}
    page.evaluate("([i, b]) => window.__xrmockPad(i, { buttons: b })", [hand, values])


def axes(page, hand, values):
    page.evaluate("([i, a]) => window.__xrmockPad(i, { axes: a })", [hand, values])


def frames_run(page, count, timeout=90000):
    """Wait until the newest mock session ran `count` more frames. A software repaint can stall
    the loop for a long time: the caller's own assertion judges then."""
    xrtime.frames(page, count, timeout=timeout)


# resolves once no two frames (of the mock session, or of the page without one) were more than
# 250 ms apart for a second
_CALM_JS = """async ([limit, ofPage]) => {
  const end = performance.now() + limit;
  let seen = -1, last = performance.now(), since = last, drawn = 0, on = true;
  if (ofPage) (function f() { drawn += 1; if (on) requestAnimationFrame(f); })();
  while (performance.now() < end) {
    await new Promise((r) => setTimeout(r, 20));
    const n = ofPage ? drawn : window.__xrmockStats().frames, now = performance.now();
    if (n !== seen) {
      if (now - last > 250) since = now;
      seen = n;
      last = now;
    } else if (now - last > 250) since = now;
    if (now - since >= 1000) { on = false; return true; }
  }
  on = false;
  return false;
}"""


def calm(page, limit=30000, of_page=False):
    """Wait until the frame loop runs steadily: the software renderer compiles a shader the first
    time it draws something, and that stalls the loop for up to seconds. The caller's own
    assertion judges when it never settles."""
    page.evaluate(_CALM_JS, [limit, of_page])


def both_sticks(page, ms):
    page.evaluate(
        "window.__xrmockPad(0, { buttons: { 3: true } });"
        " window.__xrmockPad(1, { buttons: { 3: true } })"
    )
    page.wait_for_timeout(ms)
    page.evaluate(
        "window.__xrmockPad(0, { buttons: { 3: false } });"
        " window.__xrmockPad(1, { buttons: { 3: false } })"
    )
    page.wait_for_timeout(250)


def one_stick(page, hand, ms, pushed=None):
    """A click of one stick held for `ms` (two frames down at least), then frames up. `pushed`:
    the stick's axes while it is clicked, set and released in the same calls as the button."""
    if pushed:
        down = "([i, a]) => window.__xrmockPad(i, { buttons: { 3: true }, axes: a })"
        page.evaluate(down, [hand, pushed])
    else:
        buttons(page, hand, b3=True)
    frames_run(page, 2)
    if ms > 300:
        page.wait_for_timeout(ms)
    if pushed:
        up = "(i) => window.__xrmockPad(i, { buttons: { 3: false }, axes: [0, 0, 0, 0] })"
        page.evaluate(up, hand)
    else:
        buttons(page, hand, b3=False)
    frames_run(page, 3)


# ---- what the page shows


def hover(page, hand="right"):
    return page.evaluate("h => window.__xr.hover()[h] || null", hand)


def log_has(page, needle, n=300):
    return any(needle in line for line in page.evaluate("n => window.__xr.log(n)", n))


def set_aim(page, mode):
    while page.evaluate("window.__xr.aim()") != mode:
        page.evaluate("window.__xr.press('xr-menu', 'aim')")


def press_panel(page, pid, button):
    page.evaluate("([p, b]) => window.__xr.press(p, b)", [pid, button])


def panel(page, pid):
    """The panel as the last frame drew it (see `xrtime.after_frame`)."""
    found = xrtime.after_frame(page, "id => window.__xr.panels().find(x => x.id === id)", pid)
    assert found, ("no such panel, or no frame ran", pid)
    return found


def panel_when(page, pid, ok, timeout=4000):
    """The panel once `ok` (a JS condition on `x`) holds after a frame: the very state that was
    judged, not a second look at it."""
    js = f"id => window.__xr.panels().find(x => x.id === id && ({ok}))"
    found = xrtime.after_frame(page, js, pid, timeout=timeout)
    assert found, ("timeout waiting for", ok, panel(page, pid))
    return found


def zoom_committed(app, before, timeout=10000):
    """Wait until a zoom shown as a GPU preview is applied: one commit, a moment after the last
    step. `before`: `zoomStats()` from before the gesture. The panel's zoom is no sign of it, as a
    redraw in the gesture can draw the previewed zoom."""
    app.until(f"window.__xr.zoomStats().commits > {before['commits']}", timeout=timeout)


def panel_pose(page, pid):
    return xrtime.after_frame(page, "id => window.__xr.panelPose(id) || null", pid)


def saved_panel(page, pid):
    """The panel as the server has it."""
    space = page.evaluate("fetch('/api/x/xr/').then(r => r.json())")
    return next(x for x in space["layout"]["panels"] if x["id"] == pid)


def live(app, menu=False, **kwargs):
    """The emulated session, the menu out of the way unless `menu`. It waits past the first 1.5 s:
    an end before that counts as a refusal, and the page is still placing its menu and pill.
    No longer than that: a few seconds with no hand posed, the menu gets a "no controllers"
    notice and its layout moves when a hand appears."""
    page = enter_live(app, **kwargs)
    page.wait_for_timeout(1700)
    if not menu:
        page.evaluate("window.__xr.menu().hide()")
    return page


def open_chat(app, ref=IDLE):
    """The chat of an agent, opened by a hand: (panel id, its state)."""
    hand_select(app, ref)
    cid = chat_panel(app, ref)["id"]
    return cid, panel(app.page, cid)


def chat_closed(app, ref):
    app.until("!" + CLOSE_CHAT % json.dumps(ref), timeout=4000)


def chat_open(app, ref):
    app.until(CLOSE_CHAT % json.dumps(ref), timeout=6000)


def move_panel(app, pid, at, timeout=6000):
    """Stand a panel at `at`, facing the head, and wait until it is there."""
    place = {**facing_head(at), "space": "local-floor"}
    app.page.evaluate(
        "([id, pl]) => window.__xr.layoutOp({ op: 'panel-move', id, place: pl })", [pid, place]
    )
    app.until(
        f"(() => {{ const c = window.__xr.panels().find(x => x.id === {json.dumps(pid)});"
        f" return c && Math.hypot(c.meshPos[0] - {at[0]}, c.meshPos[2] - {at[2]}) < 0.05; }})()",
        timeout=timeout,
    )


def still(app, gid, hold_ms=400, timeout=20000):
    """The group's body has been still (not held, not flying, under 1 cm/s) for `hold_ms`: a
    pulled sphere overshoots and swings back for seconds before it stays."""
    app.page.evaluate("() => { window.__restSince = null; }")
    app.until(
        f"""(() => {{ const b = window.__xr.body('group', {json.dumps(gid)});
        const now = performance.now();
        if (!b || b.held || b.flying || Math.hypot(...b.v) > 0.01) {{
          window.__restSince = null; return false; }}
        if (window.__restSince == null) window.__restSince = now;
        return now - window.__restSince >= {hold_ms}; }})()""",
        timeout=timeout,
    )


def focus_group_of(app, ref, origin):
    """From afar the ray targets an agent's sphere, and a tap focuses it without opening its
    agents. The group is then pulled into the user space, where its agents are targets of their
    own. Returns where the agent is drawn then."""
    page = app.page
    agents = page.evaluate("window.__xr.model().agents")
    gid = next(a for a in agents if a["id"] == ref)["gid"]
    at = page.evaluate("r => window.__xr.hitAt('agent', r).point", ref)
    hands(page, None, aim_pose(origin, at))
    app.until("(window.__xr.hover().right || {}).kind === 'group'", timeout=6000)
    click(page, 1, 60)
    app.until(f"window.__xr.selectedGroup() === {json.dumps(gid)}", timeout=4000)
    page.wait_for_timeout(300)
    assert not page.evaluate("r => window.__xr.agentOpen(r)", ref), "a tap from afar opens nothing"
    page.evaluate("g => window.__xr.pull('group', g)", gid)
    app.until(f"window.__xr.userSpace({json.dumps(gid)})", timeout=10000)
    still(app, gid)
    return page.evaluate("r => window.__xr.drawnAt('agent', r)", ref)


def ray_agent(page, hand="right"):
    """The agent under the ray (the trigger's): the hover itself, or the sphere's hover carrying
    it as `agent`."""
    h = hover(page, hand) or {}
    return h.get("id") if h.get("kind") == "agent" else h.get("agent")


def near_pose(agent_at, origin, k=0.08):
    """A controller `k` m from the agent (inside its grab padding), on the side of `origin`,
    pointing at it."""
    u = norm(sub(origin, agent_at))
    return aim_pose(add(agent_at, u, k), agent_at)


def pad_reach(page, kind, ref, k):
    """A grab padding is relative to the drawn radius: a hand meant to be inside it `k` m from
    the centre comes no farther than 1.5 r."""
    if kind not in ("agent", "project"):
        return k
    found = next(
        (c for c in page.evaluate("window.__xr.cands()") if c["kind"] == kind and c["id"] == ref),
        None,
    )
    return min(k, 1.5 * found["r"]) if found and found.get("r") else k


def menu_spot(page):
    """The world point of the menu's empty body (between the Room row and Exit), found by an
    affine fit through three buttons (raster centre -> world point)."""
    by_id = {b["id"]: b for b in page.evaluate("window.__xr.menuButtons()")}
    ids = ["recenter", "hide", "exit"]
    raster = [(by_id[i]["x"] + by_id[i]["w"] / 2, by_id[i]["y"] + by_id[i]["h"] / 2) for i in ids]
    world = [page.evaluate("i => window.__xr.menuButtonAt(i)", i) for i in ids]
    tx, ty = 512, (by_id["page-room"]["y"] + by_id["page-room"]["h"] + by_id["exit"]["y"]) / 2
    d1 = (raster[1][0] - raster[0][0], raster[1][1] - raster[0][1])
    d2 = (raster[2][0] - raster[0][0], raster[2][1] - raster[0][1])
    dt = (tx - raster[0][0], ty - raster[0][1])
    det = d1[0] * d2[1] - d1[1] * d2[0]
    s = (dt[0] * d2[1] - dt[1] * d2[0]) / det
    t = (d1[0] * dt[1] - d1[1] * dt[0]) / det
    return [
        world[0][i] + s * (world[1][i] - world[0][i]) + t * (world[2][i] - world[0][i])
        for i in range(3)
    ]


def menu_body_at(page, at):
    """Stand the menu facing the head so that a spot of its text area (no button) lies at `at`.
    The right hand is posed first, pointing away: in a session that has seen no posed hand for a
    few seconds the menu carries a notice, and it shifts when the notice goes."""
    hands(page, None, aim_pose([0.2, 1.3, -0.3], [2.2, 1.3, -0.3]))
    frames_run(page, 5)
    page.wait_for_function(
        "() => !JSON.stringify(window.__xr.menu().spec()).includes('No controllers')"
    )
    page.wait_for_timeout(300)
    place = facing_head(at)
    assert page.evaluate("pl => window.__xr.menuSetPlace(pl)", place)
    page.wait_for_timeout(100)
    spot = menu_spot(page)
    place["pos"] = [at[i] + (at[i] - spot[i]) for i in range(3)]
    assert page.evaluate("pl => window.__xr.menuSetPlace(pl)", place)
    page.wait_for_timeout(100)


def near_both(app, pid):
    """Both hands have panel `pid` as their near target."""
    app.until(
        "(() => { const t = window.__xr.near().targets; return !!(t.left && t.right)"
        f" && t.left.id === {json.dumps(pid)} && t.right.id === {json.dumps(pid)}; }})()",
        timeout=4000,
    )


def beside(page, pid, out=0.04):
    """`at(k)`: the point `k` m to the right of the panel's centre, `out` m in front of it."""
    p = panel_pose(page, pid)
    normal, right = qrot(p["rot"], [0, 0, 1]), qrot(p["rot"], [1, 0, 0])
    return p, lambda k: add(add(p["pos"], normal, out), right, k)


def two_grip_resize(app, pid, factor=2.0, spread=0.15):
    """Both hands in front of panel `pid`, both grips, the hands pulled apart by `factor`,
    released: the width before, while held and after, and the kind of the resize."""
    page = app.page
    p, at = beside(page, pid)
    hands(page, pose(*at(-spread)), pose(*at(spread)))
    near_both(app, pid)
    fire(page, 1, "squeezestart")
    fire(page, 0, "squeezestart")
    app.until("!!window.__xr.panelResize()", timeout=4000)
    kind = page.evaluate("window.__xr.panelResize().kind")
    far_left, far_right = pose(*at(-spread * factor)), pose(*at(spread * factor))
    move_both(page, pose(*at(-spread)), far_left, pose(*at(spread)), far_right, 200)
    page.wait_for_timeout(400)
    during = panel_pose(page, pid)["width"]
    fire(page, 0, "squeezeend")
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(300)
    return {
        "w0": p["width"],
        "during": during,
        "after": panel_pose(page, pid)["width"],
        "kind": kind,
    }


def tune(app, values):
    """Server-side tuning, applied by the page at its next start."""
    page = app.page
    rev = page.evaluate("fetch('/api/x/xr/').then(r => r.json()).then(d => (d.tuning || {}).rev)")
    res = api_post(page, "/api/x/xr/tuning", {"expect_rev": rev or 0, "values": values})
    assert "error" not in res, res
