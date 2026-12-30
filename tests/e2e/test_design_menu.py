"""The menu, Debug, Tuning, Movesets / Screenshots, the chat (permission and question), confirm and
the toast in the desktop preview: the layout audit in the browser, with the real fonts, is empty for
every panel; the Debug switch hides Tuning and is persisted across a reload. `XR_DESIGN_OUT=DIR`
dumps the canvases; `XR_GOLDENS=1` also compares them with a local baseline (xrdesign.py)."""

import os

import pytest

from e2e import xrdesign
from e2e.test_page import until
from e2e.xrapp import ASKS, QUESTION, click_agent, on_tab, open_preview, press

pytestmark = pytest.mark.e2e

OPTIONS = [
    f"Option {i + 1}: {text}"
    for i, text in enumerate(
        [
            "rewrite the planner so beds are picked by light and then by size",
            "keep the current planner and add a count of the free beds",
            "give every bed a page of its own that shows its days for watering",
            "wait for the seed order, since it may change all of this",
            "leave the beds alone this year and only repaint the old fence",
            "none of these",
        ]
    )
]


def dump(page, pid, name):
    out = os.environ.get("XR_DESIGN_OUT")
    if out:
        xrdesign.dump_panel(page, pid, out, name)


def check(page, pid, name, golden=True):
    """Both audits are empty with the real fonts."""
    page.wait_for_timeout(500)
    dump(page, pid, name)
    assert xrdesign.audit(page, pid) == [], (pid, name, xrdesign.audit(page, pid))
    assert page.evaluate("id => window.__xr.layoutAudit(id)", pid) == []
    if golden:
        xrdesign.golden(page, pid, name)


def has_panel(app, pid):
    app.until(f"[...globalThis.__xrPanelAudit().keys()].includes('{pid}')")


def gone(page, pid):
    return not page.evaluate("pid => [...globalThis.__xrPanelAudit().keys()].includes(pid)", pid)


def one_window(app):
    assert (
        app.page.evaluate(
            "[...globalThis.__xrPanelAudit().keys()]"
            ".filter(k => /^xr-(tuning|movesets|shots)$/.test(k))"
        )
        == []
    )


def pref(page, name):
    return page.evaluate("n => JSON.parse(localStorage.getItem('xr-prefs') || '{}')[n]", name)


def test_menu_in_all_three_aims(xr_app):
    p = open_preview(xr_app)
    for aim in ["ray", "gravity", "alyx"]:
        assert p.evaluate("window.__xr.menu().id") == "xr-menu"
        check(p, "xr-menu", f"menu-{aim}")
        press(p, "xr-menu", "aim")
        p.wait_for_timeout(200)
    # back on ray: the wrist label and motion toggle change the layout, not the audit
    press(p, "xr-menu", "wrist")
    press(p, "xr-menu", "motion")
    check(p, "xr-menu", "menu-right-still", golden=False)


@pytest.mark.timeout(300)
def test_debug_switch_tuning_sets_and_persistence(xr_app):
    p = open_preview(xr_app)
    assert pref(p, "debugUi") in (None, False)
    press(p, "xr-menu", "debug")
    has_panel(xr_app, "xr-debug")
    assert pref(p, "debugUi") is True
    check(p, "xr-debug", "debug", golden=False)  # its readouts are live numbers: audit only
    press(p, "xr-debug", "tuning")
    on_tab(xr_app, "tuning")  # the tabs are pages of the one Debug panel
    one_window(xr_app)
    for i in range(48):  # every page and sub-screen is audited with the real fonts
        assert xrdesign.audit(p, "xr-debug") == [], (i, xrdesign.audit(p, "xr-debug"))
        if i in (0, 5):
            check(p, "xr-debug", f"tuning-p{i:02d}")
        press(p, "xr-tuning", "next")  # the old id addresses the Debug panel on its Tuning tab
        p.wait_for_timeout(40)
    press(p, "xr-debug", "log")
    # Movesets and Screenshots
    press(p, "xr-debug", "sets")
    on_tab(xr_app, "sets")
    one_window(xr_app)
    check(p, "xr-debug", "sets-movesets")
    press(p, "xr-debug", "other")
    on_tab(xr_app, "shots")
    check(p, "xr-debug", "sets-shots")
    press(p, "xr-debug", "other")  # the Shots page has the button back to the movesets
    on_tab(xr_app, "sets")
    # a toast (Mark outside a recording says so)
    press(p, "xr-debug", "mark")
    has_panel(xr_app, "xr-toasts")
    p.wait_for_timeout(300)
    dump(p, "xr-toasts", "toast")
    # the switch off closes every debug panel; the pref stays across a reload as "off"; turning it
    # on again is persisted as "on"
    press(p, "xr-menu", "debug")
    p.wait_for_timeout(300)
    assert gone(p, "xr-debug")
    assert p.evaluate("window.__xr.debugTab()") is None
    assert pref(p, "debugUi") is False
    press(p, "xr-menu", "debug")
    p.wait_for_timeout(300)
    assert pref(p, "debugUi") is True
    p.set_default_navigation_timeout(60000)
    p.goto("about:blank")  # a busy software-GL page is left first, then loaded fresh
    p = open_preview(xr_app)
    assert pref(p, "debugUi") is True


def test_chat_with_a_permission_and_confirm(xr_app):
    p = open_preview(xr_app)
    chat = click_agent(xr_app, ASKS)
    assert chat["prompt"] == "permission"
    check(p, chat["id"], "chat-permission")
    press(p, chat["id"], "opt-2")
    xr_app.until("window.__xr.panels().some(x => x.kind === 'confirm')")
    conf = next(x for x in p.evaluate("window.__xr.panels()") if x["kind"] == "confirm")
    p.wait_for_timeout(700)  # Confirm is enabled after 600 ms
    check(p, conf["id"], "confirm-permission")
    press(p, conf["id"], "cancel")


def test_chat_ids_still_dispatch_and_sit_where_the_redesign_put_them(xr_app):
    """Close is the header's icon button, send/clear sit inside the draft field, every id still
    presses without a console error. (The microphone is drawn only with a voice provider; the
    fixture server has none.)"""
    p = open_preview(xr_app)
    chat = click_agent(xr_app, ASKS)
    assert chat["prompt"] == "permission"
    for bid in ("close", "send", "up", "down"):
        assert p.evaluate("([id, b]) => window.__xr.panelButtonAt(id, b)", [chat["id"], bid]), bid
    # no draft: Send and Clear do nothing, the scroll arrows kick, Continue is refused while the
    # agent asks
    p.console_watch.allow(r"status of 409 .*/send\]")  # the server refuses that Continue
    for bid in ("up", "down", "clear", "continue", "send"):
        press(p, chat["id"], bid)
    press(p, chat["id"], "close")
    xr_app.until(f"!window.__xr.panels().some(x => x.id === '{chat['id']}')")


def test_chat_with_a_six_option_question(xr_app):
    p = xr_app.page

    def six_options(route):
        answer = route.fetch()
        data = answer.json()
        # the fleet's cards and the one agent's view carry the same question
        cards = data["cards"] if "cards" in data else [data["card"]]
        part = next(c for c in cards if c["ref"] == QUESTION)["question"]["parts"][0]
        part["options"] = [{"n": str(i + 1), "label": label} for i, label in enumerate(OPTIONS)]
        part["text"] = "Which of these fits the garden best? " + (
            "Each plan moves some beds and keeps the others where they are. " * 8
        )
        route.fulfill(response=answer, json=data)

    p.route("**/api/fleet", six_options)
    p.route(f"**/api/agents/{QUESTION}", six_options)
    open_preview(xr_app)
    chat = click_agent(xr_app, QUESTION)
    assert chat["prompt"] == "question"
    for n in range(1, 7):
        assert p.evaluate(
            "([id, b]) => window.__xr.panelButtonAt(id, b)", [chat["id"], f"opt-{n}"]
        ), n
    check(p, chat["id"], "chat-question")
    # the transcript's window ends above the prompt box
    until(p, f"!!window.__xr.chatScroll('{chat['id']}').info")
    info = p.evaluate("id => window.__xr.chatScroll(id).info", chat["id"])
    assert info["viewBot"] < 1030 - 100, info
    p.unroute_all(behavior="ignoreErrors")
