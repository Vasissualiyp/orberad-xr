"""Content zoom of a chat (a GPU preview while the gesture runs, one raster at its end, the whole
view painted when zoomed out) and the names inside an expanded group sphere."""

import json
import math

import pytest

from e2e.livekit import zoom_committed
from e2e.roomkit import api_post, hand_select, pose, qrot
from e2e.test_chat import transcript
from e2e.xrapp import IDLE, at_rest, body, chat_panel, drawn, enter_live, into_user_space

pytestmark = pytest.mark.e2e

TURNS = [
    {
        "id": f"m{i}",
        "role": "assistant" if i % 2 else "user",
        "text": (
            f"## Step {i}\n"
            f"- **tray** {i}, see `list` or the [notes](https://example.com/{i})\n"
            "The beds by the wall get the seedlings that like shade, the open ones get the beans"
            " first. " * 2
        ),
    }
    for i in range(40)
]


def open_chat(app):
    """The chat of an agent in the emulated session, the menu out of the way."""
    app.page.evaluate("window.__xr.press('xr-menu', 'hide')")
    hand_select(app, IDLE)
    return chat_panel(app, IDLE)["id"]


def settle(app, cid):
    """Let the frame loop paint every stale tile (one a frame) after the zoom applied."""
    app.until(
        f"(() => {{ const i = window.__xr.chatScroll({json.dumps(cid)}).info;"
        " return !!i && i.stale === null; })()",
        timeout=20000,
    )


def info_of(page, cid):
    return page.evaluate("id => window.__xr.chatScroll(id).info", cid)


def cost_of(page, cid):
    return page.evaluate("id => window.__xrPanelHandle(id).zoomCost()", cid)


def stats(page):
    return page.evaluate("window.__xr.zoomStats()")


def zoom_of(page, cid):
    return page.evaluate("id => window.__xr.zoom(id)", cid)


def set_preview(page, value):
    """Flip ZOOMC.preview in the page's own module instance (for the run without the preview)."""
    return page.evaluate(
        """async v => {
          const at = performance.getEntriesByType('resource').map((e) => e.name)
            .find((n) => n.split('?')[0].endsWith('/ui/zoom.js'));
          const m = await import(at);
          m.ZOOMC.preview = v;
          return m.ZOOMC.preview === v;
        }""",
        value,
    )


def two_grips_on_chat(app, cid):
    page = app.page
    chat = next(x for x in page.evaluate("window.__xr.panels()") if x["id"] == cid)
    c, q = chat["pos"], chat["rot"]
    normal, right = qrot(q, [0, 0, 1]), qrot(q, [1, 0, 0])

    def at(k):
        return [c[i] + normal[i] * 0.04 + right[i] * k for i in range(3)]

    page.evaluate("ps => { window.__xrmockPoses = ps; }", [pose(*at(-0.15)), pose(*at(0.15))])
    app.until(
        "(() => { const t = window.__xr.near().targets; return !!(t.left && t.right)"
        f" && t.left.id === {json.dumps(cid)} && t.right.id === {json.dumps(cid)}; }})()"
    )
    page.evaluate("window.__xrmockFire(1, 'squeezestart')")
    app.until("!!window.__xr.near().grabs.right")
    page.evaluate("window.__xrmockFire(0, 'squeezestart')")
    app.until("!!window.__xr.panelResize()")


def zoom_out_gesture(page, cid=None):
    """Hold the stick back for 90 steps. With `cid`, returns the panel's zoomCost() at step 30:
    the stick still moves every step there, so no commit timer has fired."""
    return page.evaluate(
        """async id => {
          let mid = null;
          for (let i = 1; i <= 90; i++) {
            window.__xr.ev({ t: 'stick', hand: 'left', x: 0, y: 1, dt: 0.015 });
            await new Promise(r => setTimeout(r, 22));
            if (i === 30 && id) mid = window.__xrPanelHandle(id).zoomCost();
          }
          return mid;
        }""",
        cid,
    )


def release_grips(app):
    app.page.evaluate("window.__xrmockFire(0, 'squeezeend')")
    app.page.evaluate("window.__xrmockFire(1, 'squeezeend')")
    app.until("!window.__xr.panelResize()")


@pytest.mark.timeout(400)
def test_a_zoom_gesture_draws_a_gpu_preview_and_commits_once(xr_app):
    page = xr_app.page
    transcript(page, TURNS)
    enter_live(xr_app)
    cid = open_chat(xr_app)
    xr_app.until(
        f"(() => {{ const s = window.__xr.chatScroll({json.dumps(cid)}).info;"
        " return !!s && s.contentH > 3000 && s.stale === null; })()",
        timeout=30000,
    )
    two_grips_on_chat(xr_app, cid)
    s0 = stats(page)
    cost0 = cost_of(page, cid)
    cost_mid = zoom_out_gesture(page, cid)
    s1 = stats(page)
    assert s1["applies"] - s0["applies"] <= 2, (s0, s1)
    assert s1["previews"] - s0["previews"] >= 40, (s0, s1)
    assert cost_mid["reallocs"] == cost0["reallocs"], (cost0, cost_mid)
    assert cost_mid["tilePaints"] == cost0["tilePaints"], (cost0, cost_mid)
    zoom_committed(xr_app, s0)
    xr_app.until(f"window.__xr.zoom({json.dumps(cid)}).panel === 0.5", timeout=10000)
    settle(xr_app, cid)
    info = info_of(page, cid)
    assert info["covered"] >= info["shown"] - 1, info
    assert cost_of(page, cid)["reallocs"] > cost0["reallocs"], cost0
    preview = zoom_of(page, cid)
    preview_info = info_of(page, cid)
    release_grips(xr_app)

    # the committed result (rows, tiles, coverage) equals a paced run without the preview
    back = stats(page)
    page.evaluate("id => window.__xr.setZoom(id, 1)", cid)
    zoom_committed(xr_app, back)
    xr_app.until(f"window.__xr.zoom({json.dumps(cid)}).panel === 1")
    settle(xr_app, cid)
    assert set_preview(page, 0)
    two_grips_on_chat(xr_app, cid)
    s2 = stats(page)
    zoom_out_gesture(page)
    xr_app.until(f"window.__xr.zoom({json.dumps(cid)}).panel === 0.5", timeout=20000)
    settle(xr_app, cid)
    s3 = stats(page)
    assert s3["applies"] - s2["applies"] > 2, (s2, s3)
    paced, paced_info = zoom_of(page, cid), info_of(page, cid)
    assert paced["W"] == preview["W"] == 2048 and paced["rows"] == preview["rows"], (preview, paced)
    assert paced_info["want"] == preview_info["want"], (preview_info, paced_info)
    assert paced_info["contentH"] == preview_info["contentH"]
    assert paced_info["shown"] == preview_info["shown"], (preview_info, paced_info)
    assert abs(paced_info["view"] - preview_info["view"]) < 1e-6
    assert abs(paced_info["covered"] - preview_info["covered"]) < 1e-6
    release_grips(xr_app)
    set_preview(page, 1)


def test_a_zoomed_out_chat_is_drawn_to_the_bottom_and_the_zoom_gesture_is_paced(xr_app):
    page = enter_live(xr_app)
    cid = open_chat(xr_app)
    settle(xr_app, cid)
    info0 = info_of(page, cid)
    assert info0["covered"] >= info0["shown"] - 1, info0
    s0 = stats(page)
    # one gesture: 90 zoom steps from 1 to 0.5 in about 1.2 s of wall time, the stick's rate
    page.evaluate(
        """async id => {
          for (let i = 1; i <= 90; i++) {
            window.__xr.setZoom(id, 1 - 0.5 * i / 90);
            await new Promise(r => setTimeout(r, 13));
          }
        }""",
        cid,
    )
    zoom_committed(xr_app, s0)
    xr_app.until(f"window.__xr.zoom({json.dumps(cid)}).panel === 0.5", timeout=10000)
    s1 = stats(page)
    applies = s1["applies"] - s0["applies"]
    previews = s1.get("previews", 0) - s0.get("previews", 0)
    assert 1 <= applies <= 12, (s0, s1)
    # the other steps were deferred (paced) or shown as a GPU preview (one raster at the commit)
    assert s1["deferred"] - s0["deferred"] >= 60 or previews >= 40, (s0, s1)
    settle(xr_app, cid)
    info = info_of(page, cid)
    assert zoom_of(page, cid)["W"] == 2048
    assert info["view"] > 2 * info0["view"] - 80, (info0, info)
    # every unit of the view that has content is covered by a painted tile quad
    assert info["quads"] >= -(-info["view"] // 512) + 1, info
    assert info["covered"] >= info["shown"] - 1, info
    assert page.evaluate("id => globalThis.__xrPanelAudit().get(id)", cid) == []


def hand_pose(p):
    """A hand pose whose ray points up and away: no panel on the ray takes the grip."""
    return pose(*p, pitch=1.0)


def double_grip(page, gap_ms=120, hold_ms=70):
    """Two quick grip presses on the right hand, timed inside the page."""
    page.evaluate(
        """async ([hold, gap]) => {
          const sleep = ms => new Promise(r => setTimeout(r, ms));
          window.__xrmockFire(1, 'squeezestart'); await sleep(hold);
          window.__xrmockFire(1, 'squeezeend'); await sleep(gap);
          window.__xrmockFire(1, 'squeezestart');
        }""",
        [hold_ms, gap_ms],
    )


def one_group(app):
    """Move every agent into the group of IDLE; returns (its id, the agents)."""
    page = app.page
    agents = page.evaluate("window.__xr.model().agents")
    gid = next(a for a in agents if a["id"] == IDLE)["gid"]
    ids = [a["id"] for a in agents]
    rev = page.evaluate("fetch('/api/groups').then(r => r.json()).then(g => g.rev)")
    api_post(page, "/api/groups", {"op": "set", "ids": ids, "group": gid, "expect_rev": rev})
    app.until(f"window.__xr.model().agents.every(a => a.gid === {json.dumps(gid)})", timeout=20000)
    return gid, ids


@pytest.mark.timeout(400)
def test_a_group_sphere_shows_all_names_inside_and_four_outside(xr_app_full):
    app = xr_app_full
    page = enter_live(app)
    page.evaluate("window.__xr.press('xr-menu', 'hide')")
    gid, crowd = one_group(app)
    assert len(crowd) >= 8, crowd
    j = json.dumps(gid)
    into_user_space(app, gid)
    model = page.evaluate("window.__xr.model()")
    ball = body(page, gid)
    radius = ball["r"] * ball["s"]
    dirs = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1)]
    dirs += [(0.7, 0.7, 0), (-0.7, 0.7, 0), (0.6, 0, 0.8), (-0.6, 0, 0.8)]
    spots = [[ball["pos"][i] + radius * d[i] for i in range(3)] for d in dirs]
    spot = max(spots, key=lambda q: min(math.dist(a["pos"], q) for a in model["agents"]))
    page.evaluate("ps => { window.__xrmockPoses = ps; }", [None, hand_pose(spot)])
    app.until(
        "(() => { const n = window.__xr.near();"
        f" return !!n.targets.right && n.targets.right.id === {j}; }})()",
        timeout=10000,
    )
    page.wait_for_timeout(350)  # apart from the grip before
    double_grip(page)
    app.until(f"window.__xr.immerse().busy || !!(window.__xr.placeOf({j}) || {{}}).immerse", 4000)
    app.until("!window.__xr.immerse().busy", timeout=10000)
    app.until(f"!!(window.__xr.placeOf({j}) || {{}}).immerse")
    page.evaluate("window.__xrmockFire(1, 'squeezeend')")
    assert page.evaluate("window.__xr.immerse().inside") == gid
    # the agent the ray rests on has its name in the hover tag, not among the labels: no ray
    page.evaluate("() => { window.__xrmockPoses = [null, null]; }")
    named = f"window.__xr.labelsShown().agents.filter(x => {json.dumps(crowd)}.includes(x)).length"
    app.until(f"{named} === {len(crowd)}", timeout=10000)

    # shrink: a double grip on empty space inside the sphere, then step outside it
    big = body(page, gid)
    head = [0, 1.6, 0]
    radius = big["r"] * big["s"]
    items = [
        c["pos"] for c in page.evaluate("window.__xr.cands()") if c["kind"] in ("agent", "project")
    ]
    free = [
        [head[0] + 0.12 * i, head[1] + 0.12 * j_, head[2] + 0.12 * k]
        for i in range(-6, 7)
        for j_ in range(-4, 5)
        for k in range(-6, 7)
    ]
    free = [
        q for q in free if math.dist(q, big["pos"]) <= radius * 0.7 and math.dist(q, head) >= 0.3
    ]

    def clear(q):
        return min([math.dist(q, a) for a in items] or [9])

    best = max(free, key=clear)
    assert clear(best) > 0.3, (best, clear(best))
    page.evaluate("ps => { window.__xrmockPoses = ps; }", [None, hand_pose(best)])
    page.wait_for_timeout(650)  # apart from the double grip before
    double_grip(page)
    app.until(
        f"!window.__xr.immerse().busy && window.__xr.body('group', {j}).s < {ball['s'] + 0.05}",
        timeout=10000,
    )
    page.evaluate("window.__xrmockFire(1, 'squeezeend')")
    app.until("window.__xr.faded().length === 0", timeout=10000)
    at_rest(app, gid)
    page.evaluate("window.__xrmockHead = { pos: [4, 1.6, 4], yaw: 0 }")
    app.until(f"{named} === 4", timeout=10000)

    # the four are the nearest to the head (a shown name is kept until it is 1.2 times as far as
    # the fourth nearest), and stay the same for a second
    def shown():
        return sorted(x for x in page.evaluate("window.__xr.labelsShown().agents") if x in crowd)

    four = shown()
    far = {r: math.dist(drawn(page, "agent", r), [4, 1.6, 4]) for r in crowd}
    fourth = sorted(far.values())[3]
    assert len(four) == 4 and all(far[r] <= fourth * 1.2 + 1e-6 for r in four), (four, far)
    page.wait_for_timeout(1000)
    assert shown() == four
