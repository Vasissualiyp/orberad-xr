"""The upload routes on a real server: who may post, the size caps, and that nothing comes back."""

import base64
import json
from pathlib import Path

import pytest
from agentctl_core.testing import plugins
from agentctl_core.testing.web import pair

from actl_xr import movesets, probes, shots
from probedata import jpeg, moveset, report

TREE = Path(__file__).resolve().parents[1]
BASE = "/api/x/xr"
SHOT = {"id": "web1made", "name": "blue kettle", "image": base64.b64encode(jpeg()).decode()}


@pytest.fixture
def home(tmp_path):
    return tmp_path / "actl-home"


@pytest.fixture
def server(home):
    with plugins.fixture_server(TREE, home=home) as running:
        yield running


def state(home) -> Path:
    found = list(home.rglob("plugins/xr"))
    assert len(found) == 1, found
    return found[0]


def viewer_of(server):
    reply = server.session.post("/api/pair", {"via": "click", "viewer": True})
    assert reply.status == 200, reply.body
    return pair(server.url, reply.json()["link"])


def test_the_owner_uploads_and_the_files_are_there(server, home):
    owner = server.session
    made = {**report(), "movesets": [moveset()], "camera": {"w": 64}}
    reply = owner.post(BASE + "/probe", {"report": made})
    assert reply.status == 200 and reply.json()["ok"] is True, reply.body
    reply = owner.post(BASE + "/shot", SHOT)
    assert reply.json() == {"ok": True, "id": "web1made", "bytes": len(jpeg())}, reply.body
    reply = owner.post(BASE + "/shot", {"id": "web1made", "name": "green kettle"})
    assert reply.status == 200, reply.body
    root = state(home)
    row = probes.probes(root)[-1]
    assert row["camera"] == {"w": 64} and len(row["device"]) == 8
    assert movesets.movesets(root)[-1]["id"] == "made01"
    assert shots.shot(root, "green kettle")[0]["id"] == "web1made"


def test_a_viewer_is_403_on_every_upload_with_and_without_the_csrf_header(server, home):
    server.session.get(BASE + "/")
    viewer = viewer_of(server)
    for path, body in (("/probe", {"report": report()}), ("/shot", SHOT)):
        reply = viewer.post(BASE + path, body)
        assert reply.status == 403 and reply.json()["code"] == "viewer", path
        bare = {
            "origin": viewer.origin,
            "cookie": viewer.cookie,
            "content-type": "application/json",
        }
        reply = viewer.raw("POST", BASE + path, json.dumps(body).encode(), bare)
        assert reply.status == 403 and reply.json()["code"] == "csrf", path
    root = state(home)
    assert not (root / probes.PROBES).exists() and not shots.shots_dir(root).exists()


def test_a_body_over_the_cap_is_413_before_it_is_parsed(server):
    for path, cap in (("/probe", 256 * 1024), ("/shot", 900 * 1024)):
        # not JSON at all: a parser would answer 400
        reply = server.session.post(BASE + path, b"x" * (cap + 1))
        assert reply.status == 413 and reply.json()["code"] == "too_large", path
        assert server.session.post(BASE + path, b"x" * 100).status == 400, path


def test_nan_wrong_types_and_unknown_fields_are_refused(server):
    post = server.session.post
    for path, raw in (
        ("/probe", b'{"report": {"fps": NaN}}'),
        ("/probe", b'{"report": {"fps": 1e999}}'),
        ("/probe", b'{"report": "nope"}'),
        ("/probe", b'{"report": [1]}'),
        ("/probe", b"{}"),
        ("/probe", b"[]"),
        ("/probe", b'{"report": {}, "path": "x"}'),
        ("/shot", b'{"id": "web1made", "meta": {"ms": NaN}}'),
        ("/shot", b'{"id": 5, "image": "x"}'),
        ("/shot", b'{"id": "../../etc", "name": "x"}'),
    ):
        reply = post(BASE + path, raw)
        assert reply.status == 400, (path, raw, reply.body)
    assert post(BASE + "/shot", {**SHOT, "image": "nope!"}).status == 400
    assert post(BASE + "/shot", {**SHOT, "path": "x"}).status == 400
    assert post(BASE + "/probe", {"report": {"note": "y" * 33000}}).status == 413


def test_too_many_screenshots_are_429(server):
    seen = [server.session.post(BASE + "/shot", {**SHOT, "id": f"rate{i:03d}"}) for i in range(13)]
    assert [r.status for r in seen] == [200] * 12 + [429]
    assert seen[-1].json()["code"] == "rate"


def test_the_uploads_are_audited_by_name_and_without_their_texts(server, home):
    # core's line keeps a single short word as an id; texts and long values only as their length
    image = base64.b64encode(jpeg(pad=200)).decode()
    server.session.post(BASE + "/probe", {"report": {"note": "SECRET note", "log": ["SECRET log"]}})
    server.session.post(BASE + "/shot", {**SHOT, "name": "SECRET shot", "image": image})
    found = [p for p in home.rglob("*audit*") if p.is_file()]
    text = "".join(p.read_text() for p in found)
    assert "xr.probe" in text and "xr.shot" in text, found
    assert "SECRET" not in text and image not in text


def test_no_listing_and_no_page_carries_an_upload(server):
    owner = server.session
    owner.post(
        BASE + "/probe",
        {
            "report": {
                "note": "SECRETNOTE",
                "log": ["SECRETLOG"],
                "movesets": [moveset(name="SECRETSET")],
            }
        },
    )
    owner.post(BASE + "/shot", {**SHOT, "name": "SECRETSHOT"})
    viewer = viewer_of(server)
    for session in (viewer, owner):
        listing = session.get(BASE + "/")
        assert listing.status == 200
        page = session.get("/x/xr/")
        assert page.status == 200
        for found in (listing.body, page.body):
            assert b"SECRET" not in found
        assert not {"probes", "movesets", "shots", "log"} & set(listing.json())
        assert session.get(BASE + "/probe").status in (404, 405)


def test_a_broken_state_folder_does_not_break_the_listing(server, home):
    assert server.session.get(BASE + "/").status == 200
    root = state(home)
    (root / probes.PROBES).write_bytes(b"\xff\x00")
    for d in (movesets.movesets_dir(root), shots.shots_dir(root)):
        d.mkdir()
        (d / "bad.json").write_text("{")
    assert server.session.get(BASE + "/").status == 200
    assert server.session.post(BASE + "/probe", {"report": {}}).status == 200
    assert server.session.post(BASE + "/shot", SHOT).status == 200


def test_the_keep_settings_count(tmp_path):
    home = tmp_path / "actl-home"
    plugins.home_with(TREE, home)
    named = next(home.rglob("10-plugins.toml"))
    (named.parent / "20-xr.toml").write_text("[plugins.xr]\nprobes_keep = 2\nshots_keep = 1\n")
    with plugins.fixture_server(TREE, home=home) as server:
        for i in range(4):
            server.session.post(BASE + "/probe", {"report": {"note": f"n{i}"}})
            server.session.post(BASE + "/shot", {**SHOT, "id": f"kept{i:02d}"})
    root = state(home)
    assert [r["note"] for r in probes.probes(root)] == ["n2", "n3"]
    assert [r["id"] for r in shots.shots(root)] == ["kept03"]
