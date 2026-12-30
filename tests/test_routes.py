"""The routes on a real server with the fixture fleet."""

import json
from pathlib import Path

import pytest
from agentctl_core.testing import plugins
from agentctl_core.testing.web import pair

TREE = Path(__file__).resolve().parents[1]
BASE = "/api/x/xr"


@pytest.fixture
def server(tmp_path):
    with plugins.fixture_server(TREE, home=tmp_path / "actl-home") as running:
        yield running


def viewer_of(server):
    reply = server.session.post("/api/pair", {"via": "click", "viewer": True})
    assert reply.status == 200, reply.body
    return pair(server.url, reply.json()["link"])


def listing(session):
    reply = session.get(BASE + "/")
    assert reply.status == 200, reply.body
    return reply.json()


def test_the_owner_gets_a_main_layout_and_may_change_it(server):
    owner = server.session
    first = listing(owner)
    assert first["ro"] is False and first["layout"]["name"] == "Main"
    made = owner.post(BASE + "/layouts", {"name": "Desk"}).json()
    assert made["name"] == "Desk" and made["rev"] == 1
    saved = owner.post(f"{BASE}/layouts/{made['id']}", {"expect_rev": 1, "background": "void"})
    assert saved.status == 200 and saved.json()["rev"] == 2
    active = owner.post(BASE + "/active", {"id": first["active"]})
    assert active.json() == {"active": first["active"]}
    gone = owner.post(f"{BASE}/layouts/{made['id']}/delete", {})
    assert gone.json() == {"deleted": True, "active": first["active"]}


def test_a_viewer_reads_and_every_write_is_403(server):
    first = listing(server.session)
    viewer = viewer_of(server)
    seen = listing(viewer)
    assert seen["ro"] is True and seen["layout"]["id"] == first["layout"]["id"]
    lid = first["layout"]["id"]
    for path, body in (
        ("/layouts", {"name": "No"}),
        (f"/layouts/{lid}", {"expect_rev": 1}),
        (f"/layouts/{lid}/delete", {}),
        ("/active", {"id": lid}),
    ):
        reply = viewer.post(BASE + path, body)
        assert reply.status == 403 and reply.json()["code"] == "viewer", path


def test_a_stale_save_is_409_with_the_current_layout(server):
    lid = listing(server.session)["layout"]["id"]
    server.session.post(f"{BASE}/layouts/{lid}", {"expect_rev": 1, "name": "Desk"})
    reply = server.session.post(f"{BASE}/layouts/{lid}", {"expect_rev": 1, "name": "Late"})
    assert reply.status == 409 and reply.json()["error"] == "stale"
    assert reply.json()["layout"]["name"] == "Desk" and reply.json()["layout"]["rev"] == 2


def test_a_bad_id_is_404_and_an_unknown_key_is_400(server):
    lid = listing(server.session)["layout"]["id"]
    for path in ("/layouts/x-nope", "/layouts/x-deadbeef", "/layouts/x-nope/delete"):
        reply = server.session.post(BASE + path, {"expect_rev": 1} if "delete" not in path else {})
        assert reply.status == 404 and reply.json()["error"] == "no such layout", path
    for path, body in (
        ("/layouts", {"nam": "x"}),
        (f"/layouts/{lid}", {"expect_rev": 1, "zzz": 1}),
        (f"/layouts/{lid}/delete", {"x": 1}),
        ("/active", {"id": lid, "x": 1}),
    ):
        reply = server.session.post(BASE + path, body)
        assert reply.status == 400 and reply.json()["error"] == "unknown field", path


def test_a_write_is_published_to_the_stream(server):
    listing(server.session)
    stream = server.session.stream("/api/events?tab=t1")
    try:
        assert stream.status == 200
        made = server.session.post(BASE + "/layouts", {"name": "Desk"}).json()
        event = ""
        for _ in range(400):
            line = stream.readline().decode().rstrip("\n")
            if line.startswith("event:"):
                event = line.partition(":")[2].strip()
            elif line.startswith("data:") and event == "x.xr.changed":
                data = json.loads(line.partition(":")[2])
                break
        else:
            raise AssertionError("no x.xr.changed frame")
    finally:
        stream.connection.close()
    assert data["kind"] == "create" and data["id"] == made["id"] and data["rev"] == 1
    assert len(data["device"]) == 8
