"""A double grip on a sphere in the user space: it grows around the user and shrinks back, the
others hide, the agents are capped, and the two sizes and the standing place are kept through a
walk, a throw and what a reload would read back."""

import math

import pytest

from e2e.livekit import fire, focus_group_of, move
from e2e.roomkit import qrot
from e2e.spherekit import (
    EYE,
    GID,
    body_of,
    enter,
    group_of,
    hand_up,
    model,
    near_is,
    played,
    posed,
    saved_group,
    shell_spot,
    stroke,
)
from e2e.xrapp import IDLE, body

pytestmark = pytest.mark.e2e

# two quick grip presses on the right hand (press-release, then press), timed inside the page
DOUBLE_JS = """async ([hold, gap]) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__xrmockFire(1, 'squeezestart');
  await sleep(hold);
  window.__xrmockFire(1, 'squeezeend');
  await sleep(gap);
  window.__xrmockFire(1, 'squeezestart');
}"""
PLACE = f"window.__xr.placeOf('{GID}')"


def double_grip(page, gap_ms=120, hold_ms=70):
    page.wait_for_timeout(
        350
    )  # the hand has been still a moment (a pose arriving counts as a move)
    page.evaluate(DOUBLE_JS, [hold_ms, gap_ms])


def immersed(app):
    """The ease is over and the place carries the two sizes."""
    app.until("!window.__xr.immerse().busy", timeout=4000)
    state = app.page.evaluate(
        "[window.__xr.immerse(), window.__xr.near().targets,"
        f" {body_of(GID)}.s, window.__xr.logTail(8)]"
    )
    try:
        app.until(f"!!({PLACE} || {{}}).immerse", timeout=4000)
    except AssertionError as e:
        raise AssertionError(f"{e}: state {state}") from e


def shrunk(app, scale):
    app.until(
        f"Math.abs({body_of(GID)}.s - {scale}) < 0.02 && !window.__xr.immerse().busy",
        timeout=4000,
    )


def group_in_the_user_space(app):
    """The sphere of GID brought into the hand's reach, at rest: the page, the model and the
    sphere as drawn now."""
    page = enter(app, menu=True)
    focus_group_of(app, IDLE, [0.1, 1.3, -0.2])
    app.until(f"Math.hypot(...{body_of(GID)}.v) < 1e-3", timeout=8000)
    page.wait_for_timeout(600)  # the pulled sphere has come to rest at its workspace place
    b = body(page, GID)
    return page, model(page), {"id": GID, "pos": b["pos"], "r": b["r"] * b["s"]}


def free_spot(agents, centre, radius):
    """The point inside the sphere around the head that is farthest from every agent: (it, its
    distance to the nearest)."""
    best, bestd = None, 0
    for i in range(-6, 7):
        for j in range(-4, 5):
            for k in range(-6, 7):
                q = [EYE[0] + 0.12 * i, EYE[1] + 0.12 * j, EYE[2] + 0.12 * k]
                if math.dist(q, centre) > radius * 0.7 or math.dist(q, EYE) < 0.3:
                    continue
                d = min([math.dist(q, a) for a in agents] or [9])
                if d > bestd:
                    best, bestd = q, d
    return best, bestd


KINDS = ("agent", "project")


def items(page):
    return [c["pos"] for c in page.evaluate("window.__xr.cands()") if c["kind"] in KINDS]


def test_double_grip_on_a_hovered_sphere_expands_it_and_inside_shrinks_it_back(xr_app):
    """A sphere in the user space grows to the immersive size around the user on a double grip,
    the others hide, the agents are capped; a double grip with nothing else under the hand inside
    shrinks it back to its small size and place. A single short press never moves or throws the
    sphere."""
    page, m, g = group_in_the_user_space(xr_app)
    spot = shell_spot(m, g)
    posed(page, None, hand_up(spot))
    near_is(xr_app, GID)
    # a single short press: no grab, no throw, no drift (the spring of a pulled sphere may still
    # creep by a few mm)
    page.wait_for_timeout(500)
    b0 = body(page, GID)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(80)
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(500)
    tail = page.evaluate("window.__xr.logTail(12)")
    assert not page.evaluate("window.__xr.near().grabs.right") and "tap on" in " ".join(tail), tail
    b1 = body(page, GID)
    assert math.dist(b1["pos"], b0["pos"]) < 0.012 and abs(b1["s"] - b0["s"]) < 1e-6, (b0, b1)
    assert math.hypot(*b1["v"]) < 0.01, (b0, b1)
    assert page.evaluate("window.__xr.pending()") == 0  # nothing was written
    assert not page.evaluate("window.__xr.near().grabs.right")  # nothing was held
    # the double press
    double_grip(page)
    xr_app.until(  # the ease is 0.4 s: the poll may see it done
        f"window.__xr.immerse().busy || !!({PLACE} || {{}}).immerse", timeout=2000
    )
    immersed(xr_app)
    fire(page, 1, "squeezeend")
    b = body(page, GID)
    im = page.evaluate(f"{PLACE}.immerse")
    size = b["r"] * b["s"]
    # the immersive radius (12x is the scale ceiling for a small sphere)
    assert abs(size - 2.0) < 0.15 or b["s"] >= 11.9, (size, b["s"])
    assert abs(im["small"] - b0["s"]) < 1e-3 and abs(im["big"] - b["s"]) < 1e-3, (im, b["s"])
    assert math.dist(EYE, b["pos"]) < size, "the user is inside"
    assert page.evaluate("window.__xr.immerse().inside") == GID
    # the others are hidden (faint symbols) while the head is inside a scaled sphere
    others = [x["id"] for x in model(page)["groups"] if x["id"] != GID]
    xr_app.until("window.__xr.faded().length > 0")  # the page works the fade out every 5th frame
    faded = page.evaluate("window.__xr.faded()")
    assert others and set(faded) >= set(others), faded
    # the agents are capped
    radii = {a["id"]: a["r"] for a in model(page)["agents"]}
    for c in page.evaluate("window.__xr.cands()"):
        if c["kind"] == "agent" and c["id"] in radii:
            assert c["r"] <= radii[c["id"]] * 0.14 / 0.05 + 1e-3, c  # sphere.agentMaxM 0.14 m
    # the saved record is in the layout the server holds
    xr_app.until("window.__xr.pending() === 0", timeout=6000)
    # shrink: the hand inside on empty space (no agent near it)
    best, bestd = free_spot(items(page), b["pos"], size)
    assert best and bestd > 0.45, (best, bestd)
    posed(page, None, hand_up(best))
    double_grip(page)
    shrunk(xr_app, b0["s"])
    fire(page, 1, "squeezeend")
    xr_app.until(f"({PLACE}.scale || 1) < {b0['s'] + 0.05}", timeout=4000)
    b2 = body(page, GID)
    im2 = page.evaluate(f"{PLACE}.immerse")
    assert math.dist(b2["pos"], im2["home"]) < 0.05, (b2["pos"], im2)  # where the small one was
    assert abs(im2["big"] - b["s"]) < 1e-3 and abs(im2["small"] - b0["s"]) < 1e-3, im2
    xr_app.until("window.__xr.faded().length === 0", timeout=4000)  # the others come back


def test_the_saved_sizes_and_standing_place_survive_a_throw_a_pull_and_a_reload(xr_app):
    """Expand, walk through the sphere with one grip, shrink; throw the small sphere away, bring it
    back; the next double grip drops the user at the place they shrank from, at the saved big size;
    what a reload reads back keeps the sizes."""
    page, m, g = group_in_the_user_space(xr_app)
    b0 = body(page, GID)
    posed(page, None, hand_up(shell_spot(m, g)))
    near_is(xr_app, GID)
    double_grip(page)
    immersed(xr_app)
    fire(page, 1, "squeezeend")
    big = body(page, GID)
    hand, _ = free_spot(items(page), big["pos"], big["r"] * big["s"])
    assert hand
    # walk: a held grip on the empty inside moves the sphere's frame with the hand (no turning, no
    # throw)
    posed(page, None, hand_up(hand))
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.near().grabs.right", timeout=2000)
    dv = [EYE[i] - big["pos"][i] for i in range(3)]
    length = math.hypot(*dv)
    # toward the user's side of the glass: the standing place walks in from the wall
    dv = [0.6 * v / length for v in dv]
    walked_to = [hand[i] + dv[i] for i in range(3)]
    stroke(page, hand_up(hand), hand_up(walked_to), 300, release=None)
    played(page, [hand_up(walked_to)] * 25, 16)  # held still for 400 ms, then let go
    page.wait_for_timeout(500)
    w = body(page, GID)
    # the frame followed the hand
    assert math.dist(w["pos"], [big["pos"][i] + dv[i] for i in range(3)]) < 0.1, (w["pos"], dv)
    assert math.hypot(*w["v"]) < 0.05 and abs(w["s"] - big["s"]) < 1e-3
    # shrink while standing there
    hand2, _ = free_spot(items(page), w["pos"], w["r"] * w["s"])
    posed(page, None, hand_up(hand2))
    q_before = w["q"][0]
    double_grip(page)
    shrunk(xr_app, b0["s"])
    fire(page, 1, "squeezeend")
    xr_app.until(f"({PLACE}.scale || 1) < {b0['s'] + 0.05}", timeout=4000)
    im = page.evaluate(f"{PLACE}.immerse")
    sm = body(page, GID)
    # the saved standing place is the place the walk reached: the user is at centre + R(q) * at * R
    # in the sphere they left
    turned = qrot(q_before, [c * w["r"] * w["s"] for c in im["at"]])
    expect = [w["pos"][i] + turned[i] for i in range(3)]
    assert math.dist(expect, EYE) < 0.06, (expect, EYE, im)
    # throw the small sphere away
    spot = shell_spot({"agents": []}, {"pos": sm["pos"], "r": sm["r"] * sm["s"]})
    posed(page, None, hand_up(spot))
    near_is(xr_app, GID)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(250)
    end = [spot[0] + 0.5, spot[1] + 0.1, spot[2]]
    move(page, 1, hand_up(spot), hand_up(end), 100)
    fire(page, 1, "squeezeend")
    xr_app.until(f"Math.hypot(...{body_of(GID)}.v) < 0.05", timeout=12000)
    away = body(page, GID)
    assert math.dist(away["pos"], sm["pos"]) > 0.15, (sm["pos"], away["pos"])
    # bring it back by hand (a slow carry, released still) and expand again
    src = shell_spot({"agents": []}, {"pos": away["pos"], "r": away["r"] * away["s"]})
    posed(page, None, hand_up(src))
    near_is(xr_app, GID)
    fire(page, 1, "squeezestart")
    page.wait_for_timeout(300)
    at = away["pos"]
    dst = [src[0] - (at[0] - 0.0), src[1] - (at[1] - 1.35), src[2] - (at[2] + 0.45)]
    move(page, 1, hand_up(src), hand_up(dst), 700)
    page.wait_for_timeout(500)
    fire(page, 1, "squeezeend")
    xr_app.until(f"Math.hypot(...{body_of(GID)}.v) < 0.05", timeout=12000)
    xr_app.until(f"window.__xr.userSpace('{GID}')", timeout=4000)
    back = body(page, GID)
    m2 = model(page)
    assert group_of(m2, GID)
    posed(page, None, hand_up(shell_spot(m2, {"pos": back["pos"], "r": back["r"] * back["s"]})))
    near_is(xr_app, GID)
    double_grip(page)
    try:
        xr_app.until(
            f"{body_of(GID)}.s > {big['s'] - 0.05} && !window.__xr.immerse().busy", timeout=5000
        )
    except AssertionError as e:
        info = page.evaluate(
            "(gid) => [window.__xr.logTail(40).filter((x) => !x.includes(' perf ')"
            " && !x.includes(' frame ')), window.__xr.near().targets,"
            " window.__xr.userSpace(gid), window.__xr.body('group', gid)]",
            GID,
        )
        raise AssertionError(f"{e}: {info}") from e
    fire(page, 1, "squeezeend")
    b3 = body(page, GID)
    assert abs(b3["s"] - big["s"]) < 1e-3, (b3["s"], big["s"])
    turned = qrot(b3["q"][0], [c * b3["r"] * b3["s"] for c in im["at"]])
    land = [b3["pos"][i] + turned[i] for i in range(3)]
    assert math.dist(land, EYE) < 0.08, (land, EYE)  # the same place inside it as before
    xr_app.until(f"!!({PLACE} || {{}}).immerse", timeout=4000)
    xr_app.until("window.__xr.pending() === 0", timeout=8000)
    saved = page.evaluate(PLACE)
    # a reload keeps the sizes: the server's layout comes back with the place, its scale and its
    # `immerse` included
    again = saved_group(
        page, GID, lambda g: g.get("immerse") == saved["immerse"], kinds=("pulled", "groups")
    )
    assert again
    assert again["immerse"] == saved["immerse"], (saved, again)
    assert abs(again["scale"] - saved["scale"]) < 1e-3, (saved, again)
