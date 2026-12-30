"""What the room tests share: a made-up plugin with the sample kind and mode, the two mocks of an
immersive session with anchors, and the steps a person takes (start page, wizard, menu)."""

import json
import math
import shutil
import time
from pathlib import Path

import pytest
from agentctl_core.testing import browser, plugins
from playwright.sync_api import expect

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
XRMOCK = HERE / "xrmock.js"
XRROOMMOCK = HERE / "xrroommock.js"
SAMPLE = HERE.parent / "js" / "samplekind.mjs"
BASE = "/api/x/xr"
AGENT = "box1/claude-fx18"  # idle, in the group docs
W_POINTS = [[0.25, 0.0, -0.25], [1.25, 0.0, -0.25], [0.25, 0.0, -1.25]]
W4 = [*W_POINTS, [1.0, 0.8, -1.0]]
NAMES4 = ["Mark A", "Mark B", "Mark C", "Mark D"]
MOVED = {"origin": {"yaw": 0.5, "pos": [0.5, 0.0, -0.25]}, "features": ["local-floor"]}

# the plugin: a plant kind with a checked `leaves` count, and the flag that makes its layer attach
KIT = """
from pathlib import Path

from agentctl_core.kernel.contrib import AssetBundle

from actl_xr.points import RoomKind, SessionField, TuningRange


def plant(ext):
    return {"leaves": int(ext["leaves"])}


class Plugin:
    id = owner = "plantkit"
    requires = ("xr",)

    def register(self, api):
        static = str(Path(__file__).parent / "static")
        api.points.contribute(
            "core.assets", AssetBundle("plantkit", static, entries=("xr.js",), surface="xr.page")
        )
        api.points.contribute("xr.room_kinds", RoomKind("plantkit", "plant", check_ext=plant))
        api.points.contribute(
            "xr.session_fields", SessionField("plantkit", lambda ctx: {"watering": True})
        )
        api.points.contribute("xr.tuning", TuningRange("plantkit", "plants.leafCm", 1, 20))
"""

# the browser side: the sample kind and mode, with a layer that draws a green cone for each plant
# and leaves the input to the headset
XR_JS = """
import { sample } from './samplekind.js';

export function register(sdk) {
  const s = sample();
  window.__plant = s;
  let cones = [];
  const draw = (objects, ctx) => {
    const { THREE, parent } = s.apis.at(-1);
    for (const c of cones) parent.remove(c);
    cones = (ctx.aligned ? objects : []).map((o) => {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.1, 0.3, 24),
        new THREE.MeshBasicMaterial({ color: '#3ecf6e' }),
      );
      // the object's place is in the room; its lower end is the object's point
      cone.position.fromArray(o.pos).applyQuaternion(new THREE.Quaternion(...ctx.T.q));
      cone.position.add(new THREE.Vector3(...ctx.T.t)).y += 0.15;
      cone.name = o.id;
      parent.add(cone);
      return cone;
    });
  };
  // what is drawn: the id, and whether the cone and everything above it is shown
  window.__plantsDrawn = () => {
    const shown = (n) => !n || (n.visible && shown(n.parent));
    const inScene = (n) => (n.parent ? inScene(n.parent) : !!n.isScene);
    return cones.map((c) => ({ id: c.name, shown: inScene(c) && shown(c) }));
  };
  Object.assign(s.layer, {
    sync: draw,
    pick: () => null,
    onInput: () => false,
    claimGrip: () => false,
    stickClaim: () => null,
    onStick: () => false,
    // Back in its mode is the layer's to pass on to the mode
    onBack: () => {
      const api = s.apis[0];
      if (api.roomMode() !== 'garden') return false;
      api.modeBack();
      return true;
    },
    ghost: () => false,
    bindings: () => null,
    labels: () => null,
    // a test's own page, when it gives one
    hostPage: () => window.__plantPage || null,
    button: () => false,
    perf: () => null,
  });
  sdk.points.contribute('xr.room_kinds', s.item({ guardWrite: () => null }));
  sdk.points.contribute('xr.modes', s.mode({ panel: undefined, ...(window.__plantMode || {}) }));
  // a second kind and mode beside the plant one, for a test that goes from mode to mode
  if (window.__shed) {
    sdk.points.contribute(
      'xr.room_kinds',
      s.item({ kind: 'shed', menu: 'Shed', mode: 'shed', create: () => ({ sync() {} }) }),
    );
    sdk.points.contribute('xr.modes', s.mode({ id: 'shed', label: 'Shed', panel: undefined }));
  }
  // a slider of the plugin, for a test that sets its table
  if (window.__plantTable)
    sdk.points.contribute('xr.tuning', {
      table: 'PLANTS',
      values: window.__plantTable,
      rows: [['plants.leafCm', 'leafCm', 1, 20, 0.5, 'Leaf size (cm)', 'Plants']],
    });
  sdk.points.contribute('xr.actions', {
    id: 'mist',
    where: 'mode:garden',
    label: 'Mist',
    run: () => {
      window.__mist = (window.__mist || 0) + 1;
    },
  });
}
"""


def kit_tree(root):
    tree = plugins.make_tree(root, "plantkit", body=KIT, requires={"xr": "*"})
    static = tree / "src" / "actl_plantkit" / "static"
    static.mkdir()
    (static / "xr.js").write_text(XR_JS, encoding="utf-8")
    shutil.copy(SAMPLE, static / "samplekind.js")
    return tree


@pytest.fixture
def plugin_env(tmp_path):
    home = plugins.home_with([ROOT, kit_tree(tmp_path / "plantkit")], tmp_path / "actl-home")
    return {"ACTL_HOME": str(home)}


class App:
    def __init__(self, page, server):
        self.page, self.server = page, server
        self.url = server.url.rstrip("/")
        self.writes = []  # (method, path) of every request that is not a GET
        page.on("request", self._seen)

    def _seen(self, request):
        if request.method != "GET":
            self.writes.append((request.method, request.url.removeprefix(self.url)))

    def room_saves(self):
        return [p for _, p in self.writes if p.startswith(BASE + "/rooms/")]

    def room_writes(self):
        return [p for _, p in self.writes if p.startswith(BASE + "/room")]

    def until(self, js, timeout=8000):
        end = time.time() + timeout / 1000
        while time.time() < end:
            if self.page.evaluate(js):
                return True
            self.page.wait_for_timeout(80)
        raise AssertionError("timeout waiting for " + js)


def _app(server, open_page, role):
    page = open_page(server, "/x/xr/", role=role, viewport=browser.DESKTOP, scheme="dark")
    page.set_default_timeout(8000)
    return App(page, server)


@pytest.fixture
def room_app(server, open_page):
    return _app(server, open_page, "owner")


@pytest.fixture
def room_ro_app(server, open_page):
    return _app(server, open_page, "viewer")


def wait_frames(app, count=3, timeout=8000):
    """Wait until the session has run `count` more frames: on a loaded machine a fixed wait can pass
    without one, and what is read then is still the picture of before."""
    seen = app.page.evaluate("window.__xrmockStats().frames")
    app.until(f"window.__xrmockStats().frames >= {seen + count}", timeout=timeout)


def install_mock(app, xrmock=None, rooms=None):
    xcfg = {"xr": True, "vr": False, "ar": True, "live": True}
    xcfg.update(xrmock or {})
    rcfg = {"origin": {"yaw": 0.0, "pos": [0.0, 0.0, 0.0]}, "features": ["local-floor"]}
    rcfg.update(rooms or {})
    ctx = app.page.context
    ctx.add_init_script(
        script="try { if (!localStorage.getItem('__XRROOMS_CFG')) "
        f"localStorage.setItem('__XRROOMS_CFG', {json.dumps(json.dumps(rcfg))}); }} catch (e) {{}}"
    )
    ctx.add_init_script(script="window.__XRMOCK = " + json.dumps(xcfg) + ";")
    ctx.add_init_script(path=str(XRMOCK))
    ctx.add_init_script(
        script="window.__XRROOMS = JSON.parse(localStorage.getItem('__XRROOMS_CFG') || 'null');"
    )
    ctx.add_init_script(path=str(XRROOMMOCK))


def set_rooms_cfg(app, cfg):
    app.page.evaluate("c => localStorage.setItem('__XRROOMS_CFG', JSON.stringify(c))", cfg)


def open_start(app):
    # end the live mock sessions first: the frames queued behind them delay the navigation
    app.page.evaluate("() => (window.__xrmockSessions || []).forEach((s) => s.end && s.end())")
    app.page.goto(app.url + "/x/xr/", timeout=30000)
    app.until("!!document.querySelector('[data-testid=\"xr-rooms\"]')", timeout=10000)
    expect(app.page.get_by_test_id("xr-rooms")).to_be_visible()


def enter_ar(app, expect_rooms=True):
    p = app.page
    expect(p.get_by_test_id("xr-enter-ar")).to_be_enabled(timeout=8000)
    p.get_by_test_id("xr-enter-ar").click()
    app.until(
        "window.__xrboot && window.__xrboot.ready === true && window.__xr && window.__xr.ready",
        timeout=15000,
    )
    if expect_rooms:
        app.until("!!window.__xr.rooms", timeout=8000)


def leave(app):
    app.page.evaluate("window.__xr.press('xr-menu', 'exit')")
    expect(app.page.get_by_test_id("xr-preview")).to_be_visible(timeout=5000)


def api_xr(app):
    return app.page.evaluate("fetch('/api/x/xr/').then(r => r.json())")


ROOM_INPUTS = """() => Array.from(document.querySelectorAll('input[data-testid^="xr-room-r-"]'))
  .map(e => ({id: e.getAttribute('data-testid'), checked: e.checked}))"""


def create_room(app, name="Room A"):
    p = app.page
    before = {c["id"] for c in p.evaluate(ROOM_INPUTS)}
    p.get_by_test_id("xr-room-new").click()
    p.get_by_test_id("xr-room-name").fill(name)
    p.get_by_test_id("xr-room-create").click()
    end = time.time() + 8
    now = []
    while time.time() < end:
        now = p.evaluate(ROOM_INPUTS)
        for c in now:
            if c["id"] not in before and c["checked"]:
                return c["id"].removeprefix("xr-room-")
        p.wait_for_timeout(80)
    raise AssertionError(f"new room {name} did not appear checked in {now}")


def fetch_room(app, rid):
    data = api_xr(app)
    for room in [data.get("room"), *(data.get("rooms") or [])]:
        if room and room.get("id") == rid:
            return room
    return None


def wait_room(app, rid, pred, timeout=8000):
    end = time.time() + timeout / 1000
    last = None
    while time.time() < end:
        last = fetch_room(app, rid)
        try:
            if last and pred(last):
                return last
        except (KeyError, IndexError, TypeError):
            pass
        app.page.wait_for_timeout(100)
    raise AssertionError(f"room {rid} condition not met; last={last}")


def pose(x, y, z, yaw=0.0, pitch=0.0):
    """A controller pose as the mock takes it: 16 numbers, column major."""
    cy, sy, cp, sp = math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch)
    r = [[cy, sy * sp, sy * cp], [0, cp, -sp], [-sy, cy * sp, cy * cp]]
    columns = [[r[0][i], r[1][i], r[2][i], 0] for i in range(3)]
    return [*columns[0], *columns[1], *columns[2], x, y, z, 1]


def aim_pose(o, t):
    d = [t[i] - o[i] for i in range(3)]
    n = math.sqrt(sum(x * x for x in d))
    d = [x / n for x in d]
    return pose(*o, yaw=math.atan2(-d[0], -d[2]), pitch=math.asin(max(-1.0, min(1.0, d[1]))))


def set_poses(app, *poses):
    app.page.evaluate("ps => { window.__xrmockPoses = ps; }", list(poses))


def set_tip(app, pos):
    # the beam points at the floor: a trigger with a panel, sphere or agent under the beam belongs
    # to that target, so a capture needs a beam that hits nothing
    set_poses(app, pose(*pos, pitch=-1.2), None)


# Press the trigger only when the wizard would take it: its own steadyPoint says so for a press now
# (and a few ms later, when the capture reads the clock). A frame stall leaves a hole at the end of
# the capture window, which the wizard answers with "Hold still". Check and press are one task; the
# waiting is in the page, because under stalls the moment can be shorter than a poll from here.
PRESS_WHEN_READY_JS = """async (timeout) => {
  const at = performance.getEntriesByType('resource').map((e) => e.name)
    .find((n) => n.split('?')[0].endsWith('/rooms/layout.js'));
  const { steadyPoint } = await import(at);
  const end = Date.now() + timeout;
  let s, n;
  for (;;) {
    s = (window.__xr.rooms.wizard().st || {}).samples || [];
    n = Date.now();
    if (steadyPoint(s, n) && steadyPoint(s, n + 20)) break;
    if (n > end) return false;
    await new Promise((r) => setTimeout(r, 10));
  }
  // ms before the press of each sample the wizard held, then what the press did at once
  const ages = s.filter(x => n - x.t < 1000).map(x => n - x.t);
  window.__xrmockFire(0, 'selectstart'); window.__xrmockFire(0, 'selectend');
  window.__pressed = { ages, toasts: window.__xr.toasts(),
    // null once the press closed the wizard
    points: ((window.__xr.rooms.wizard().st || {}).points || []).length, tookMs: Date.now() - n };
  return true;
}"""


def press_when_ready(app, timeout=10000):
    if not app.page.evaluate(PRESS_WHEN_READY_JS, timeout):
        why = json.dumps(app.page.evaluate(WHY_NO_MARKER_JS))
        raise AssertionError(f"the wizard never was ready for a press: {why}")


def touch(app, pos, settle=480):
    set_tip(app, pos)
    app.page.wait_for_timeout(settle)
    press_when_ready(app)
    app.page.wait_for_timeout(120)


# why a capture press left no marker: what the wizard holds, what the beams hit, who owns the stick
WHY_NO_MARKER_JS = """() => {
  const x = window.__xr, w = x.rooms.wizard(), st = w.st || {};
  const s = st.samples || [];
  return {
    wizard: { active: w.active, mode: w.mode, stage: st.stage, tracked: st.tracked,
      points: (st.points || []).length, markers: w.markers.length },
    samples: s.length,
    newestAgeMs: s.length ? Date.now() - s[s.length - 1].t : null,
    pressed: window.__pressed,
    spot: s.length ? s[s.length - 1].pos : null,
    toasts: x.toasts(), hover: x.hover(), stick: [x.stickOwner('left'), x.stickOwner('right')],
    log: x.log(30),
  };
}"""


WIZ_BUTTON = {"create": "room-recal", "align": "room-align", "check": "room-check"}


def wait_wizard(app, mode, timeout=8000):
    """The wizard never starts by itself: open it like a person does, from Menu > Room."""
    if mode in WIZ_BUTTON and not app.page.evaluate("window.__xr.rooms.wizard().active"):
        app.page.evaluate("b => window.__xr.rooms.press('room', b)", WIZ_BUTTON[mode])
    app.until(
        "window.__xr.rooms.wizard().active === true && "
        f"window.__xr.rooms.wizard().mode === {json.dumps(mode)}",
        timeout=timeout,
    )


def do_calibrate(app, rid, mode="create", points=None):
    wait_wizard(app, mode)
    for i, pt in enumerate(points or W_POINTS):
        touch(app, pt)
        try:
            app.until(f"window.__xr.rooms.wizard().markers.length >= {i + 1}", timeout=4000)
        except AssertionError as e:
            why = json.dumps(app.page.evaluate(WHY_NO_MARKER_JS))
            raise AssertionError(f"point {i + 1} was not captured: {why}") from e
    app.page.evaluate("() => window.__xr.rooms.press('room', 'wiz-done')")
    if mode != "create":
        app.until("!!window.__xr.rooms.wizard().result", timeout=4000)
        app.page.evaluate("() => window.__xr.rooms.press('room', 'wiz-accept')")
    app.until("!window.__xr.rooms.wizard().active", timeout=4000)
    return wait_room(app, rid, lambda r: r.get("calib") and r["aligned"]["strategy"] == "calib")


def qrot(q, v):
    x, y, z, w = q
    vx, vy, vz = v
    tx = 2 * (y * vz - z * vy)
    ty = 2 * (z * vx - x * vz)
    tz = 2 * (x * vy - y * vx)
    return [
        vx + w * tx + (y * tz - z * ty),
        vy + w * ty + (z * tx - x * tz),
        vz + w * tz + (x * ty - y * tx),
    ]


def turn(frame, p):
    """`p` turned by frame['yaw'] about the vertical and moved by frame['pos']."""
    frame = frame or {}
    yaw = float(frame.get("yaw") or 0)
    pos = frame.get("pos") or [0, 0, 0]
    c, s = math.cos(yaw), math.sin(yaw)
    return [p[0] * c + p[2] * s + pos[0], p[1] + pos[1], -p[0] * s + p[2] * c + pos[2]]


def _origin(app):
    return app.page.evaluate("window.__XRROOMS.origin || {yaw:0,pos:[0,0,0]}")


def w_of_room_place(app, room_pos):
    """Where a room position is in the mock's world."""
    t = app.page.evaluate("window.__xr.rooms.T()")
    assert t is not None
    r = qrot(t["q"], room_pos)
    return turn(_origin(app), [r[i] + t["t"][i] for i in range(3)])


def w_of_local_place(app, local_pos):
    return turn(_origin(app), turn(app.page.evaluate("window.__xr.view()"), local_pos))


def dist(a, b):
    return math.dist(a, b)


def hand_select(app, ref, hand="right"):
    app.page.evaluate(
        """([ref, hand]) => {
          const xr = window.__xr;
          const h = xr.hitAt('agent', ref);
          xr.ev({ t: 'hover', hand, hit: h, ray: { origin: [0, 1.4, 0.3], dir: [0, 0, -1] } });
          xr.ev({ t: 'tdown', hand, now: Date.now() });
          xr.ev({ t: 'tup', hand, now: Date.now() + 40 });
        }""",
        [ref, hand],
    )


def api_post(page, path, body):
    """A write from a signed-in page, the way the page itself writes."""
    return page.evaluate(
        """([path, body]) => {
          const at = performance.getEntriesByType('resource').map((e) => e.name)
            .find((n) => n.split('?')[0].endsWith('/page/probe.js'));
          return import(at).then((m) => m.apiPost(path, body));
        }""",
        [path, body],
    )


def room_row(p):
    """the menu's Room row (a navRow `page-room`, label "Room", the state as a pill).
    `menuButtons` does not carry a row's sub/pill, so the pill is the product's own derivation
    (`roomState` in rooms/prompt.js + `roomRow` in menu/menu.js) from the server's room and the
    live alignment status; -> {btn, pill: {text, tone} | None, accent}"""
    btn = next(b for b in p.evaluate("window.__xr.menuButtons()") if b["id"] == "page-room")
    st = p.evaluate(
        """async () => {
          const at = (end) => performance.getEntriesByType('resource').map((e) => e.name)
            .find((n) => n.split('?')[0].endsWith(end));
          const L = await import(at('/rooms/prompt.js')), M = await import(at('/menu/menu.js'));
          const l = await (await fetch('/api/x/xr/')).json();
          const rs = L.roomState(l.room || null,
            window.__xr.rooms ? window.__xr.rooms.status().code : undefined);
          return { pill: M.roomRow({ label: rs.label }).pill, accent: rs.accent };
        }"""
    )
    return {"btn": btn, **st}


def aligned_room_session(room_app):
    """a room calibrated in one session, entered again in a new one with the same origin: the stored
    record says aligned"""
    install_mock(room_app, rooms={"features": ["local-floor", "anchors"], "persist": True})
    open_start(room_app)
    rid = create_room(room_app, "Room A")
    enter_ar(room_app)
    do_calibrate(room_app, rid, "create")
    leave(room_app)
    return rid


def room_press(app, button, page="room"):
    return app.page.evaluate("([pg, b]) => window.__xr.rooms.press(pg, b)", [page, button])
