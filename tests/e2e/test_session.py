"""The page around a session: the start page's diagnostics and build, leaving and entering again,
a runtime that refuses, several chats, the menu's actions, and that nothing is sent or answered by
voice alone."""

import json
import re

import pytest
from agentctl_core.testing import web
from playwright.sync_api import expect

from e2e import xrtime
from e2e.roomkit import App, hand_select, install_mock, open_start
from e2e.test_page import until
from e2e.xrapp import ASKS, IDLE, click_agent, open_preview, press

pytestmark = pytest.mark.e2e


@pytest.fixture
def still_server(plugin_env):
    """A fixture fleet whose clock stands still: no agent changes state by itself."""
    with web.ServerProcess("--fixture", "--seed", "0", "--clock", "manual", env=plugin_env) as run:
        yield run


@pytest.fixture
def still_app(still_server, open_page):
    size = {"viewport": xrtime.XR_VIEWPORT_FULL}
    page = open_page(still_server, "/x/xr/", viewport=size, scheme="dark")
    page.set_default_timeout(20_000)
    return App(page, still_server)


def chats(page):
    return [p for p in page.evaluate("window.__xr.panels()") if p["kind"] == "chat"]


def chat_count(app, n):
    app.until(f"window.__xr.panels().filter(p => p.kind === 'chat').length === {n}")


def others(page, n):
    ids = page.evaluate("window.__xr.model().agents.map(a => a.id)")
    return [i for i in ids if i != IDLE][:n]


def apart(a, b):
    return sum((u - v) ** 2 for u, v in zip(a["pos"], b["pos"], strict=True)) ** 0.5


def test_two_and_three_chats_open_side_by_side_one_closes_and_a_fifth_keeps_four(xr_app):
    """A second chat does not open on top of the first, a trigger on an open one only focuses it,
    Close closes that one; with four open, the least recently focused makes room for a fifth."""
    page = open_preview(xr_app)
    b, c, d, e = others(page, 4)
    for n, ref in enumerate([IDLE, b, c], 1):
        hand_select(xr_app, ref)
        chat_count(xr_app, n)
    three = chats(page)
    assert {x["agent"] for x in three} == {IDLE, b, c}
    for i in range(3):
        for j in range(i + 1, 3):
            assert apart(three[i], three[j]) >= 0.35, (i, j, three)
    hand_select(xr_app, b)
    page.wait_for_timeout(200)  # a fourth window would be there by now
    assert len(chats(page)) == 3
    press(page, next(x for x in three if x["agent"] == b)["id"], "close")
    chat_count(xr_app, 2)
    assert {x["agent"] for x in chats(page)} == {IDLE, c}
    for n, ref in enumerate([b, d], 3):
        hand_select(xr_app, ref)
        chat_count(xr_app, n)
    hand_select(xr_app, e)
    xr_app.until(
        f"window.__xr.panels().some(p => p.kind === 'chat' && p.agent === {json.dumps(e)})"
    )
    got = {x["agent"] for x in chats(page)}
    assert len(chats(page)) == 4 and e in got, got
    assert IDLE not in got, "the least recently focused chat made room"


def test_menu_bring_debug_and_exit_returns_to_the_start_page_which_opens_again(xr_app):
    page = open_preview(xr_app)
    assert "menu" in [x["kind"] for x in page.evaluate("window.__xr.panels()")]
    hand_select(xr_app, IDLE)
    chat_count(xr_app, 1)
    press(page, "xr-menu", "bring")
    view = page.evaluate("window.__xr.view()")
    assert view and abs(view["pos"][2] - 1.8) < 0.05, view
    chat = chats(page)[0]
    # after Bring to me the chat stands 1.2 m from the head
    assert abs((chat["pos"][0] ** 2 + chat["pos"][2] ** 2) ** 0.5 - 1.2) < 0.05, chat
    press(page, "xr-menu", "debug")
    xr_app.until("window.__xr.panels().some(p => p.kind === 'debug')")
    press(page, "xr-debug", "close")
    xr_app.until("!window.__xr.panels().some(p => p.kind === 'debug')")
    press(page, "xr-menu", "exit")
    expect(page.locator("#xr-canvas")).to_be_hidden(timeout=10000)
    expect(page.locator("#xr-msg")).to_contain_text("Session closed")
    expect(page.locator("#xr-msg")).to_have_class("closed")
    expect(page.get_by_test_id("xr-diag-log")).to_contain_text("preview closed (exit)")
    page.get_by_test_id("xr-preview").click()
    until(page, "!!(window.__xr && window.__xr.ready && window.__xrboot.ready)")


def test_the_start_page_lists_its_diagnostics_and_the_build(xr_app):
    install_mock(xr_app, xrmock={"vr": True, "ar": False, "live": False})
    open_start(xr_app)
    page = xr_app.page
    expect(page.get_by_test_id("xr-diag")).to_be_visible(timeout=10000)
    expect(page.get_by_test_id("xr-diag-log")).to_contain_text("loaded")
    expect(page.get_by_test_id("xr-build")).to_have_text(
        re.compile(r"^build [0-9a-f]{6,16}$"), timeout=10000
    )


def test_a_session_refused_twice_shows_the_restart_message(xr_app):
    """One try and one retry, a double click adds none, every session handed out is ended, and the
    report carries a one-line note."""
    install_mock(xr_app, xrmock={"vr": True, "ar": False, "live": False, "fake": True})
    open_start(xr_app)
    page = xr_app.page
    page.console_watch.allow(".")  # three logs the failed starts as errors
    expect(page.get_by_test_id("xr-enter-vr")).to_be_enabled(timeout=10000)
    page.get_by_test_id("xr-enter-vr").dblclick()
    expect(page.locator("#xr-msg")).to_contain_text("refused the session twice", timeout=20000)
    expect(page.locator("#xr-msg")).to_contain_text("restart the headset")
    calls = page.evaluate("window.__xrmockCalls")
    assert len(calls) == 2, calls
    assert calls[1]["at"] - calls[0]["at"] >= 700, calls
    ended = page.evaluate("window.__xrmockSessions.map(s => s.ended)")
    assert len(ended) == 2 and all(n >= 1 for n in ended), ended
    expect(page.get_by_test_id("xr-diag-log")).to_contain_text("refused twice")
    expect(page.locator("#xr-canvas")).to_be_hidden()

    def sends(r):
        return r.method == "POST" and r.url.endswith("/api/x/xr/probe")

    with page.expect_request(sends) as sent:
        page.get_by_test_id("xr-report").click()
    body = sent.value.post_data_json["report"]
    assert "note" in body and len(body["note"]) <= 200, body


def test_words_from_voice_only_become_a_draft_and_never_answer_a_permission(xr_app):
    page = open_preview(xr_app)
    panel = click_agent(xr_app, ASKS)
    press(page, panel["id"], "opt-1")
    xr_app.until("window.__xr.panels().some(p => p.kind === 'confirm')")
    page.evaluate("window.__xr.voiceText('first one')")
    xr_app.until(
        "window.__xr.panels().some(p => p.kind === 'chat' && (p.draft || '').includes('first one'))"
    )
    page.wait_for_timeout(600)  # a send or an answer would have gone out by now
    sent = [p for _, p in xr_app.writes if p.endswith(("/answer", "/send"))]
    assert not sent, sent


def test_the_confirm_panel_fills_a_bar_before_it_can_be_pressed(xr_app):
    page = open_preview(xr_app)
    panel = click_agent(xr_app, ASKS)
    press(page, panel["id"], "opt-1")
    conf = "window.__xr.paints().panels.find(x => x.id.endsWith('-c'))"
    xr_app.until(f"!!({conf}) && {conf}.bar > 0 && {conf}.bar < 1")
    xr_app.until("window.__xr.panels().some(p => p.kind === 'confirm' && p.confirmEnabled)")
    xr_app.until(f"{conf}.bar === null")


def test_pointer_moves_never_repaint_a_panel_or_rebuild_the_scene(still_app):
    """A pointer sweeping over a chat's buttons moves only the overlay: the static layer, the label
    atlas and the fleet meshes are not touched."""
    page = open_preview(still_app)
    hand_select(still_app, IDLE)
    chat_count(still_app, 1)
    chat = chats(page)[0]
    page.wait_for_timeout(1500)  # transcript and brief arrive and paint
    still_app.until("window.__xr.pending() === 0")  # the layout save and its answer are done
    page.wait_for_timeout(1200)

    def totals():
        paints = page.evaluate("window.__xr.paints()")
        return (
            sum(x["paints"] for x in paints["panels"]),
            paints["atlas"],
            paints["updates"],
        ), paints

    before, _ = totals()
    at = page.evaluate("pos => window.__xr.screenOfPoint(pos)", chat["pos"])
    for k in range(120):
        page.mouse.move(at["x"] - 240 + (k % 30) * 16, at["y"] - 260 + (k // 30) * 170)
        page.wait_for_timeout(10)
    after, paints = totals()
    assert after == before, (before, after)
    mine = next(x for x in paints["panels"] if x["id"] == chat["id"])
    assert mine["hoverChanges"] >= 2, mine  # the sweep did light buttons up
    assert mine["px"][0] == 2560, mine  # the focused chat is rasterised at 2560 px


def test_reduced_motion_is_a_menu_toggle_kept_per_device_and_lite_drops_the_particles(xr_app):
    page = open_preview(xr_app)
    assert page.evaluate("window.__xr.reduced()") is False
    press(page, "xr-menu", "motion")
    xr_app.until("window.__xr.reduced() === true")
    assert page.evaluate("JSON.parse(localStorage.getItem('xr-prefs')).reducedMotion") is True
    open_preview(xr_app)
    assert page.evaluate("window.__xr.reduced()") is True
    assert page.evaluate("window.__xr.debugInfo().reduced") is True
    press(page, "xr-menu", "motion")
    xr_app.until("window.__xr.reduced() === false")
    page.wait_for_timeout(400)  # the draw count of a settled frame
    assert page.evaluate("window.__xr.debugInfo().lite") is False
    full = page.evaluate("window.__xr.stats()")["drawCalls"]
    open_preview(xr_app, "preview=1&lite=1")
    page.wait_for_timeout(400)
    assert page.evaluate("window.__xr.debugInfo().lite") is True
    lite = page.evaluate("window.__xr.stats()")["drawCalls"]
    assert lite == full - 1, (full, lite)  # the dust motes are one draw call


def test_the_space_holds_the_fleets_agents_in_their_groups(xr_app):
    page = open_preview(xr_app)
    model = page.evaluate("window.__xr.model()")
    cards = page.evaluate("fetch('/api/fleet').then(r => r.json())")["cards"]
    live = {
        c["ref"]: c["group_id"]
        for c in cards
        if c.get("main", True) is not False and not c.get("sub") and c.get("state") != "dead"
    }
    got = {a["id"]: a["gid"] for a in model["agents"]}
    assert set(got) == set(live), set(got) ^ set(live)
    groups = {g["id"] for g in model["groups"]}
    for ref, gid in live.items():
        assert got[ref] in groups, (ref, got[ref])
        if gid:
            assert got[ref] == gid, (ref, got[ref], gid)
