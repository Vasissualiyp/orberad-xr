"""The request bodies the headset page sends to core, sent by its own kernel/net.js to a fixture
server: a permission answer, a question reply, a sent text and the group operations."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from agentctl_core.testing import plugins
from agentctl_core.testing.web import pair

TREE = Path(__file__).resolve().parents[1]
NET = TREE / "src/actl_xr/static/kernel/net.js"

# Runs api[name](...args) of net.js with the cookie, origin and token of a paired client.
# `meanwhile` is a group operation of somebody else that lands just before the first write.
DRIVER = """
const [net, url, headers, name, args, meanwhile] = JSON.parse(process.argv[1]);
let other = meanwhile;
const real = globalThis.fetch;
const sent = [];
globalThis.fetch = async (path, o = {}) => {
  if (o.body) sent.push(JSON.parse(o.body));
  if (o.body && other) {
    const body = JSON.stringify(other);
    other = null;
    const all = { ...o.headers, ...headers };
    const done = await real(url + '/api/groups', { ...o, body, headers: all });
    if (!done.ok) throw new Error('the other operation failed');
  }
  return real(url + path, { ...o, headers: { ...o.headers, ...headers } });
};
const N = await import(net);
N.init({ csrf: headers['x-actl-csrf'] });
let out;
try {
  out = { status: 200, value: await N.api[name](...args) };
} catch (e) {
  out = { status: e.status, code: e.data?.code, error: e.message };
}
console.log(JSON.stringify({ ...out, sent }));
"""


@pytest.fixture
def server(tmp_path):
    with plugins.fixture_server(TREE, home=tmp_path / "actl-home") as running:
        yield running


def call(session, name, *args, meanwhile=None):
    headers = session.headers()
    headers["origin"] = session.origin
    url = session.origin
    data = json.dumps([NET.as_uri(), url, headers, name, list(args), meanwhile])
    node = shutil.which("node")
    done = subprocess.run(
        [node, "--input-type=module", "-e", DRIVER, data],
        capture_output=True,
        text=True,
        check=True,
        timeout=30,
    )
    return json.loads(done.stdout)


def agents(server):
    return server.session.get("/api/fleet").json()["cards"]


def asking(server, kind, parts=None):
    """The fixture's agent with a question of this kind (or a permission)."""
    for a in agents(server):
        if kind == "permission" and a.get("permission"):
            return a
        q = a.get("question")
        if q and q["kind"] == kind and (parts is None or len(q["parts"]) == parts):
            return a
    raise AssertionError(f"the fixture has no {kind} agent")


def since(agent):
    return agent["state_since"]


def viewer_of(server):
    made = server.session.post("/api/pair", {"via": "click", "viewer": True})
    return pair(server.url, made.json()["link"])


def test_a_permission_answer(server):
    a = asking(server, "permission")
    ref = a["ref"]
    # text is not sent while the prompt is open
    refused = call(server.session, "send", ref, "hello")
    assert (refused["status"], refused["code"]) == (409, "permission_pending")
    assert call(viewer_of(server), "answer", ref, "1", "Yes", since(a))["status"] == 403
    # the number and the words are those of an offered option (core's real backend compares them;
    # the fixture's does not)
    offered = [(str(o["n"]), o["label"]) for o in a["permission"]["options"]]
    assert ("1", "Yes") in offered
    old = call(server.session, "answer", ref, "1", "Yes", "2000-01-01T00:00:00Z")
    assert (old["status"], old["code"]) == (409, "stale")
    done = call(server.session, "answer", ref, 1, "Yes", since(a))
    assert done["status"] == 200, done
    assert done["sent"] == [
        {"choice": "1", "label": "Yes", "expect_since": since(a), "confirm": True, "via": "click"}
    ]


def test_a_question_is_replied_to_by_part(server):
    a = asking(server, "fake")
    part = a["question"]["parts"][0]
    reply = [{"key": part["key"], "values": [part["options"][1]["label"]], "text": ""}]
    done = call(server.session, "reply", a["ref"], reply, since(a))
    assert done["status"] == 200, done


def test_a_typed_reply_to_a_form_question_with_one_required_part(server):
    a = asking(server, "claude")
    parts = a["question"]["parts"]
    # two parts are required here: one reply is not enough, which is why the page does not try
    one = [{"key": parts[0]["key"], "values": [parts[0]["options"][0]["label"]], "text": ""}]
    assert call(server.session, "reply", a["ref"], one, since(a))["status"] >= 400
    both = [*one, {"key": parts[1]["key"], "values": [], "text": "sample"}]
    done = call(server.session, "reply", a["ref"], both, since(a))
    assert done["status"] == 200, done


def test_a_sent_text(server):
    a = next(a for a in agents(server) if a["state"] == "idle" and a["kind"] == "claude")
    done = call(server.session, "send", a["ref"], "continue")
    assert done["status"] == 200, done
    assert done["sent"] == [{"text": "continue"}]


def idle_in_docs(server):
    found = (a for a in agents(server) if a["group_id"] == "g-docs" and a["state"] == "idle")
    return next(found)["ref"]


def group_of(server, ref):
    return next(a for a in agents(server) if a["ref"] == ref)["group_id"]


def test_group_operations(server):
    ref = idle_in_docs(server)
    moved = call(server.session, "moveAgents", [ref], "g-demo-project")
    assert moved["status"] == 200, moved
    assert group_of(server, ref) == "g-demo-project"

    for ungrouped in ("_ungrouped", "__none"):
        back = call(server.session, "moveAgents", [ref], ungrouped)
        assert back["status"] == 200, back
        assert back["sent"][0]["auto"] is True and "group" not in back["sent"][0]
        # no longer set by hand: the rules decide (none of the fixture's matches this agent)
        assigned = server.session.get("/api/groups").json()["assign"].get(ref)
        assert not assigned or assigned["source"] != "manual"
        assert group_of(server, ref) != "g-demo-project"

    made = call(server.session, "newGroup", "Sample group")
    gid = made["value"]["group"]["id"]
    assert made["value"]["group"]["name"] == "Sample group"
    assert call(server.session, "moveAgents", [ref], gid)["status"] == 200
    assert group_of(server, ref) == gid


def test_a_group_operation_on_a_registry_that_moved_on_is_sent_once_more(server):
    ref = idle_in_docs(server)
    before = server.session.get("/api/groups").json()["rev"]
    other = {"op": "new", "name": "Made meanwhile"}
    moved = call(server.session, "moveAgents", [ref], "g-demo-project", meanwhile=other)
    assert moved["status"] == 200, moved
    # the second try names the revision core answered with: it is never a blind write
    assert [body["expect_rev"] for body in moved["sent"]] == [before, before + 1]
    assert group_of(server, ref) == "g-demo-project"


def test_a_viewer_is_refused_every_write_the_page_can_make(server):
    viewer = viewer_of(server)
    idle, ask = idle_in_docs(server), asking(server, "fake")
    part = {"key": ask["question"]["parts"][0]["key"], "values": [], "text": "x"}
    before = server.session.get("/api/groups").json()
    writes = [
        ("send", idle, "hello"),
        ("reply", ask["ref"], [part], since(ask)),
        ("moveAgents", [idle], "g-demo-project"),
        ("joinProject", [idle], "p-docs"),
        ("collapseProject", "p-docs", True),
        ("newGroup", "Sample group"),
        ("xrCreate", "Sample"),
        ("xrSave", "x-00000000", {"expect_rev": 0}),
        ("xrActive", "x-00000000"),
        ("xrTuning", 0, {}),
    ]
    for name, *args in writes:
        assert call(viewer, name, *args)["status"] == 403, name
    after = server.session.get("/api/groups").json()
    assert (after["rev"], after["projects_rev"]) == (before["rev"], before["projects_rev"])


def test_project_operations(server):
    ref = idle_in_docs(server)
    joined = call(server.session, "joinProject", [ref], "p-docs")
    assert joined["status"] == 200, joined
    assert next(a for a in agents(server) if a["ref"] == ref)["project_id"] == "p-docs"
    folded = call(server.session, "collapseProject", "p-docs", True)
    assert folded["status"] == 200, folded
