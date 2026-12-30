"""What the frame shows and costs: glass over a camera picture, a chat's text while it scrolls,
from any side and after its canvases lose their context, the frame breakdown in the log, and the
draw calls of a fleet of 400 agents."""

import json
import math
import os

import pytest
from agentctl_core.testing import web

from e2e import xrtime
from e2e.livekit import TURNS, calm
from e2e.roomkit import App, api_post, hand_select, qrot
from e2e.test_chat import transcript
from e2e.test_session import still_app, still_server  # noqa: F401  (used by name)
from e2e.xrapp import IDLE, chat_panel, open_preview

pytestmark = pytest.mark.e2e


def panel(page, pid):
    return next(x for x in page.evaluate("window.__xr.panels()") if x["id"] == pid)


def paints_of(page, pid):
    return next(x for x in page.evaluate("window.__xr.paints()")["panels"] if x["id"] == pid)


def shot(page, name):
    out = os.environ.get("XR_SHOTS")
    if out:
        page.screenshot(path=os.path.join(out, name + ".png"))


def scroll_of(page, cid):
    return page.evaluate("id => window.__xr.chatScroll(id)", cid)


def long_chat(app):
    """The chat of an agent with a long transcript, its tiles painted: its panel id."""
    transcript(app.page, TURNS)
    open_preview(app)
    hand_select(app, IDLE)
    cid = chat_panel(app, IDLE)["id"]
    app.until(
        f"(() => {{ const s = window.__xr.chatScroll({json.dumps(cid)});"
        " return !!(s && s.info && s.info.contentH > 3000 && s.info.stale === null); })()",
        timeout=20000,
    )
    return cid


def bright_in_band(page, chat, vy):
    """How many sampled pixels of a horizontal band across a chat (`vy`: panel units from its top,
    1280 high) are bright (text)."""
    height = 1280
    w, h = chat["width"], chat["width"] * 1.25
    world = []
    for dy in (-21, -14, -7, 0, 7, 14, 21):  # a strip a line high: some row crosses the glyphs
        for k in range(32):
            u = (0.06 + 0.88 * k / 31 - 0.5) * w
            off = qrot(chat["rot"], [u, (0.5 - (vy + dy) / height) * h, 0])
            world.append([chat["pos"][i] + off[i] for i in range(3)])
    spots = page.evaluate("ps => ps.map(pos => window.__xr.screenOfPoint(pos))", world)
    pixels = page.evaluate("pts => window.__xr.readPixels(pts)", [[s["x"], s["y"]] for s in spots])
    return sum(1 for p in pixels if (p[0] + p[1] + p[2]) / 3 > 110)


def test_glass_lets_a_bright_camera_through_and_orbs_stay_solid(xr_app_full):
    app = xr_app_full
    page = open_preview(app, "preview=1&camera=1")
    glass = page.evaluate("window.__xr.glass()")
    assert glass["mode"] == "passthrough" and glass["uniform"] > 0.3, glass
    model = page.evaluate("window.__xr.model()")
    agent = next(a for a in model["agents"] if a["id"] == IDLE)
    group = next(g for g in model["groups"] if g["id"] == agent["gid"])
    page.evaluate("pos => window.__xr.lookAt(pos, 1.6)", group["pos"])
    page.wait_for_timeout(500)

    def gap(q):
        return min(math.dist(a["pos"], q) for a in model["agents"])

    dirs = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0)]
    dirs += [(0.7, 0.7, 0), (-0.7, 0.7, 0), (0.7, -0.7, 0), (-0.7, -0.7, 0)]
    spots = [[group["pos"][i] + group["r"] * 0.5 * d[i] for i in range(3)] for d in dirs]
    top = max(spots, key=gap)

    def pixel(at):
        xy = page.evaluate("pos => window.__xr.screenOfPoint(pos)", at)
        return page.evaluate("([x, y]) => window.__xr.readPixel(x, y)", [xy["x"], xy["y"]])

    px = pixel(top)
    # a real, low coverage: the camera shows through (not alpha 1, black over passthrough)
    assert px[3] < 0.3 * 255, px
    behind = (216, 208, 192)
    composed = [px[i] + behind[i] * (1 - px[3] / 255) for i in range(3)]
    assert sum(composed) / 3 > 120, (px, composed)
    orb = pixel(agent["pos"])
    assert orb[3] > 0.8 * 255, orb  # the orb's core stays mostly opaque
    page.evaluate("window.__xr.press('xr-menu', 'glass')")
    app.until("window.__xr.glass().strength > 0.75 || window.__xr.glass().strength < 0.05")
    if os.environ.get("XR_SHOTS"):
        page.evaluate("window.__xr.setGlass(0.7)")
        page.wait_for_timeout(300)
        shot(page, "glass-camera")


def test_scrolling_moves_the_text_without_repainting_it(still_app):
    """On a fleet whose clock stands still: no agent changes by itself and repaints the chat."""
    xr_app = still_app
    page = xr_app.page
    cid = long_chat(xr_app)
    chat = panel(page, cid)
    page.wait_for_timeout(1500)
    before = paints_of(page, cid)
    painted = set(scroll_of(page, cid)["info"]["tiles"])
    hit = {
        "kind": "panel",
        "id": cid,
        "panel": cid,
        "point": chat["pos"],
        "dist": 1.2,
    }
    origin = [0, 1.6, 1.8]

    def point(h, direction):
        page.evaluate(
            "([h, o, d]) => window.__xr.ev({ t: 'hover', hand: 'mouse', hit: h,"
            " ray: { origin: o, dir: d } })",
            [h, origin, direction],
        )

    def stick(y):
        # held for 0.5 s by the page's clock: through round trips from here a loaded machine holds
        # it longer, and a longer stroke spans more tiles than the cache keeps. A steady frame
        # loop first: the chat takes the stick as held only if a frame runs within 120 ms
        calm(page, of_page=True)
        page.evaluate(
            "async (y) => { const end = performance.now() + 500;"
            " while (performance.now() < end) {"
            " window.__xr.ev({ t: 'stick', hand: 'mouse', y, dt: 0.02 });"
            " await new Promise((r) => setTimeout(r, 20)); } }",
            y,
        )

    def still():
        xr_app.until(f"window.__xr.chatScroll({json.dumps(cid)}).vel === 0", timeout=6000)

    point(hit, [0, 0, -1])
    stick(-1)  # held forward: older text, eased in, coasting out
    still()
    scrolled = scroll_of(page, cid)
    assert scrolled["pos"] > 200, scrolled
    fresh = f"window.__xr.chatScroll({json.dumps(cid)}).info.stale === null"
    xr_app.until(fresh, timeout=8000)
    mid = paints_of(page, cid)
    assert mid["staticPaints"] == before["staticPaints"], (before, mid)
    assert mid["dockPaints"] == before["dockPaints"], (before, mid)
    fresh_tiles = set(scrolled["info"]["tiles"]) - painted
    # only tiles newly brought into view, once each
    assert mid["trPaints"] - before["trPaints"] <= len(fresh_tiles), (before, mid, scrolled)
    # back down to the end and up again, twice over the same text: no tile is painted a second
    # time. How far a push carries depends on the frame rate, so an up pass may reach a tile not
    # shown before: the bound is the tiles shown, not the paints of the first pass
    shown = set(scrolled["info"]["tiles"])

    def look():
        still()
        xr_app.until(fresh, timeout=8000)
        now = scroll_of(page, cid)
        shown.update(now["info"]["tiles"])
        return now["pos"]

    for _ in range(2):
        for _ in range(4):
            stick(1)
            if look() < 1:
                break
        assert scroll_of(page, cid)["pos"] < 1
        stick(-1)
        look()
    after = paints_of(page, cid)
    assert after["staticPaints"] == before["staticPaints"], (before, after)
    assert after["dockPaints"] == before["dockPaints"], (before, after)
    new = shown - painted
    assert after["trPaints"] - before["trPaints"] <= len(new), (before, after, sorted(new))
    # a trigger grab drags the text like a touch screen and flings it on release
    pos0 = scroll_of(page, cid)["pos"]
    body = {**hit, "area": "body"}
    point(body, [0, 0, -1])
    page.evaluate("window.__xr.ev({ t: 'tdown', hand: 'mouse', now: Date.now() })")
    c = chat["pos"]
    for k in range(12):
        y = c[1] - 0.25 + k * 0.03  # the hand moves up: later text comes in
        d = [c[0] - origin[0], y - origin[1], c[2] - origin[2]]
        n = math.hypot(*d)
        point(body, [v / n for v in d])
        page.wait_for_timeout(16)
    page.evaluate("window.__xr.ev({ t: 'tup', hand: 'mouse', now: Date.now() })")
    xr_app.until(f"window.__xr.chatScroll({json.dumps(cid)}).grab === null")
    assert scroll_of(page, cid)["pos"] < pos0 - 50, pos0


def test_a_long_chat_shows_all_its_text_from_above_and_below(xr_app_full):
    """The transcript tiles and the dock are drawn after their panel whatever the view; with the
    panel's own render order a tile that sorted behind it was painted over by the background."""
    app = xr_app_full
    page = app.page
    cid = long_chat(app)
    chat = panel(page, cid)
    info = scroll_of(page, cid)["info"]
    c, q = chat["pos"], chat["rot"]
    normal, up = qrot(q, [0, 0, 1]), qrot(q, [0, 1, 0])
    seen = {}
    for name, dy in (("below", -0.55), ("above", 0.55), ("level", 0.0)):
        origin = [c[i] + normal[i] * 1.1 + up[i] * dy for i in range(3)]
        page.evaluate("([pos, frm]) => window.__xr.lookAt(pos, null, frm)", [c, origin])
        page.wait_for_timeout(150)
        span = info["viewBot"] - info["viewTop"]
        bands = [info["viewTop"] + f * span for f in (0.1, 0.5, 0.9)] + [1142]  # + the dock
        seen[name] = [bright_in_band(page, chat, vy) for vy in bands]
        shot(page, "long-chat-" + name)
    for name, bands in seen.items():
        assert all(b >= 3 for b in bands), (name, seen)
    page.evaluate("window.__xr.lookAt(null)")


# what Chromium does to a 2D canvas under GPU memory pressure: the context is lost, the bitmap
# blank, every draw a no-op
LOSE_CANVASES = """(cid) => {
  const cs = window.__xr.panelCanvases(cid);
  const proto = CanvasRenderingContext2D.prototype;
  for (const c of cs) {
    const x = c.getContext('2d');
    for (const k of Object.getOwnPropertyNames(proto)) {
      const d = Object.getOwnPropertyDescriptor(proto, k);
      if (!d || typeof d.value !== 'function' || k === 'constructor' || k === 'measureText'
        || k.startsWith('create') || k.startsWith('get')
        || (k.startsWith('is') && k !== 'isContextLost')) continue;
      x[k] = k === 'isContextLost' ? () => true : () => {};
    }
    const w = c.width; c.width = 0; c.width = w;   // blank
    c.dispatchEvent(new Event('contextlost'));
  }
  return cs.length;
}"""

RESTORE_CANVASES = """(cid) => {
  for (const c of window.__xr.panelCanvases(cid)) {
    const x = c.getContext('2d');
    for (const k of Object.keys(x)) delete x[k];
    c.dispatchEvent(new Event('contextrestored'));
  }
}"""


def test_a_chat_whose_canvases_lose_their_context_never_goes_blank(xr_app):
    """A lost canvas is blank and drawing on it does nothing, and the next repaint uploaded that
    blank bitmap over the panel's texture. Nothing is uploaded from a lost canvas (the GPU keeps
    the last pixels) and a restored canvas repaints at once."""
    page = xr_app.page
    cid = long_chat(xr_app)
    chat = panel(page, cid)
    page.evaluate("([pos]) => window.__xr.lookAt(pos, 1.3)", [chat["pos"]])
    page.wait_for_timeout(300)
    info = scroll_of(page, cid)["info"]
    mid_band = info["viewTop"] + 0.5 * (info["viewBot"] - info["viewTop"])

    def lit():
        return bright_in_band(page, chat, 30), bright_in_band(page, chat, mid_band)

    head0, text0 = lit()
    assert head0 >= 3 and text0 >= 3, (head0, text0)
    assert page.evaluate(LOSE_CANVASES, cid) >= 3
    # a repaint while lost: the agent's state changes (the header), so the static layer is drawn
    api_post(page, f"/api/agents/{IDLE}/send", {"text": "carry on"})
    xr_app.until(
        f"window.__xr.model().agents.some(a => a.id === {json.dumps(IDLE)}"
        " && a.state === 'working')",
        timeout=8000,
    )
    samples = [lit() for _ in range(3)]  # each sample is one render and a band of pixels
    # the header keeps its text; blank, it lost most of it
    assert all(h >= max(3, 0.6 * head0) and m >= 3 for h, m in samples), (
        "the chat went blank while its canvases were lost",
        head0,
        samples,
    )
    assert page.evaluate("id => window.__xr.panelLost(id)", cid)["lostSkips"] >= 1
    page.evaluate(RESTORE_CANVASES, cid)
    page.wait_for_timeout(300)
    assert page.evaluate("id => window.__xr.panelLost(id)", cid)["restores"] >= 1
    head2, text2 = lit()
    assert head2 >= max(3, 0.6 * head0) and text2 >= 3, (head0, head2, text2)
    page.evaluate("window.__xr.lookAt(null)")


def test_the_frame_breakdown_is_logged_every_5_s(xr_app):
    """A `perf` line every 5 s with the parts of a frame, paints and uploads per second; stats()
    keeps the last one."""
    page = open_preview(xr_app)
    hand_select(xr_app, IDLE)
    xr_app.until("window.__xr.log(200).some(l => / perf +frame /.test(l))", timeout=20000)
    lines = page.evaluate("window.__xr.log(200)")
    line = next(x for x in reversed(lines) if " perf " in x and "frame " in x)
    for key in ("update", "panels", "physics", "scene", "render", "paints/s", "uploads/s"):
        assert key in line, line
    perf = page.evaluate("window.__xr.stats().perf")
    assert perf and perf["frame"] >= 0 and "uploadsPerS" in perf, perf


@pytest.fixture
def crowd_app(plugin_env, open_page):
    """A still fleet of 400 quiet agents (and their subagents) besides the fixture's own."""
    args = ("--fixture", "--seed", "0", "--clock", "manual", "--crowd", "400")
    with web.ServerProcess(*args, env=plugin_env) as server:
        page = open_page(
            server, "/x/xr/", viewport={"viewport": xrtime.XR_VIEWPORT_FULL}, scheme="dark"
        )
        yield App(page, server)
        page.close()  # before its server stops: the open event stream would log a refused reconnect


@pytest.mark.timeout(400)
def test_a_400_agent_fleet_stays_in_the_draw_call_budget_and_bodies_do_not_grow(crowd_app):
    """Most of the fleet in one group, two small groups beside it: few draw calls, physics bodies
    for groups only, and a huge sphere that stays small with small orbs."""
    app = crowd_app
    page = open_preview(app)
    app.until("window.__xr.model().agents.length > 100", timeout=30000)
    fleet = page.evaluate("fetch('/api/fleet').then(r => r.json())")["cards"]
    ids = [c["ref"] for c in fleet if c.get("main", True) and c.get("state") != "dead"]
    assert len(ids) >= 400, len(ids)
    big_ids = ids[:330]
    for start in range(0, len(big_ids), 200):  # the most ids one call takes
        revision = page.evaluate("fetch('/api/groups').then(r => r.json()).then(g => g.rev)")
        op = {"op": "set", "ids": big_ids[start : start + 200], "group": "g-docs"}
        res = api_post(page, "/api/groups", {**op, "expect_rev": revision})
        assert "error" not in res, res
    app.until(
        "window.__xr.model().groups.some(g => g.id === 'g-docs' && g.count >= 250)", timeout=30000
    )
    page.wait_for_timeout(3000)
    stats = page.evaluate("window.__xr.stats()")
    info = page.evaluate("window.__xr.debugInfo().fleet")
    model = page.evaluate("window.__xr.model()")
    big = next(g for g in model["groups"] if g["id"] == "g-docs")
    assert stats["drawCalls"] <= 40, stats
    assert info["agents"] == len(model["agents"]) <= 300, info
    # physics bodies are groups (and pulled objects), never agents
    assert info["bodies"] == len(model["groups"]) <= 40, info
    assert big["r"] <= 0.75 + 1e-9
    assert min(a["r"] for a in model["agents"] if a["gid"] == "g-docs") < 0.05  # crowded orbs
    page.evaluate("pos => window.__xr.lookAt(pos, 1.6)", big["pos"])
    page.wait_for_timeout(500)
    shot(page, "400-agents")
