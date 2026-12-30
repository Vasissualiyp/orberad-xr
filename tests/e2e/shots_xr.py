"""Screenshots of the desktop preview, to look at: `python -m e2e.shots_xr OUTDIR [space]` from
tests/, in the environment of the browser tests. The whole fleet, one selected group, an agent that
needs you (close up), a hovered agent, a chat, the Debug panel, the menu and lite mode; `space`
shoots the arc of groups from above, pulled objects, empty groups and the glass over a bright
stand-in camera instead. Everything is the fixture fleet of a server in a temporary home."""

import sys
import tempfile
from pathlib import Path

from agentctl_core.auth.pairing import Pairing
from agentctl_core.kernel.paths import Paths
from agentctl_core.testing import plugins, web
from agentctl_core.web.cmd import new_pairing
from playwright.sync_api import sync_playwright

from e2e.conftest import ROOT, WEBGL_ARGS
from e2e.roomkit import api_post
from e2e.test_page import until

CHAT = "box1/claude-fx18"

# the right hand points at a sphere and pulls the trigger
PICK = """([kind, id]) => {
  const xr = window.__xr, h = xr.hitAt(kind, id);
  xr.ev({ t: 'hover', hand: 'right', hit: h, ray: { origin: [0, 1.4, 0.3], dir: [0, 0, -1] } });
  xr.ev({ t: 'tdown', hand: 'right', now: Date.now() });
  xr.ev({ t: 'tup', hand: 'right', now: Date.now() + 40 });
  const none = { kind: 'none', id: null, point: null, dist: Infinity };
  xr.ev({ t: 'hover', hand: 'right', hit: none });
}"""


def look_at(page, pos, dist=None, stand=None):
    """Turn the preview camera towards a local point (and walk to `dist` metres from it, or stand
    at `stand`)."""
    page.evaluate("([p, d, s]) => window.__xr.lookAt(p, d, s)", [pos, dist, stand])
    page.wait_for_timeout(700)


def panel(page, kind):
    return next(x for x in page.evaluate("window.__xr.panels()") if x["kind"] == kind)


def fleet_shots(open_preview, out):
    page = open_preview("preview=1")
    page.screenshot(path=out / "xr-fleet.png")
    print("stats", page.evaluate("window.__xr.stats()"))
    model = page.evaluate("window.__xr.model()")
    needs = {
        a["gid"] for a in model["agents"] if a["state"] in ("needs_permission", "waiting_input")
    }
    group = next((g for g in model["groups"] if g["id"] in needs), model["groups"][0])
    look_at(page, group["pos"], 1.3)
    page.screenshot(path=out / "xr-needs-close.png")
    # hover: the orb grows, its rim brightens, the tag shows name, state and title
    agent = next(a for a in model["agents"] if a["gid"] == group["id"] and not a["master"])
    at = page.evaluate("id => window.__xr.screenOf(id)", agent["id"])
    page.mouse.move(at["x"], at["y"])
    page.wait_for_timeout(700)
    page.screenshot(path=out / "xr-hover.png")
    page.mouse.move(5, 5)
    page.evaluate(PICK, ["group", group["id"]])
    page.wait_for_timeout(900)
    page.screenshot(path=out / "xr-group-selected.png")
    look_at(page, None)
    page.evaluate(PICK, ["agent", CHAT])
    page.wait_for_timeout(1800)
    look_at(page, panel(page, "chat")["pos"], 1.05)
    page.screenshot(path=out / "xr-chat.png")
    page.evaluate("window.__xr.press('xr-menu', 'debug')")
    page.wait_for_timeout(1500)
    look_at(page, panel(page, "debug")["pos"], 1.1)
    page.screenshot(path=out / "xr-debug.png")
    look_at(page, panel(page, "menu")["pos"], 1.0)
    page.screenshot(path=out / "xr-menu.png")
    open_preview("preview=1&lite=1").screenshot(path=out / "xr-lite.png")


def space_shots(open_preview, out):
    page = open_preview("preview=1")
    for name in ("Paper boats", "Kite repair"):
        api_post(page, "/api/groups", {"op": "new", "name": name})
    page = open_preview("preview=1")
    page.evaluate("window.__xr.press('xr-menu', 'hide')")
    above = [0, 5.2, 3.6]
    look_at(page, [0, 1.3, -1.0], None, above)
    page.screenshot(path=out / "space-arc-above.png")
    look_at(page, None)
    look_at(page, [0, 1.7, -2], None, [0, 1.6, 0.6])
    page.screenshot(path=out / "space-arc-front.png")
    for side in ("left", "up"):
        page.evaluate("k => window.__xr.setSide(k)", side)
        look_at(page, [0, 1.3, -1.0], None, above)
        page.wait_for_timeout(800)
        page.screenshot(path=out / f"space-arc-{side}.png")
    page.evaluate("window.__xr.setSide('front')")
    look_at(page, None)  # the workspace is in front of the head: stand at the preview's spot first
    page.wait_for_timeout(1200)
    model = page.evaluate("window.__xr.model()")
    groups = sorted(model["groups"], key=lambda g: -g["count"])
    agent = next(a["id"] for a in model["agents"] if a["gid"] == groups[2]["id"])
    page.evaluate(
        "([a, b, c]) => { window.__xr.pull('group', a); window.__xr.pull('group', b);"
        " window.__xr.pull('agent', c); }",
        [groups[0]["id"], groups[1]["id"], agent],
    )
    page.wait_for_timeout(2500)
    look_at(page, [0, 1.3, 0.95], None, [0.35, 1.85, 2.6])
    page.screenshot(path=out / "space-workspace-three.png")
    beads = [g for g in model["groups"] if g["bead"]]
    print("beads", [(g["name"], g["r"]) for g in beads])
    if beads:
        x, y, z = beads[0]["pos"]
        look_at(page, beads[0]["pos"], None, [x * 0.55, y + 0.15, z * 0.55 + 0.5])
        page.screenshot(path=out / "space-beads.png")
    master = next((a for a in model["agents"] if a.get("shape") == "octa"), None)
    if master:
        look_at(page, master["pos"], 0.8)
        page.screenshot(path=out / "space-master-octa.png")
    page = open_preview("preview=1&camera=1")
    page.evaluate("window.__xr.press('xr-menu', 'hide')")
    group = max(page.evaluate("window.__xr.model()")["groups"], key=lambda g: g["count"])
    look_at(page, group["pos"], 1.4)
    page.screenshot(path=out / "space-glass-camera.png")
    look_at(page, None)
    page.screenshot(path=out / "space-glass-camera-wide.png")


def main(out, *extra):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    home = plugins.home_with(ROOT, Path(tempfile.mkdtemp(prefix="xr-shots-")) / "actl-home")
    env = {"ACTL_HOME": str(home)}
    with (
        web.ServerProcess("--fixture", "--seed", "0", env=env) as server,
        sync_playwright() as driver,
    ):
        browser = driver.chromium.launch(args=WEBGL_ARGS)
        url = server.url.rstrip("/")

        def open_preview(query):
            context = browser.new_context(
                viewport={"width": 1600, "height": 1000}, color_scheme="dark"
            )
            page = context.new_page()
            link = new_pairing(Pairing(Paths.from_env(env)), url, name="", role="owner")["link"]
            page.goto(link)
            page.wait_for_url("**/app/**")
            page.goto(url + "/x/xr/?" + query)
            until(page, "!!(window.__xr && window.__xr.ready)")
            until(page, "window.__xr.model().agents.length > 0")
            page.wait_for_timeout(1500)
            return page

        (space_shots if "space" in extra else fleet_shots)(open_preview, out)
        browser.close()


if __name__ == "__main__":
    main(*sys.argv[1:])
