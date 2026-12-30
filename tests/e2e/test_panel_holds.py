"""A panel held by a grip: the hand's tip picks nothing meanwhile, both grips and the stick zoom a
chat's content without changing its size, and the panel rolls with the controller unless a lock
button holds it upright."""

import json
import math

import pytest

from e2e.crystalkit import crystal_scene
from e2e.insidekit import cands
from e2e.livekit import (
    fire,
    hands,
    move,
    norm,
    open_chat,
    panel,
    panel_pose,
    press_panel,
    zoom_committed,
)
from e2e.roomkit import aim_pose, pose, qrot
from e2e.spherekit import GID, enter, pose_rpy, yaw_pitch

pytestmark = pytest.mark.e2e

GRABS = "window.__xr.panelGrabs()"
STICK = (
    "([hand, x, y, n]) => { for (let i = 0; i < n; i++)"
    " window.__xr.ev({ t: 'stick', hand, x, y, dt: 0.05 }); }"
)
# Menu offsets (share of its width) where a grip takes the panel: the header or a bare spot
SPOTS = (0.5, 0.45, 0.4, 0.55, 0.35, -0.45, -0.5)


def menu_shown(page):
    if not page.evaluate("!!window.__xr.menuPlace()"):
        press_panel(page, "xr-menu", "show")


def on_panel(hover):
    return hover.get("kind") == "panel" or (
        hover.get("kind") == "button" and str(hover.get("id")) == "header"
    )


def test_a_hand_that_holds_a_panel_picks_nothing_with_its_tip(xr_app):
    """While a grip holds a panel the controller tip targets no agent (no tip target, no name, no
    glass level from it); the empty hand still picks one with its tip."""
    # the group in the user space (inside an immersive sphere the menu is not drawn)
    page, _ = crystal_scene(xr_app, project=False)
    page.evaluate("window.__xr.menu().show()")  # the scene hid it
    page.wait_for_timeout(400)
    mp = panel_pose(page, "xr-menu")
    origin = [mp["pos"][0] + 0.1, mp["pos"][1] - 0.2, mp["pos"][2] + 0.8]
    got = None
    for dy in SPOTS:
        target = [mp["pos"][0], mp["pos"][1] + dy * mp["width"], mp["pos"][2]]
        hands(page, None, aim_pose(origin, target))
        page.wait_for_timeout(250)
        if on_panel((page.evaluate("window.__xr.hover()") or {}).get("right") or {}):
            got = target
            break
    assert got, "no grabbable spot on the menu"
    assert page.evaluate("window.__xr.tip('right')") is None, "the hand by the menu touches none"
    fire(page, 1, "squeezestart")
    xr_app.until(f"!!{GRABS}.right", timeout=3000)
    # targetable: the group in the user space. The holding hand's ray still hovers the sphere, which
    # names its agents; only the first of them gives way to the hover tag: A is that one
    first = next(x["id"] for x in page.evaluate("window.__xr.model().agents") if x["gid"] == GID)
    a = next(c for c in cands(page, "agent") if c["id"] == first)
    # the holding hand's tip goes into A (the panel comes along)
    top = [a["pos"][0], a["pos"][1] + 1, a["pos"][2]]
    move(page, 1, aim_pose(origin, got), aim_pose(a["pos"], top), 400)
    page.wait_for_timeout(400)
    assert page.evaluate(f"{GRABS}.right"), "the panel is still held"
    assert page.evaluate("window.__xr.tip('right')") is None, "a busy hand has no tip target"
    assert a["id"] not in page.evaluate("window.__xr.labelsShown()")["agents"]
    assert page.evaluate(f"window.__xr.shellLevel('{GID}')") != 1
    fire(page, 1, "squeezeend")
    xr_app.until(f"!{GRABS}.right", timeout=3000)
    xr_app.until(f"(window.__xr.tip('right') || {{}}).id === '{a['id']}'", timeout=4000)


def zoom_of(page, pid):
    return page.evaluate("id => window.__xr.zoom(id)", pid)


def audit(page, pid):
    return page.evaluate("id => globalThis.__xrPanelAudit().get(id)", pid)


def stick(page, hand, x, y, n):
    page.evaluate(STICK, [hand, x, y, n])


def test_two_grips_on_a_chat_and_the_stick_zoom_its_content_not_its_size(xr_app):
    """With both grips on a chat, stick back zooms out (more text on the same physical panel: the
    layout is twice as wide in units), forward zooms in (a chat allows 1.1), a stick click is
    100 %; the other stick actions are off meanwhile (no scroll); the physical width does not
    change; the layout audit stays clean; the zoom is remembered per panel id and restored."""
    page = enter(xr_app)
    cid, chat = open_chat(xr_app)
    chat = panel(page, cid)
    c, q, w0 = chat["pos"], chat["rot"], chat["width"]
    n, r = qrot(q, [0, 0, 1]), qrot(q, [1, 0, 0])

    def at(k):
        return [c[i] + n[i] * 0.04 + r[i] * k for i in range(3)]

    hands(page, pose(*at(-0.15)), pose(*at(0.15)))
    cj = json.dumps(cid)
    xr_app.until(
        "(() => { const t = window.__xr.near().targets; return t.left && t.right"
        f" && t.left.id === {cj} && t.right.id === {cj}; }})()",
        timeout=4000,
    )
    z0 = zoom_of(page, cid)
    assert z0["panel"] == 1 and z0["W"] == 1024 and z0["want"] == 1, z0
    info0 = page.evaluate("id => window.__xr.chatScroll(id).info", cid)
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.near().grabs.right")
    fire(page, 0, "squeezestart")
    xr_app.until("!!window.__xr.panelResize()", timeout=3000)
    # sideways and diagonal pushes change nothing
    stick(page, "left", 1, 0, 6)
    stick(page, "left", 0.7, -0.7, 6)
    assert zoom_of(page, cid)["want"] == 1
    # stick back: zoom out to the minimum 0.5
    before = page.evaluate("window.__xr.zoomStats()")
    stick(page, "left", 0, 1, 30)
    zoom_committed(xr_app, before)
    xr_app.until(f"window.__xr.zoom({cj}).panel === 0.5", timeout=3000)
    z = zoom_of(page, cid)
    assert z["W"] == 2048 and z["H"] == 2560 and z["want"] == 0.5 and "Zoom 50 %" in z["toasts"], z
    info = page.evaluate("id => window.__xr.chatScroll(id).info", cid)
    view = info["viewBot"] - info["viewTop"]
    assert view > 2 * (info0["viewBot"] - info0["viewTop"]) - 80, (info0, info)  # 2x the units
    assert audit(page, cid) == []
    assert abs(panel(page, cid)["width"] - w0) < 0.01, "the physical size did not change"
    # forward: zoom in, but a chat stops at 1.1 (applied paced, at most one per 180 ms)
    stick(page, "right", 0, -1, 60)
    xr_app.until(f"window.__xr.zoom({cj}).panel === 1.1", timeout=3000)
    assert audit(page, cid) == []
    # a stick click = 100 %
    page.evaluate("window.__xr.ev({ t: 'stick', hand: 'left', x: 0, y: 0, dt: 0, click: true })")
    xr_app.until(f"window.__xr.zoom({cj}).panel === 1", timeout=3000)
    z = zoom_of(page, cid)
    assert z["panel"] == 1 and z["W"] == 1024, z
    stick(page, "left", 0, 1, 12)
    xr_app.until(
        f"(() => {{ const z = window.__xr.zoom({cj}); return z.panel === z.want; }})()", 3000
    )
    zz = zoom_of(page, cid)["panel"]
    assert 0.5 < zz < 0.8, zz
    fire(page, 0, "squeezeend")
    fire(page, 1, "squeezeend")
    xr_app.until("window.__xr.pending() === 0", timeout=4000)
    saved = zoom_of(page, cid)["saved"]
    assert saved is not None and abs(saved - zz) < 1e-6, saved  # remembered per panel id
    # restored when a panel of that id is created (a chat keeps its id through the saved layout;
    # the Debug panel's is fixed): a page that remembers 0.6 for xr-debug opens it zoomed out, and
    # a kind that cannot zoom in (the menu) clamps to 1
    page.evaluate(
        "() => { const o = JSON.parse(localStorage.getItem('xr-prefs') || '{}');"
        " o.panelZ = { ...(o.panelZ || {}), 'xr-debug': 0.6, 'xr-menu': 7 };"
        " localStorage.setItem('xr-prefs', JSON.stringify(o)); }"
    )
    menu_shown(page)
    press_panel(page, "xr-menu", "debug")
    xr_app.until("!!window.__xr.zoom('xr-debug')", timeout=4000)
    zd = zoom_of(page, "xr-debug")
    assert zd["want"] == 0.6 and zd["panel"] == 0.6 and zd["W"] > 1700, zd
    assert audit(page, "xr-debug") == []


def up_of(q):
    """Where a panel's up points."""
    x, y, z, w = q
    return [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)]


def along(a, b):
    return sum(x * y for x, y in zip(a, b, strict=True))


def aim_menu(page):
    """The left hand's ray on a grabbable spot of the menu: (its place, yaw, pitch)."""
    menu_shown(page)
    mp = panel_pose(page, "xr-menu")
    o = [mp["pos"][0] + 0.1, mp["pos"][1] - 0.2, mp["pos"][2] + 0.8]
    hover = {}
    for dy in SPOTS:  # a grip on a button grabs nothing
        target = [mp["pos"][0], mp["pos"][1] + dy * mp["width"], mp["pos"][2]]
        yaw, pitch = yaw_pitch(o, target)
        hands(page, pose_rpy(o, yaw, pitch), None)
        page.wait_for_timeout(200)
        hover = (page.evaluate("window.__xr.hover()") or {}).get("left") or {}
        if on_panel(hover):
            return o, yaw, pitch
    raise AssertionError(("no grabbable spot on the menu", hover, norm(o)))


def test_a_held_panel_rolls_with_the_controller_and_the_lock_buttons_hold_it_upright(xr_app):
    """A panel held by a grip follows the controller's rotation (yaw, pitch and roll); Y/B held
    keeps it upright (yaw and position still follow), X/A held keeps its facing; releasing the
    button never jumps; the lock buttons are neither push-to-talk nor Back; the Tuning switch
    panel.fullRot = 0 is the old yaw-only behaviour."""
    page = enter(xr_app, menu=True)
    o, yaw, pitch = aim_menu(page)

    def roll_to(r):
        hands(page, pose_rpy(o, yaw, pitch, r), None)
        page.wait_for_timeout(150)

    def up():
        return up_of(panel_pose(page, "xr-menu")["rot"])

    def lock(on):
        page.evaluate("on => window.__xrmockPad(0, { buttons: { 5: on } })", on)
        page.wait_for_timeout(150)

    fire(page, 0, "squeezestart")
    xr_app.until(f"!!{GRABS}.left", timeout=3000)
    assert page.evaluate(f"{GRABS}.left")["full"] is True
    up0 = up()
    roll_to(math.pi / 4)
    up1 = up()
    angle = math.degrees(math.acos(max(-1, min(1, along(up0, up1)))))
    assert 30 < angle < 60, ("the panel rolled about 45 degrees", angle, up0, up1)
    # Y/B (button 5) held: upright (the tilt is frozen), nothing jumps taking or releasing it
    lock(True)
    assert page.evaluate(f"{GRABS}.left")["locks"] == {"y": False, "t": True}
    assert page.evaluate("window.__xr.lockHint()"), "the lock hint is drawn while a panel is held"
    up2 = up()
    assert along(up1, up2) > 0.999, ("taking the lock does not jump", up1, up2)
    roll_to(math.pi / 2)
    up3 = up()
    assert along(up2, up3) > 0.999, ("roll is locked", up2, up3)
    lock(False)
    up4 = up()
    assert along(up3, up4) > 0.999, ("releasing the lock does not jump", up3, up4)
    assert not any("recenter" in ln for ln in page.evaluate("window.__xr.log(80)"))
    fire(page, 0, "squeezeend")
    page.wait_for_timeout(300)
    assert page.evaluate("window.__xr.lockHint()") is None
    # the switch off: the old yaw-only behaviour (a roll turns nothing)
    press_panel(page, "xr-menu", "debug")
    press_panel(page, "xr-debug", "tuning")
    xr_app.until("window.__xr.tuning().open === true", timeout=3000)
    press_panel(page, "xr-tuning", "t:panel.fullRot:seg:0")
    assert page.evaluate("window.__xr.tuning().values")["panel.fullRot"] == 0
    press_panel(page, "xr-tuning", "close")
    press_panel(page, "xr-debug", "close")
    page.wait_for_timeout(300)
    o, yaw, pitch = aim_menu(page)
    roll_to(0)
    fire(page, 0, "squeezestart")
    xr_app.until(f"!!{GRABS}.left", timeout=3000)
    assert page.evaluate(f"{GRABS}.left")["full"] is False
    u0 = up()
    roll_to(math.pi / 4)
    assert along(u0, up()) > 0.999, "yaw only: a roll turns nothing"
    fire(page, 0, "squeezeend")
