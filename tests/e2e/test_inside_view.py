"""The view from inside an expanded sphere: the controller tip picks, names, a sphere that stands
still unless it is turned, and the glass's three highlight levels."""

import math

import pytest

from e2e.crystalkit import PID, project_of
from e2e.insidekit import (
    cands,
    clearest,
    free_spots,
    inside,
    layer_drift,
    rel_angle,
    sample_body,
    tip_in,
    tip_on,
)
from e2e.livekit import add, click, fire, hands, norm, sub
from e2e.roomkit import aim_pose
from e2e.spherekit import GID, hand_up
from e2e.test_immerse import group_in_the_user_space
from e2e.xrapp import body

pytestmark = pytest.mark.e2e


def mine(page):
    return sorted(a["id"] for a in page.evaluate("window.__xr.model().agents") if a["gid"] == GID)


def tip(page):
    return page.evaluate("window.__xr.tip('right')")


def labels(page):
    return page.evaluate("window.__xr.labelsShown()")


def crystal(page):
    return next(c for c in cands(page, "project") if c["id"] == PID)


def test_the_tip_picks_the_item_it_is_in_and_a_project_beats_a_nearby_agent(xr_app):
    """In an expanded sphere the item the controller tip (the ray origin) is in is the hand's
    target even when the ray points at another agent, and the grip takes it; a crystal under the
    tip wins over an agent beside it and a trigger click folds it (no chat opens)."""
    page, _ = inside(xr_app, project=True)
    found = cands(page)
    agents = [c for c in found if c["kind"] == "agent"]
    a = clearest(agents, found)
    b = min((c for c in agents if c is not a), key=lambda c: math.dist(c["pos"], a["pos"]))
    hands(page, None, aim_pose(a["pos"], b["pos"]))  # the tip in A, the ray toward B
    tip_on(xr_app, a["id"])
    assert page.evaluate("window.__xr.hover().right")["id"] == a["id"]
    assert page.evaluate("window.__xr.near().beamHidden[1]") is True
    fire(page, 1, "squeezestart")
    xr_app.until(f"(window.__xr.near().grabs.right || {{}}).id === '{a['id']}'", timeout=3000)
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(300)
    # the crystal: the tip a few cm inside it, away from the nearest agent
    cr = crystal(page)
    near = min(agents, key=lambda c: math.dist(c["pos"], cr["pos"]))
    u = norm(sub(cr["pos"], near["pos"]))
    tip_in(page, add(cr["pos"], u, min(0.03, cr["r"] * 0.5)))
    tip_on(xr_app, PID)
    assert tip(page)["kind"] == "project"
    click(page, 1, 80)
    xr_app.until(
        f"window.__xr.model().projects.some(q => q.id === '{PID}' && q.collapsed)", timeout=6000
    )
    panels = page.evaluate("window.__xr.panels()")
    assert not any(x["kind"] == "chat" for x in panels), "the click folded the project, no chat"


def test_names_inside_a_sphere_name_every_agent_and_projects_follow_the_hover(xr_app):
    """Inside an expanded sphere every agent of it is named with nothing hovered; project names
    still follow the hover (the project under the tip shows its name), and an agent under the tip
    changes no agent name (they are all shown already)."""
    page, _ = inside(xr_app, project=True)
    refs = mine(page)
    assert len(refs) >= 2, refs
    page.wait_for_timeout(400)
    shown = labels(page)
    assert sorted(shown["agents"]) == refs and shown["projects"] == [], (shown, refs)
    tip_in(page, crystal(page)["pos"])
    tip_on(xr_app, PID)
    xr_app.until("window.__xr.labelsShown().projects.length === 1", timeout=3000)
    shown = labels(page)
    assert shown["projects"] == [PID] and sorted(shown["agents"]) == refs, (shown, refs)
    members = project_of(page)["members"]
    found = cands(page)
    others = [c for c in found if c["kind"] == "agent" and c["id"] not in members]
    a = clearest(others, found)
    tip_in(page, a["pos"])
    tip_on(xr_app, a["id"])
    page.wait_for_timeout(400)
    shown = labels(page)
    # the hovered agent's own label gives way to its hover tag (which is its name); every other
    # agent stays named
    assert shown["projects"] == [], shown
    assert set(shown["agents"]) | {a["id"]} == set(refs), (shown, a["id"])
    assert len(shown["agents"]) >= len(refs) - 1, shown


def test_a_still_user_inside_a_sphere_sees_a_static_world_and_a_held_one_stands_still(xr_app):
    """Standing still inside an expanded sphere nothing turns: no layer of the sphere moves by 0.1
    degree in 3 s and the ambient amplitude is exactly 0 (the expansion's own ease excites
    nothing); while a stroke grip holds the sphere the relative angle stands still too."""
    page, big = inside(xr_app)
    page.wait_for_timeout(600)
    samples = sample_body(page, 3000)
    assert len(samples) > 15
    assert layer_drift(samples) < 0.1, ("the inside turned", layer_drift(samples))
    assert all(b["ambA"] == 0 and b["ambW"] == 0 for b in samples), [
        (b["ambA"], b["ambW"]) for b in samples[:3]
    ]
    assert all(b["inside"] for b in samples)
    hands(page, None, hand_up(free_spots(page, big)[0]))
    page.wait_for_timeout(350)
    fire(page, 1, "squeezestart")
    xr_app.until("!!window.__xr.swim()", timeout=2000)
    page.wait_for_timeout(250)
    h0 = rel_angle(body(page, GID))
    page.wait_for_timeout(500)
    h1 = rel_angle(body(page, GID))
    assert abs(h1 - h0) < 1e-4, ("held: the layers stand still", h0, h1)
    fire(page, 1, "squeezeend")
    page.wait_for_timeout(400)
    assert body(page, GID)["ambA"] == 0, "a still stroke (the user swims) excites nothing"


def test_an_untouched_sphere_is_exactly_still_for_10_s(xr_app):
    """No autonomous turn: a sphere nobody touched keeps every layer within 0.1 degree for 10 s."""
    page, _, _ = group_in_the_user_space(xr_app)
    samples = sample_body(page, 10000, 200)
    assert len(samples) > 30
    assert layer_drift(samples) < 0.1, layer_drift(samples)
    assert all(b["ambW"] == 0 for b in samples)


def test_the_glass_has_three_highlight_levels(xr_app):
    """The glass is bright (2) when the sphere itself is chosen, medium (1) when an agent inside it
    is, dim (0) else."""
    page, big = inside(xr_app)
    level = f"window.__xr.shellLevel('{GID}')"
    hands(page, None, hand_up(free_spots(page, big)[0]))
    xr_app.until("(window.__xr.hover().right || {}).kind === 'group'", timeout=4000)
    xr_app.until(f"{level} === 2", timeout=3000)
    found = cands(page)
    a = clearest([c for c in found if c["kind"] == "agent"], found)
    tip_in(page, a["pos"])
    tip_on(xr_app, a["id"])
    xr_app.until(f"{level} === 1", timeout=3000)
    hands(page, None, None)
    xr_app.until(f"{level} === 0", timeout=3000)
