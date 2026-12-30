"""What the ray takes when a panel and a sphere are in line: the nearer hit wins, a panel hides a
sphere behind it from every aim, and from inside a sphere a chat beyond its glass is the chat's."""

import json
import math

import pytest

from e2e import xrtime
from e2e.livekit import (
    OTHER_GID,
    add,
    axes,
    click,
    facing_head,
    fire,
    hands,
    hover,
    live,
    menu_body_at,
    move,
    move_panel,
    norm,
    open_chat,
    set_aim,
    sub,
    tune,
)
from e2e.roomkit import aim_pose
from e2e.xrapp import IDLE, gid_of

pytestmark = pytest.mark.e2e

HAND = [0.2, 1.3, -0.3]


def hover_is(app, kind_js, timeout=6000):
    app.until(f"{kind_js}((window.__xr.hover().right || {{}}).kind)", timeout=timeout)


def body(page, gid):
    return page.evaluate("g => window.__xr.body('group', g)", gid)


def panel_grab(page):
    return page.evaluate("window.__xr.panelGrabs().right || null")


def chat_beyond_a_big_sphere(app, tuning=None):
    """The head inside a big sphere (the chat's agent's group scaled to a 2.4 m radius about the
    head) and the chat beyond its glass. Returns (chat id, group id, z of the chat)."""
    if tuning:
        tune(app, tuning)
    page = live(app)
    gid = gid_of(page, IDLE)
    cid, _ = open_chat(app)
    scale = 2.4 / body(page, gid)["r"]
    page.evaluate(
        "([gid, sc]) => window.__xr.layoutOp({ op: 'place-group', gid,"
        " place: { pos: [0, 1.6, -0.5], rot: [0, 0, 0, 1], scale: sc } })",
        [gid, scale],
    )
    xrtime.coast(page, 4000)  # the body springs to its new home and scale
    page.wait_for_timeout(300)
    assert body(page, gid)["s"] > scale * 0.98
    c = body(page, gid)["pos"]
    assert page.evaluate("g => window.__xr.userSpace(g)", gid)
    assert math.dist(c, [0, 1.6, 0]) < 2.2, ("the head is inside the sphere", c)
    z = c[2] - 2.4 - 0.8  # beyond the far glass
    page.evaluate(
        "([id, z]) => window.__xr.layoutOp({ op: 'panel-move', id,"
        " place: { pos: [0, 1.5, z], rot: [0, 0, 0, 1], space: 'local-floor' } })",
        [cid, z],
    )
    app.until(
        f"(() => {{ const c = window.__xr.panels().find(x => x.id === {json.dumps(cid)});"
        f" return c && Math.abs(c.meshPos[2] - {z}) < 0.05; }})()",
        timeout=6000,
    )
    app.until(f"window.__xr.chatScroll({json.dumps(cid)}).info.stale === null", timeout=8000)
    return cid, gid, z


def test_inside_a_sphere_the_ray_on_a_chat_is_the_chat(xr_app):
    """The head inside a sphere, a chat beyond its far glass: the ray on the chat hovers the chat,
    the stick scrolls it, the trigger presses its button, and the grip drags the chat, not the
    sphere."""
    page = xr_app.page
    cid, gid, z = chat_beyond_a_big_sphere(xr_app)
    o = [0.2, 1.4, 0.0]
    hands(page, None, aim_pose(o, [0, 1.5, z]))
    hover_is(xr_app, "(k => ['panel', 'button'].includes(k))")
    h = hover(page)
    assert (h.get("panel") or h["id"]).startswith(cid), h
    target = page.evaluate("window.__xr.grabTarget('right')")
    assert target["kind"] == "panel" and target["via"] == "ray", target
    # the hand is inside the sphere (its near target), but the grip is the chat's: the sphere does
    # not glow as the hand's target
    near = page.evaluate("window.__xr.near().targets.right")
    assert (near or {}).get("kind") == "group", page.evaluate("window.__xr.near().targets")
    xr_app.until("!window.__xr.nearLock('right')", timeout=4000)
    scroll = f"window.__xr.chatScroll({json.dumps(cid)}).pos"
    before = page.evaluate(scroll)
    axes(page, 1, [0, 0, 0, -1])
    page.wait_for_timeout(700)
    axes(page, 1, [0, 0, 0, 0])
    assert page.evaluate(scroll) > before + 20
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.panelGrabs().right", timeout=4000)
    assert not body(page, gid)["held"], "the sphere is not held"
    assert panel_grab(page)["id"] == cid
    assert not page.evaluate("window.__xr.near().grabs.right")
    page.wait_for_timeout(200)
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(300)
    at = page.evaluate("([id, b]) => window.__xr.panelButtonAt(id, b)", [cid, "close"])
    hands(page, None, aim_pose(o, at))
    hover_is(xr_app, "(k => k === 'button')")
    click(page, 1)
    xr_app.until(
        f"!window.__xr.panels().some(x => x.id === {json.dumps(cid)} && x.kind === 'chat')", 6000
    )


def test_with_panels_first_off_the_sphere_wins_inside_it(xr_app):
    """With `target.panelFirst` 0, from inside the sphere the far glass is the nearer hit, and the
    grip takes the sphere the hand is in."""
    page = xr_app.page
    _cid, gid, z = chat_beyond_a_big_sphere(xr_app, tuning={"target.panelFirst": 0})
    o = [0.2, 1.4, 0.0]
    hands(page, None, aim_pose(o, [0, 1.5, z]))
    hover_is(xr_app, "(k => k === 'group')")
    fire(page, 1, "squeezestart")
    xr_app.until(f"(window.__xr.near().grabs.right || {{}}).id === {json.dumps(gid)}", 4000)
    assert not panel_grab(page)
    fire(page, 1, "squeezeend")


def panel_in_front(app, kind, centre):
    """A chat or the menu halfway between the hand and the sphere centre, facing the head."""
    page = app.page
    mid = [(HAND[i] + centre[i]) / 2 for i in range(3)]
    if kind == "menu":
        menu_body_at(page, mid)
        return "xr-menu"
    page.evaluate("window.__xr.menu().hide()")
    cid, _ = open_chat(app)
    move_panel(app, cid, mid)
    return cid


@pytest.mark.parametrize("panel_kind", ["chat", "menu"])
@pytest.mark.parametrize("aim", ["ray", "gravity", "alyx"])
def test_a_panel_in_front_of_a_sphere_takes_every_input(xr_app, aim, panel_kind):
    """A far sphere behind a chat or the menu never takes the input, in every aim: the highlight
    is the panel (no cone sphere), the grip grabs the panel, a trigger hold drags the panel, a
    click presses the panel's button; the sphere is never held and never moves."""
    page = live(xr_app, menu=True)
    set_aim(page, aim)
    c0 = body(page, OTHER_GID)["pos"]
    pid = panel_in_front(xr_app, panel_kind, c0)
    s0 = aim_pose(HAND, c0)
    hands(page, None, s0)
    # a button's hover carries the button's id, so it only says the ray is on a button
    same = (
        "(() => { const h = window.__xr.hover().right || {};"
        f" return h.kind === 'panel' ? h.id === {json.dumps(pid)} : h.kind === 'button'; }})()"
    )
    xr_app.until(same, timeout=6000)
    page.wait_for_timeout(300)
    assert page.evaluate(same), hover(page)
    target = page.evaluate("window.__xr.grabTarget('right')")
    assert (target or {}).get("kind") == "panel", target
    assert not page.evaluate("window.__xr.grav().targets.right"), "a cone sphere behind the panel"
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.panelGrabs().right", timeout=4000)
    assert panel_grab(page)["id"] == pid
    assert not body(page, OTHER_GID)["held"]
    assert not page.evaluate("window.__xr.alyx().holds.right")
    assert not page.evaluate("window.__xr.grav().holds.right")
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(300)
    xr_app.until(same, timeout=4000)
    fire(page, 1, "selectstart")  # the trigger held: the panel, never the sphere
    page.wait_for_timeout(700)
    drags = page.evaluate("window.__xr.drags()")
    assert not body(page, OTHER_GID)["held"] and not drags["bodyDrags"], drags
    assert (drags["drag"].get("right") or {}).get("kind") not in ("group", "agent", "project")
    fire(page, 1, "selectend")
    page.wait_for_timeout(500)
    if panel_kind == "menu":
        at = page.evaluate("window.__xr.menuButtonAt('hide')")
    else:
        at = page.evaluate("([id, b]) => window.__xr.panelButtonAt(id, b)", [pid, "close"])
    hands(page, None, aim_pose(HAND, at))
    hover_is(xr_app, "(k => k === 'button')")
    click(page, 1)
    if panel_kind == "menu":
        xr_app.until("window.__xr.menu().hidden === true", timeout=6000)
    else:
        gone = f"!window.__xr.panels().some(x => x.id === {json.dumps(pid)} && x.kind === 'chat')"
        xr_app.until(gone, timeout=6000)
    page.wait_for_timeout(300)
    assert math.dist(body(page, OTHER_GID)["pos"], c0) < 0.01, "the sphere never moved"


@pytest.mark.parametrize("aim", ["gravity", "alyx"])
def test_a_cone_sphere_hidden_behind_a_panel_is_no_target(xr_app, aim):
    """In Gravity and Alyx the ray passes just beside a small chat that hides a far sphere's
    centre and misses the sphere's glass: with the chat on the line of sight the cone picks
    nothing and the grip takes nothing; with the chat moved away the same ray picks the sphere."""
    page = live(xr_app, menu=True)
    set_aim(page, aim)
    page.evaluate("window.__xr.menu().hide()")
    ball = body(page, OTHER_GID)
    c0, radius = ball["pos"], ball["r"] * ball["s"]
    distance = math.dist(HAND, c0)
    alpha = math.asin(min(1.0, radius / distance))
    th = alpha + math.radians(2.5)  # misses the glass by 2.5 degrees
    assert math.degrees(th - 0.8 * alpha) < 7.5, (radius, distance)  # the cone would take it
    u = norm(sub(c0, HAND))
    side = norm([-u[2], 0, u[0]])
    direction = [u[i] * math.cos(th) + side[i] * math.sin(th) for i in range(3)]
    target = add(HAND, direction, distance)
    near = max(0.4, distance - radius - 0.15)  # just in front of the glass, the ray beside it
    assert near * math.tan(th) > 0.22, (near, th)
    at = add(HAND, u, near)
    cid, _ = open_chat(xr_app)
    page.evaluate("id => window.__xr.layoutOp({ op: 'panel-size', id, size: [0.3, 0.375] })", cid)
    move_panel(xr_app, cid, at)
    hands(page, None, aim_pose(HAND, target))
    page.wait_for_timeout(800)
    assert (hover(page) or {}).get("kind") in (None, "none"), hover(page)
    assert not page.evaluate("window.__xr.grav().targets.right"), "hidden behind the chat"
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(400)
    assert not body(page, OTHER_GID)["held"]
    assert not page.evaluate("window.__xr.alyx().holds.right")
    assert not page.evaluate("window.__xr.grav().holds.right")
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(300)
    away = [HAND[0] - 1.5, 1.3, HAND[2] + 0.5]
    page.evaluate(
        "([id, pl]) => window.__xr.layoutOp({ op: 'panel-move', id, place: pl })",
        [cid, {"pos": away, "rot": [0, 0, 0, 1], "space": "local-floor"}],
    )
    xr_app.until(
        f"(window.__xr.grav().targets.right || {{}}).id === {json.dumps(OTHER_GID)}", timeout=6000
    )


def test_a_sphere_in_front_of_a_chat_is_the_sphere(xr_app):
    """The nearer hit on the ray wins whatever its kind: a chat behind a far sphere (the ray
    starts outside it) leaves the hover to the sphere."""
    page = live(xr_app)
    c0 = body(page, OTHER_GID)["pos"]
    far = add(c0, sub(c0, HAND), 0.6)  # beyond the sphere on the same ray
    cid, _ = open_chat(xr_app)
    move_panel(xr_app, cid, far)
    hands(page, None, aim_pose(HAND, c0))
    xr_app.until(
        "(() => { const h = window.__xr.hover().right || {};"
        f" return h.kind === 'group' && h.id === {json.dumps(OTHER_GID)}; }})()",
        timeout=6000,
    )


def test_an_alyx_flick_pulls_right_after_load_with_the_menu_in_the_way(xr_app):
    """The session opens with the menu between the hand and a sphere. The ray on the menu is the
    menu: hovered, no cone sphere behind it, the grip takes the menu. With the ray beside the menu
    a real up and back flick right after the load pulls the sphere, and `alyx ready` is logged; a
    trigger on a menu button presses it."""
    page = xr_app.page
    page.add_init_script(
        "try { localStorage.setItem('xr-prefs', '{\"aim\":\"alyx\"}'); } catch (e) {}"
    )
    live(xr_app, menu=True)
    assert page.evaluate("window.__xr.aim()") == "alyx"
    assert not page.evaluate("window.__xr.menu().hidden"), "the menu is not hidden"
    c0 = body(page, OTHER_GID)["pos"]
    mid = [(HAND[i] + c0[i]) / 2 for i in range(3)]
    menu_body_at(page, mid)  # its text area (no button) on the line from the hand to the sphere
    s0 = aim_pose(HAND, c0)
    hands(page, None, s0)
    xr_app.until(
        "(() => { const h = window.__xr.hover().right || {};"
        " return h.kind === 'panel' && h.id === 'xr-menu'; })()",
        timeout=6000,
    )
    page.wait_for_timeout(300)
    assert not page.evaluate("window.__xr.grav().targets.right"), "a cone sphere through the menu"
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.panelGrabs().right", timeout=4000)
    assert panel_grab(page)["id"] == "xr-menu"
    assert not page.evaluate("window.__xr.alyx().holds.right"), "the sphere is not locked"
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(300)
    away = facing_head([-2.0, 1.4, -1.0])  # the menu out of the way
    assert page.evaluate("pl => window.__xr.menuSetPlace(pl)", away)
    page.wait_for_timeout(200)
    xr_app.until(
        f"(window.__xr.grav().targets.right || {{}}).id === {json.dumps(OTHER_GID)}", timeout=6000
    )
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.alyx().holds.right", timeout=4000)
    page.wait_for_timeout(250)
    toward = norm([0 - HAND[0], 1.6 - HAND[1] + 0.3, 0 - HAND[2]])
    end = add(HAND, toward, 0.3)
    move(page, 1, s0, aim_pose(end, c0), 120)
    fire(page, 1, "squeezeend")
    assert page.evaluate("window.__xr.alyx().last.right")["release"] == "pull"
    xr_app.until(f"!!window.__xr.pulled()[{json.dumps(OTHER_GID)}]", timeout=4000)
    xr_app.until("(window.__xr.log(400) || []).some(l => l.includes('alyx ready after'))", 6000)
    at = page.evaluate("window.__xr.menuButtonAt('aim-ray')")
    hands(page, None, aim_pose([at[0] + 0.1, at[1], at[2] + 0.5], at))
    xr_app.until(
        "(() => { const h = window.__xr.hover().right || {};"
        " return h.kind === 'button' && h.id === 'aim-ray'; })()",
        timeout=8000,
    )
    click(page, 1)
    xr_app.until("window.__xr.aim() !== 'alyx'", timeout=8000)
