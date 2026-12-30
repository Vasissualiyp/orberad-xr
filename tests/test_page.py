"""The headset page on a real server with the fixture fleet."""

import json
import re
from pathlib import Path

from orberad.testing import plugins

TREE = Path(__file__).resolve().parents[1]


def test_the_page_carries_the_listing_and_may_start_a_session(tmp_path):
    with plugins.fixture_server(TREE, home=tmp_path / "orberad-home") as server:
        reply = server.session.get("/x/xr/")
    assert reply.status == 200
    assert "xr-spatial-tracking=(self)" in reply.headers["permissions-policy"]
    html = reply.body.decode()
    assert "<title>orberad headset</title>" in html
    boot = json.loads(re.search(r'id="boot"[^>]*>(.*?)</script>', html, re.S).group(1))
    assert boot["xr"]["on"] is True and boot["xr"]["ro"] is False
    assert boot["xr"]["layout"]["name"] == "Main"
    assert boot["session"]["csrf"]
    assert re.search(r'src="/static/b/[0-9a-f]+/[^"]*xr\.js"', html)
    imports = json.loads(re.search(r'type="importmap"[^>]*>(.*?)</script>', html, re.S).group(1))
    assert re.fullmatch(r"/static/b/[0-9a-f]+/x/xr/xr\.js", imports["imports"]["@plugin/xr"])
    assert re.search(r'rel="stylesheet" href="/static/b/[0-9a-f]+/x/xr/xr\.css"', html)


def test_the_main_app_loads_the_entry_of_the_headset(tmp_path):
    with plugins.fixture_server(TREE, home=tmp_path / "orberad-home") as server:
        html = server.session.get("/app/agents").body.decode()
    assert re.search(r"/x/xr/app\.js", html)
    assert "xr.css" not in html
