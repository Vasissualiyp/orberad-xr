"""Panels in the hands: both grips resize a chat, the menu and Debug; the grips and the rays of
both hands move, turn and resize a chat without a jump; one grip and the stick carry it."""

import json
import math

import pytest

from e2e import xrtime
from e2e.livekit import (
    add,
    angle_diff,
    axes,
    beside,
    dot,
    fire,
    frames_run,
    hands,
    live,
    move_both,
    near_both,
    norm,
    open_chat,
    panel,
    panel_pose,
    panel_when,
    saved_panel,
    sub,
    two_grip_resize,
    yaw_of,
)
from e2e.roomkit import aim_pose, hand_select, pose, qrot
from e2e.xrapp import IDLE, chat_panel, open_preview

pytestmark = pytest.mark.e2e


def panel_prefs(page):
    return json.loads(page.evaluate("localStorage.getItem('xr-prefs')"))


def panel_axes(chat):
    """Out of the panel, to its right, up it."""
    return (
        qrot(chat["rot"], [0, 0, 1]),
        qrot(chat["rot"], [1, 0, 0]),
        qrot(chat["rot"], [0, 1, 0]),
    )


def test_both_grips_resize_a_chat_exactly_keep_its_text_sharp_and_save_the_size(xr_app):
    """One hand holds a chat, the other grips: the distance of the hands sets the width (aspect
    kept, no lag), the panel is re-rasterised at more pixels, and size and place are saved."""
    page = live(xr_app, menu=True)
    cid, chat = open_chat(xr_app)
    c, w0, px0 = chat["pos"], chat["width"], chat["px"]
    _, at = beside(page, cid)
    hands(page, pose(*at(-0.15)), pose(*at(0.15)))
    near_both(xr_app, cid)
    fire(page, 1, "squeezestart")  # the right hand takes the chat
    xr_app.until("!!window.__xr.near().grabs.right")
    fire(page, 0, "squeezestart")  # the left grips too: a resize
    xr_app.until("!!window.__xr.panelResize()", timeout=4000)
    assert not page.evaluate("window.__xr.near().grabs.right"), (
        "the one-hand grab became the resize"
    )
    move_both(page, pose(*at(-0.15)), pose(*at(-0.3)), pose(*at(0.15)), pose(*at(0.3)), 200)
    page.wait_for_timeout(500)
    st = page.evaluate("window.__xr.panelResize()")
    assert abs(st["last"]["width"] - 2 * w0) < 0.02, st  # exactly the ratio of the hand distances
    assert abs(st["last"]["height"] - 2 * w0 * 1.25) < 0.03, st
    mid = panel(page, cid)
    assert abs(mid["width"] - 2 * w0) < 0.02 and mid["px"] == px0, (mid, px0)  # no re-raster yet
    fire(page, 0, "squeezeend")
    xr_app.until(  # rasterised at more pixels on release
        f"window.__xr.panels().some(x => x.id === {json.dumps(cid)} && x.px > {px0})", timeout=4000
    )
    xr_app.until("window.__xr.pending() === 0", timeout=20000)
    page.wait_for_timeout(300)
    saved = saved_panel(page, cid)
    assert abs(saved["size"][0] - 2 * w0) < 0.02, saved
    assert abs(saved["size"][1] - 2 * w0 * 1.25) < 0.03, saved
    assert math.dist(saved["place"]["pos"], c) < 0.05, (saved["place"], c)  # the midpoint stayed
    fire(page, 1, "squeezeend")
    # far apart: clamped at 2.4 m wide (3 m high, the server's limit)
    hands(page, pose(*at(-0.15)), pose(*at(0.15)))
    page.wait_for_timeout(300)
    fire(page, 1, "squeezestart")
    fire(page, 0, "squeezestart")
    xr_app.until("!!window.__xr.panelResize()", timeout=4000)
    move_both(page, pose(*at(-0.15)), pose(*at(-1.5)), pose(*at(0.15)), pose(*at(1.5)), 150)
    page.wait_for_timeout(300)
    assert page.evaluate("window.__xr.panelResize().last.width") == 2.4
    fire(page, 1, "squeezeend")
    fire(page, 0, "squeezeend")
    xr_app.until("window.__xr.pending() === 0", timeout=20000)
    page.wait_for_timeout(300)
    assert saved_panel(page, cid)["size"] == [2.4, 3.0]


def test_both_grips_resize_the_menu_and_its_width_is_kept_per_device(xr_app):
    """The menu is a panel: both grips resize it like a chat, exactly by the ratio of the hand
    distances."""
    page = live(xr_app, menu=True)
    place = page.evaluate("window.__xr.menuPlace()")
    w0 = page.evaluate("window.__xr.menuWidth()")
    c, q = place["pos"], place["rot"]
    normal, right = qrot(q, [0, 0, 1]), qrot(q, [1, 0, 0])

    def at(k):
        return add(add(c, normal, 0.04), right, k)

    hands(page, pose(*at(-0.15)), pose(*at(0.15)))
    near_both(xr_app, "xr-menu")
    fire(page, 1, "squeezestart")
    fire(page, 0, "squeezestart")
    xr_app.until("!!window.__xr.panelResize()", timeout=4000)
    assert page.evaluate("window.__xr.panelResize().kind") == "menu"
    move_both(page, pose(*at(-0.15)), pose(*at(-0.3)), pose(*at(0.15)), pose(*at(0.3)), 200)
    page.wait_for_timeout(400)
    assert abs(page.evaluate("window.__xr.menuWidth()") - 2 * w0) < 0.02
    fire(page, 0, "squeezeend")
    fire(page, 1, "squeezeend")
    assert abs(panel_prefs(page)["menuW"] - 2 * w0) < 0.02
    # symmetric hands 4 cm in front of the menu: in its plane the centre stayed (the rays' hits
    # spread about their midpoint), and the plane never moves along its normal
    d = sub(page.evaluate("window.__xr.menuPlace()")["pos"], c)
    along = dot(d, normal)
    assert math.hypot(*add(d, normal, -along)) < 0.03 and abs(along) < 0.003, (d, along)


def drawn_and_not_blank(page, pid, min_px):
    """The panel's canvas was rasterised for the new size and holds a picture."""
    sizes = page.evaluate("id => window.__xr.panelCanvases(id).map(c => [c.width, c.height])", pid)
    assert sizes and sizes[0][0] >= min_px, sizes
    lit = page.evaluate(
        """id => { const c = window.__xr.panelCanvases(id)[0], x = c.getContext('2d');
          const d = x.getImageData(0, 0, c.width, Math.min(c.height, 200)).data; let n = 0;
          for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 0) n++; return n; }""",
        pid,
    )
    assert lit > 20, "the page is drawn, not blank"
    assert page.evaluate("id => window.__xr.panelLost(id)", pid)["lostSkips"] == 0


def open_debug_alone(app):
    page = live(app, menu=True)
    page.evaluate("window.__xr.press('xr-menu', 'debug')")
    app.until("!!window.__xr.panelPose('xr-debug')", timeout=4000)
    page.evaluate("window.__xr.press('xr-menu', 'hide')")
    return page


def test_both_grips_resize_the_debug_panel_it_is_re_rastered_and_remembered(xr_app):
    """Debug is a page like any other: both grips scale it by the ratio of the hand distances,
    its raster grows (crisp, not blank), and the width is kept per panel on this device."""
    page = open_debug_alone(xr_app)
    res = two_grip_resize(xr_app, "xr-debug")
    assert res["kind"] == "debug"
    assert abs(res["after"] - 2 * res["w0"]) < 0.03, res
    assert abs(panel_prefs(page)["panelW"]["xr-debug"] - res["after"]) < 0.01
    drawn_and_not_blank(page, "xr-debug", 2560)
    page.evaluate("window.__xr.press('xr-debug', 'close')")
    xr_app.until("!window.__xr.panelPose('xr-debug')", timeout=4000)
    page.evaluate("window.__xr.press('xr-menu', 'debug')")
    xr_app.until("!!window.__xr.panelPose('xr-debug')", timeout=4000)
    assert abs(panel_pose(page, "xr-debug")["width"] - res["after"]) < 0.01


def test_both_grips_shrink_the_debug_panel_no_further_than_its_floor(xr_app):
    open_debug_alone(xr_app)
    res = two_grip_resize(xr_app, "xr-debug", factor=0.1)
    assert abs(res["after"] - 0.4) < 0.01, res


def test_two_grips_by_the_ray_resize_a_chat_without_a_jump_and_one_grip_carries_it_on(xr_app):
    """Both rays on a chat from half a metre away: at the second grip the window moves by
    nothing; the hands carried together carry it by the same vector; then one grip lets go and the
    other hand carries the window on."""
    page = live(xr_app)
    cid, chat = open_chat(xr_app)
    c, w0 = chat["pos"], chat["width"]
    n, r, u = panel_axes(chat)

    def spot(kx, ky):
        return add(add(c, r, kx), u, ky)

    ha = add(add(add(c, n, 0.55), r, -0.05), u, -0.3)
    hb = add(add(add(c, n, 0.5), r, 0.25), u, -0.25)
    ta, tb = spot(-0.25, 0.2), spot(0.3, -0.1)
    hands(page, aim_pose(ha, ta), aim_pose(hb, tb))
    page.wait_for_timeout(400)
    mesh0 = panel(page, cid)["meshPos"]
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(150)
    fire(page, 0, "squeezestart")
    xr_app.until("!!window.__xr.panelResize()", timeout=4000)
    page.wait_for_timeout(200)
    held = panel(page, cid)
    assert math.dist(held["meshPos"], mesh0) < 0.001, (mesh0, held)  # not a millimetre
    assert abs(held["width"] - w0) < 0.001, held

    def up(p):
        return add(p, [0, 1, 0], 0.2)

    # the hands carried together 0.2 m up: the window goes up 0.2 m, the same size
    move_both(
        page,
        aim_pose(ha, ta),
        aim_pose(up(ha), up(ta)),
        aim_pose(hb, tb),
        aim_pose(up(hb), up(tb)),
        300,
    )
    page.wait_for_timeout(300)
    moved = panel(page, cid)
    assert abs(moved["meshPos"][1] - mesh0[1] - 0.2) < 0.01, (mesh0, moved)
    assert abs(moved["meshPos"][0] - mesh0[0]) < 0.01, (mesh0, moved)
    assert abs(moved["width"] - w0) < 0.005, moved
    # one grip lets go: the right hand carries the window on (a near grab of the panel)
    fire(page, 0, "squeezeend")
    xr_app.until(
        "(() => { const g = window.__xr.near().grabs.right; return !window.__xr.panelResize()"
        f" && !!g && g.kind === 'panel' && g.id === {json.dumps(cid)}; }})()",
        timeout=4000,
    )
    fire(page, 1, "squeezeend")
    xr_app.until("window.__xr.pending() === 0", timeout=8000)
    xr_app.until(f"!window.__xr.tweening({json.dumps(cid)})", timeout=4000)
    fin = panel(page, cid)
    assert abs(fin["pos"][1] - c[1] - 0.2) < 0.02, (c, fin)


def two_rays_on(app, ha, hb, ga, gb):
    """Both rays on a chat (right first), both grips."""
    page = app.page
    hands(page, aim_pose(ha, ga), aim_pose(hb, gb))
    page.wait_for_timeout(400)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(120)
    fire(page, 0, "squeezestart")
    app.until("!!window.__xr.panelResize()", timeout=4000)


def test_a_chat_resized_by_two_rays_follows_the_midpoint_of_their_hits_on_its_plane(xr_app):
    """The hands stay where they are and turn so that the hits move 0.15 m right: the window
    moves 0.15 m right in its plane, the middle of its bottom edge at the midpoint of the hits.
    Then the hits spread 2x about it: twice as wide, the bottom-edge midpoint still there, and the
    plane never moves along its normal."""
    page = live(xr_app)
    cid, chat = open_chat(xr_app)
    c, w0 = chat["pos"], chat["width"]
    n, r, u = panel_axes(chat)
    h0 = w0 * 1.25

    def spot(kx, ky):
        return add(add(c, r, kx), u, ky)

    def right_of(point, k):
        return add(point, r, k)

    ha = add(add(add(c, n, 0.6), r, -0.1), u, -0.2)
    hb = add(add(add(c, n, 0.55), r, 0.15), u, -0.25)
    bl, br = spot(-w0 / 2 + 0.02, -h0 / 2 + 0.02), spot(w0 / 2 - 0.02, -h0 / 2 + 0.02)
    two_rays_on(xr_app, ha, hb, bl, br)
    move_both(
        page,
        aim_pose(ha, bl),
        aim_pose(ha, right_of(bl, 0.15)),
        aim_pose(hb, br),
        aim_pose(hb, right_of(br, 0.15)),
        300,
    )
    page.wait_for_timeout(350)
    at = panel(page, cid)
    d = sub(at["meshPos"], c)
    assert abs(dot(d, r) - 0.15) < 0.01 and abs(dot(d, u)) < 0.01, (c, at)
    assert abs(dot(d, n)) < 0.002 and abs(at["width"] - w0) < 0.005, at
    # spread the hits 2x about their midpoint: twice as wide, the bottom-edge midpoint stays
    centre = [(bl[i] + br[i]) / 2 for i in range(3)]
    mid = right_of(centre, 0.15)
    bl2 = add(mid, sub(bl, centre), 2)
    br2 = add(mid, sub(br, centre), 2)
    move_both(
        page,
        aim_pose(ha, right_of(bl, 0.15)),
        aim_pose(ha, bl2),
        aim_pose(hb, right_of(br, 0.15)),
        aim_pose(hb, br2),
        300,
    )
    page.wait_for_timeout(350)
    at = panel(page, cid)
    assert abs(at["width"] - 2 * w0) < 0.01, at
    bottom_mid = add(at["meshPos"], u, -at["width"] * 1.25 / 2)
    # the grabbed points sat 2 cm above the edge; that offset doubled too
    want = add(mid, u, -0.02 * 2)
    assert math.dist(bottom_mid, want) < 0.01, (bottom_mid, want)
    fire(page, 0, "squeezeend")
    fire(page, 1, "squeezeend")


def turned(p, c, a):
    """`p` turned by `a` about the vertical through `c`."""
    x, z = p[0] - c[0], p[2] - c[2]
    return [
        c[0] + x * math.cos(a) + z * math.sin(a),
        p[1],
        c[2] - x * math.sin(a) + z * math.cos(a),
    ]


def test_two_rays_resize_a_chat_and_turning_round_carries_it_with_its_grab_points(xr_app):
    """Both grips on a chat by the ray, then the user turns 90 degrees about themselves (hands
    and rays turned with the body): the chat yaws with them about the user, keeps its size, and
    its two grab points move with it, still under the rays; nothing moved at the grab."""
    page = live(xr_app)
    cid, chat = open_chat(xr_app)
    c, q, w0 = chat["pos"], chat["rot"], chat["width"]
    n, r, u = panel_axes(chat)
    h0 = w0 * 1.25

    def spot(kx, ky):
        return add(add(c, r, kx), u, ky)

    ha = add(add(add(c, n, 0.6), r, -0.15), u, -0.2)
    hb = add(add(add(c, n, 0.55), r, 0.15), u, -0.25)
    ga, gb = spot(-w0 / 4, h0 / 4), spot(w0 / 4, h0 / 5)  # grabbed in the top half
    two_rays_on(xr_app, ha, hb, ga, gb)
    page.wait_for_timeout(150)
    assert math.dist(panel(page, cid)["meshPos"], c) < 0.002  # no jump
    user = [0.0, 1.6, 0.0]
    for deg in (45, 90):
        a = math.radians(deg)
        hands(
            page,
            aim_pose(turned(ha, user, a), turned(ga, user, a)),
            aim_pose(turned(hb, user, a), turned(gb, user, a)),
        )
        want = turned(c, user, a)
        at = panel_when(
            page, cid, f"Math.hypot(x.meshPos[0] - {want[0]}, x.meshPos[2] - {want[2]}) < 0.02"
        )
        assert math.dist(at["meshPos"], want) < 0.02, (deg, at["meshPos"], want)
        assert angle_diff(yaw_of(at["rot"]), yaw_of(q) + a) < 0.03, (deg, at["rot"])
        assert abs(at["width"] - w0) < 0.01, at
        grab = page.evaluate("window.__xr.panelResize().last.grab")
        assert math.dist(grab[1], turned(ga, user, a)) < 0.02, (deg, grab)
        assert math.dist(grab[0], turned(gb, user, a)) < 0.02, (deg, grab)
    fire(page, 0, "squeezeend")
    fire(page, 1, "squeezeend")


def test_a_held_chat_moves_as_the_real_window_and_the_stick_moves_or_scales_it(xr_app):
    """A chat carried by the grip is the real window (no ghost); it turns with the ray and its
    grabbed spot stays under the ray; grip and stick up is farther along the ray at the same size;
    grip, trigger and stick up is bigger at the same distance, both about the grabbed spot; the
    drop keeps it exactly where it is drawn."""
    page = open_preview(xr_app)
    hand_select(xr_app, IDLE)
    cid = chat_panel(xr_app, IDLE)["id"]
    pose0 = panel_pose(page, cid)
    pos, w0 = pose0["pos"], pose0["width"]
    o = [0, 1.6, 1.8]
    grab = [pos[0], pos[1] + w0 * 1.25 / 4, pos[2]]  # the top half
    dist = math.dist(o, grab)
    d0 = norm(sub(grab, o))
    hit = {
        "kind": "button",
        "id": cid + ":header",
        "panel": cid,
        "button": "header",
        "point": grab,
        "dist": dist,
        "center": pos,
    }

    def point(direction, over=None):
        page.evaluate(
            "([h, o, d]) => window.__xr.ev({ t: 'hover', hand: 'right', hit: h,"
            " ray: { origin: o, dir: d } })",
            [{**hit, **(over or {})}, o, direction],
        )

    def event(t, **more):
        page.evaluate("e => window.__xr.ev(e)", {"t": t, "hand": "right", **more})

    point(d0)
    event("squeezestart")
    page.wait_for_timeout(50)
    assert math.dist(panel_pose(page, cid)["pos"], pos) < 2e-3, "no jump at the press"
    d1 = norm([d0[0] + 0.25, d0[1], d0[2]])
    point(d1, {"kind": "none"})
    page.wait_for_timeout(100)
    assert page.evaluate("window.__xr.ghost('right')") is None, "no ghost for a chat"
    mid = panel_pose(page, cid)
    turn = math.atan2(-d1[0], -d1[2]) - math.atan2(-d0[0], -d0[2])
    assert abs(angle_diff(yaw_of(mid["rot"]), yaw_of(pose0["rot"])) - abs(turn)) < 0.01
    under = add(o, d1, dist)
    top = add(mid["pos"], [0, 1, 0], 0.25 * w0 * 1.25)
    assert math.dist(top, under) < 0.01, (top, under)  # the grabbed spot is under the ray

    def grabbed():
        return page.evaluate("window.__xr.panelGrabs().right")

    def stick(n, x, dt):
        for _ in range(n):
            event("stick", x=x, y=-1, dt=dt)

    g0 = grabbed()
    stick(5, 0.4, 0.05)  # grip and stick up: farther, the same size
    g1 = grabbed()
    assert g1["push"] > g0["push"] + 0.2 and abs(g1["width"] - w0) < 1e-6, (g0, g1)
    page.evaluate("window.__xr.ev({ t: 'tdown', hand: 'right', now: Date.now() })")
    stick(5, 0, 0.1)  # with the trigger: bigger, the same distance
    g2 = grabbed()
    assert abs(g2["push"] - g1["push"]) < 1e-9 and g2["width"] > w0 * 1.15, (g1, g2)
    page.wait_for_timeout(100)
    big = panel_pose(page, cid)
    on_ray = add(o, d1, dist + g2["push"])
    spot = add(big["pos"], [0, 1, 0], 0.25 * big["width"] * 1.25)
    assert math.dist(spot, on_ray) < 0.01, (spot, on_ray)
    page.evaluate("window.__xr.ev({ t: 'tup', hand: 'right', now: Date.now() })")
    event("squeezeend")
    page.wait_for_timeout(400)
    end = panel(page, cid)
    assert math.dist(end["meshPos"], big["pos"]) < 1e-3, end  # stays and is saved where drawn
    assert math.dist(end["pos"], big["pos"]) < 1e-3, end


def test_a_held_chat_turns_with_the_ray_the_stick_works_in_both_layouts_and_no_jumps(xr_app):
    """Through the headset input path: nothing moves at the grip; the ray yaws 35 degrees and the
    chat yaws with it; the stick (axes 0/1, then 2/3) moves it along the ray at the same width, and
    with the trigger held changes the width at the same distance; a second grip does not move it,
    letting one go hands it to the other without a jump; the release keeps and saves it where it
    is drawn."""
    page = live(xr_app)
    cid, _ = open_chat(xr_app)
    pose0 = panel_pose(page, cid)
    o = [0.15, 1.35, -0.1]
    spot = [pose0["pos"][0] + 0.1, pose0["pos"][1] + 0.12, pose0["pos"][2]]
    hands(page, None, aim_pose(o, spot))
    page.wait_for_timeout(400)
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.panelGrabs().right", timeout=4000)
    page.wait_for_timeout(100)
    now = panel_pose(page, cid)
    assert math.dist(now["pos"], pose0["pos"]) < 2e-3, "no jump at the press"
    yaw0 = yaw_of(now["rot"])
    d0 = norm(sub(spot, o))
    a35 = math.radians(35)
    d1 = [
        d0[0] * math.cos(a35) + d0[2] * math.sin(a35),
        d0[1],
        -d0[0] * math.sin(a35) + d0[2] * math.cos(a35),
    ]
    hands(page, None, aim_pose(o, add(o, d1)))
    frames_run(page, 2)  # the hand's matrices update at a frame's render: the next one moves it
    page.wait_for_timeout(300)
    after_turn = panel_pose(page, cid)
    assert abs(angle_diff(yaw_of(after_turn["rot"]), yaw0) - a35) < 0.02, "yaws with the ray"

    def grabbed():
        return page.evaluate("window.__xr.panelGrabs().right")

    width = grabbed()["width"]
    # once a 4-axis pad's stick was seen on 2/3, 0/1 are its touchpad or D-pad and never take the
    # stick back, so the 0/1 layout is tried first
    for layout in ([0, -1, 0, 0], [0, 0, 0, -1]):
        before = grabbed()
        axes(page, 1, layout)
        page.wait_for_timeout(300)
        axes(page, 1, [0, 0, 0, 0])
        after = grabbed()
        assert after["push"] > before["push"] + 0.1, (layout, before, after)
        assert abs(after["width"] - width) < 1e-6, (layout, before, after)
    assert any("panel stick dist" in ln for ln in page.evaluate("window.__xr.log(60)"))
    before = grabbed()
    pad = "([a, b]) => window.__xrmockPad(1, { axes: a, buttons: { 0: b } })"
    page.evaluate(pad, [[0, 0, 0, -1], True])  # both in one call: no frame with the stick alone
    page.wait_for_timeout(300)
    page.evaluate(pad, [[0, 0, 0, 0], False])
    after = grabbed()
    assert after["width"] > before["width"] * 1.05, (before, after)
    assert abs(after["push"] - before["push"]) < 1e-9, (before, after)
    # the second grip on the moved chat: no jump
    held = panel_pose(page, cid)
    lo = [-0.2, 1.35, -0.1]
    lspot = [held["pos"][0] - 0.05, held["pos"][1] - 0.1, held["pos"][2]]
    xrtime.frames(page, 1)
    page.evaluate(
        "([a]) => { window.__xrmockPoses = [a, window.__xrmockPoses[1]]; }", [aim_pose(lo, lspot)]
    )
    page.wait_for_timeout(300)
    fire(page, 0, "squeezestart")
    xr_app.until("!!window.__xr.panelResize()", timeout=4000)
    page.wait_for_timeout(200)
    two = panel_pose(page, cid)
    assert math.dist(two["pos"], held["pos"]) < 0.01, ("the second grip did not move it", two, held)
    fire(page, 0, "squeezeend")  # the right carries on from its marker
    page.wait_for_timeout(200)
    one = panel_pose(page, cid)
    assert math.dist(one["pos"], two["pos"]) < 0.01, (one["pos"], two["pos"])
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(1500)  # the save and its echo
    end = panel_pose(page, cid)
    assert math.dist(end["pos"], one["pos"]) < 1e-3, ("stays where released", end["pos"], one)
    saved = next(x for x in page.evaluate("window.__xr.layout().panels") if x["id"] == cid)
    assert math.dist(saved["place"]["pos"], end["pos"]) < 2e-3
