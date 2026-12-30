"""A chat panel in the desktop preview: markdown is painted, not shown as its source, and Send
shows that it is sending, ignores a second press and turns to an error that the next press
retries."""

import json

import pytest

from e2e.xrapp import IDLE, click_agent, open_preview

pytestmark = pytest.mark.e2e

TURNS = [
    {
        "id": "m1",
        "role": "assistant",
        "text": "## Beds\nDig the **long** bed, then *maybe* the `short` one, ~~not~~ today.\n"
        "- beans **here**\n- peas\n```\ncount beds\n```",
    },
    {"id": "m2", "role": "user", "text": "now **water them**"},
]

# every text the canvas paints, with its font
_RECORD_JS = """(() => {
  const f = CanvasRenderingContext2D.prototype.fillText;
  window.__drawn = [];
  CanvasRenderingContext2D.prototype.fillText = function (s, x, y, m) {
    if (window.__drawn.length < 20000) window.__drawn.push([String(s), this.font]);
    return f.call(this, s, x, y, m);
  };
})()"""


def transcript(page, turns):
    """Answer the transcript of every agent with `turns`."""

    def answer(route):
        real = route.fetch().json()
        route.fulfill(json={**real, "turns": turns})

    page.route("**/api/agents/*/*/transcript?*", answer)


def test_a_chat_draws_markdown_without_literal_stars(xr_app):
    """The painted texts carry no `**`, backticks or `~~`; the bold word is in a bold font."""
    page = xr_app.page
    transcript(page, TURNS)
    page.add_init_script(_RECORD_JS)
    open_preview(xr_app)
    click_agent(xr_app, IDLE)
    xr_app.until("window.__drawn.some(d => d[0] === 'long')", timeout=20000)
    xr_app.until("window.__drawn.some(d => d[0] === 'count beds')")
    drawn = page.evaluate("window.__drawn")
    texts = [d[0] for d in drawn]
    assert not [t for t in texts if "**" in t or "~~" in t or "`" in t], [
        t for t in texts if "**" in t or "`" in t
    ][:5]
    bold = [d for d in drawn if d[0] == "long"]
    assert any(d[1].startswith("7") for d in bold), bold
    assert any(d[0] == "count beds" and "monospace" in d[1] for d in drawn)
    assert "water them" in texts


def test_send_shows_sending_at_once_ignores_double_presses_and_turns_red_with_retry(xr_app):
    """Pressing Send puts the chat into `sending` before the server answers, a second press sends
    nothing more, the answer returns it to normal; a failure turns it to `error` and the next press
    retries the same text."""
    page = open_preview(xr_app)
    page.console_watch.allow(r"500 \(Internal Server Error\)")  # the failing send is on purpose
    panel = click_agent(xr_app, IDLE)
    cid = panel["id"]
    same = f"x.id === {json.dumps(cid)}"
    calls, held = [], []

    def hold(route):
        calls.append(route.request.post_data_json)
        held.append(route)

    page.route(f"**/api/agents/{IDLE}/send", hold)

    def draft(text):
        xr_app.until(f"window.__xr.panels().some(x => {same} && x.draft === '{text}')")

    def answered(status, body):
        """Answer the one send that is held."""
        for _ in range(200):
            if held:
                break
            page.wait_for_timeout(50)
        held.pop().fulfill(status=status, json=body)

    def phase(*names):
        xr_app.until(
            f"{json.dumps(names)}.includes(window.__xr.chatSend({json.dumps(cid)}).phase)",
            timeout=15000,
        )

    page.keyboard.type("hello")
    draft("hello")
    first = page.evaluate(
        "([id, b]) => { window.__xr.press(id, b); window.__xr.press(id, b);"
        " return window.__xr.chatSend(id).phase; }",
        [cid, "send"],
    )
    assert first == "sending", first
    answered(200, {"ok": True})
    phase("sent", "idle")
    assert [c["text"] for c in calls] == ["hello"], calls
    draft("")
    # a failure, then the retry
    page.keyboard.type("again")
    draft("again")
    page.evaluate("([id, b]) => window.__xr.press(id, b)", [cid, "send"])
    answered(500, {"error": "boom"})
    phase("error")
    kept = page.evaluate(f"window.__xr.panels().find(x => {same}).draft")
    assert kept == "again", "the text is kept for the retry"
    page.evaluate("([id, b]) => window.__xr.press(id, b)", [cid, "send"])
    answered(200, {"ok": True})
    phase("sent", "idle")
    assert [c["text"] for c in calls] == ["hello", "again", "again"], calls
