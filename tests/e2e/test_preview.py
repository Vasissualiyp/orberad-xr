"""The headset view in the desktop preview, on the fixture fleet: a chat opened by the mouse ray,
scrolled and written to, a permission and a question answered, an agent moved between groups, a
Tuning slider changed, and a read-only viewer who can do none of it."""

import json

import pytest

from e2e.test_page import until

pytestmark = pytest.mark.e2e

IDLE = "box1/claude-fx18"  # idle, in the group docs, with a long transcript
ASKS = "box1/claude-fx02"  # waits for a permission
QUESTION = "box1/codex-fx03"  # waits for an answer to a question
UNGROUPED = "_ungrouped"


def preview(open_page, server, role="owner"):
    page = open_page(server, "/x/xr/?preview=1", role=role)
    until(page, "!!(window.__xr && window.__xr.ready && window.__xrboot.ready)")
    until(page, "window.__xr.model().agents.length > 0")
    page.wait_for_timeout(1500)  # the spheres come to rest
    posts = []
    base = server.url.rstrip("/")
    page.on(
        "request",
        lambda r: (
            posts.append((r.url.removeprefix(base), r.post_data)) if r.method != "GET" else None
        ),
    )
    return page, posts


def paths(posts):
    """the writes, without the stream's own list of watched agents"""
    return [path for path, _ in posts if path != "/api/watch"]


def get(page, path):
    return page.evaluate("p => fetch(p).then(r => r.json())", path)


def card(page, ref):
    return get(page, f"/api/agents/{ref}")["card"]


def groups_of(page):
    """{agent: its group id}"""
    return {c["ref"]: c["group_id"] for c in get(page, "/api/fleet")["cards"]}


def screen(page, world):
    at = page.evaluate("w => window.__xr.screenOfPoint(w)", world)
    assert at and "x" in at, (world, at)
    return at


def chat_of(page, ref):
    there = f"p.kind === 'chat' && p.agent === {json.dumps(ref)}"
    until(page, f"window.__xr.panels().some(p => {there} && p.rows > 0)")
    return next(
        p
        for p in page.evaluate("window.__xr.panels()")
        if p["kind"] == "chat" and p["agent"] == ref
    )


def open_chat(page, ref):
    at = page.evaluate("r => window.__xr.screenOf(r)", ref)
    page.mouse.move(at["x"], at["y"])
    page.wait_for_timeout(300)
    page.mouse.click(at["x"], at["y"])
    chat = chat_of(page, ref)
    page.wait_for_timeout(1500)  # the window flies to its place
    return chat["id"]


def click(page, panel, button):
    """A mouse click on a button of a panel, through the ray like any other."""
    world = page.evaluate("([p, b]) => window.__xr.panelButtonAt(p, b)", [panel, button])
    assert world, (panel, button)
    at = screen(page, world)
    page.mouse.click(at["x"], at["y"])


def close(page, panel):
    click(page, panel, "close")
    until(page, f"!window.__xr.panels().some(p => p.id === {json.dumps(panel)})")


def scroll_pos(page, panel):
    return page.evaluate("p => window.__xr.chatScroll(p).pos", panel)


def replied(page, ref, text):
    turns = get(page, f"/api/agents/{ref}/transcript?limit=4")["turns"]
    return any(t["role"] == "assistant" and t["text"] == f"reply: {text}" for t in turns)


def test_a_chat_opens_by_the_ray_scrolls_and_sends(server, open_page, shots):
    page, posts = preview(open_page, server)
    panel = open_chat(page, IDLE)
    middle = screen(page, chat_of(page, IDLE)["meshPos"])
    page.mouse.move(middle["x"], middle["y"])
    page.wait_for_timeout(300)
    before = scroll_pos(page, panel)
    for _ in range(3):
        page.mouse.wheel(0, -400)
        page.wait_for_timeout(200)
    until(page, f"window.__xr.chatScroll({json.dumps(panel)}).pos > {before + 200}")
    # Space is push to talk in the preview, so a typed message is one word
    page.keyboard.type("hello-preview")
    until(page, "window.__xr.panels().some(p => p.kind === 'chat' && p.draft === 'hello-preview')")
    assert paths(posts) == [] or all("/layouts/" in p for p in paths(posts)), posts
    page.keyboard.press("Enter")
    until(page, "window.__xr.toastLog().some(t => t.startsWith('Sent to'))")
    sent = [body for path, body in posts if path == f"/api/agents/{IDLE}/send"]
    assert [json.loads(body)["text"] for body in sent] == ["hello-preview"]
    until(page, "window.__xr.panels().some(p => p.kind === 'chat' && p.draft === '')")
    page.wait_for_timeout(4000)  # the reply streams in
    assert replied(page, IDLE, "hello-preview")
    page.screenshot(path=shots / "chat-sent.png")


def test_a_permission_goes_through_the_confirm_panel(server, open_page, shots):
    page, posts = preview(open_page, server)
    panel = open_chat(page, ASKS)
    click(page, panel, "opt-1")
    until(page, "window.__xr.panels().some(p => p.kind === 'confirm')")
    confirm = next(p for p in page.evaluate("window.__xr.panels()") if p["kind"] == "confirm")
    assert confirm["agent"] == ASKS and "pytest -q" in confirm["draft"]
    assert not [p for p in paths(posts) if p.endswith("/answer")]  # nothing before Confirm
    until(page, "window.__xr.panels().some(p => p.kind === 'confirm' && p.confirmEnabled)")
    page.screenshot(path=shots / "confirm.png")
    click(page, confirm["id"], "confirm")
    until(page, "!window.__xr.panels().some(p => p.kind === 'confirm')")
    until(page, "window.__xr.toastLog().some(t => t.startsWith('Sent 1'))")
    answers = [json.loads(body) for path, body in posts if path == f"/api/agents/{ASKS}/answer"]
    assert [(a["choice"], a["confirm"]) for a in answers] == [("1", True)]
    assert answers[0]["expect_since"]
    assert card(page, ASKS)["permission"] is None


def test_a_question_is_answered_by_its_option(server, open_page, shots):
    page, posts = preview(open_page, server)
    panel = open_chat(page, QUESTION)
    assert chat_of(page, QUESTION)["prompt"] == "question"
    page.screenshot(path=shots / "question.png")
    # the demo fleet's own words: what is sent is the first option's label, whatever it reads
    first = card(page, QUESTION)["question"]["parts"][0]["options"][0]["label"]
    assert first
    click(page, panel, "opt-1")
    until(page, "window.__xr.toastLog().some(t => t.startsWith('Answered'))")
    answers = [json.loads(body) for path, body in posts if path == f"/api/agents/{QUESTION}/answer"]
    assert [a["parts"] for a in answers] == [[{"key": "q0", "values": [first], "text": ""}]]
    assert card(page, QUESTION)["question"] is None


def drag(page, ref, group):
    """Right button held on an agent (grip), moved to a group's sphere, let go. The aim is low in
    the sphere: its middle holds project crystals, and a drop on one joins the project instead."""
    start = page.evaluate("r => window.__xr.screenOf(r)", ref)
    ball = next(g for g in page.evaluate("window.__xr.model().groups") if g["id"] == group)
    x, y, z = ball["pos"]
    target = [x, y - 0.65 * ball["r"], z]
    end = screen(page, target)
    page.mouse.move(start["x"], start["y"])
    page.wait_for_timeout(300)
    page.mouse.down(button="right")
    page.mouse.move(end["x"], end["y"], steps=12)
    page.wait_for_timeout(300)
    page.mouse.up(button="right")


def test_an_agent_moves_between_groups_and_a_drop_on_ungrouped_does_nothing(
    server, open_page, shots
):
    page, posts = preview(open_page, server)
    other = "g-demo-project"
    assert groups_of(page)[IDLE] == "g-docs"
    rev = get(page, "/api/groups")["rev"]
    there = f"window.__xr.model().agents.some(a => a.id === {json.dumps(IDLE)} && a.gid === "
    for group in (other, "g-docs"):
        drag(page, IDLE, group)
        until(page, there + f"{json.dumps(group)})")
        page.wait_for_timeout(1500)
        assert groups_of(page)[IDLE] == group
    drag(page, IDLE, UNGROUPED)
    page.wait_for_timeout(1500)
    assert groups_of(page)[IDLE] == "g-docs"
    ops = [json.loads(body) for path, body in posts if path == "/api/groups"]
    assert [(o["op"], o["group"], o["expect_rev"]) for o in ops] == [
        ("set", other, rev),
        ("set", "g-docs", rev + 1),
    ], ops
    page.screenshot(path=shots / "moved.png")


def test_a_tuning_slider_is_saved_and_announced(server, open_page, shots):
    page, posts = preview(open_page, server)
    page.evaluate(
        """() => { window.__changed = [];
          const stream = new EventSource('/api/events');
          stream.addEventListener('x.xr.changed', e => window.__changed.push(e.data)); }"""
    )
    page.wait_for_timeout(1000)
    listing = get(page, "/api/x/xr/")
    assert "tuning" not in listing  # nothing saved by this device yet
    page.evaluate("window.__xr.press('xr-menu', 'debug')")
    until(page, "window.__xr.panels().some(p => p.id === 'xr-debug')")
    page.evaluate("window.__xr.press('xr-debug', 'tuning')")
    until(
        page, "!!window.__xr.panelSpec('xr-debug').buttons.find(b => b.id === 't:alyx.coneDeg:inc')"
    )
    page.evaluate("window.__xr.press('xr-debug', 't:alyx.coneDeg:inc')")
    until(page, "window.__changed.length > 0")
    after = get(page, "/api/x/xr/")["tuning"]["values"]
    assert after["alyx.coneDeg"] > 25, after
    assert "/api/x/xr/tuning" in paths(posts)
    page.screenshot(path=shots / "tuning.png")


def test_a_viewer_cannot_send_answer_or_move(server, open_page, shots):
    page, posts = preview(open_page, server, role="viewer")
    assert page.evaluate("window.__xr.ro") is True
    groups = groups_of(page)
    drag(page, IDLE, "g-demo-project")
    page.wait_for_timeout(500)
    panel = open_chat(page, IDLE)
    page.keyboard.type("hello")
    page.keyboard.press("Enter")
    page.evaluate("window.__xr.voiceText('hello')")
    page.evaluate("p => window.__xr.press(p, 'send')", panel)
    close(page, panel)
    panel = open_chat(page, ASKS)
    page.evaluate("p => window.__xr.press(p, 'opt-1')", panel)
    page.wait_for_timeout(1500)
    assert not page.evaluate("window.__xr.panels().some(p => p.kind === 'confirm')")
    close(page, panel)
    panel = open_chat(page, QUESTION)
    page.evaluate("p => window.__xr.press(p, 'opt-1')", panel)
    page.wait_for_timeout(2500)
    assert paths(posts) == [], posts
    now = groups_of(page)  # the fixture fleet may gain an agent meanwhile
    assert {ref: now[ref] for ref in groups} == groups
    assert card(page, ASKS)["permission"] and card(page, QUESTION)["question"]
    page.screenshot(path=shots / "viewer.png")
