"""The widget gallery in a browser (`/x/xr/?preview=1&gallery=1`): every page is drawn, the pages
and fit cases of other plugins too, and the console stays clean.

The plugin here has the sample kind's gallery page and one whose page throws."""

import base64
import shutil
from pathlib import Path

import pytest
from agentctl_core.testing import browser, plugins

from e2e import xrdesign

pytestmark = pytest.mark.e2e

ROOT = Path(__file__).resolve().parents[2]
SAMPLE = ROOT / "tests" / "js" / "samplekind.mjs"
OWN = ["switches", "choices", "buttons", "lists", "status", "empty", "help"]

KIT = """
from pathlib import Path

from agentctl_core.kernel.contrib import AssetBundle


class Plugin:
    id = owner = "plantkit"
    requires = ("xr",)

    def register(self, api):
        static = str(Path(__file__).parent / "static")
        api.points.contribute(
            "core.assets", AssetBundle("plantkit", static, entries=("xr.js",), surface="xr.page")
        )
"""

XR_JS = """
import { sample } from './samplekind.js';

export function register(sdk) {
  const s = sample();
  sdk.points.contribute('xr.gallery', s.gallery());
  sdk.points.contribute('xr.gallery', {
    id: 'broken',
    label: 'Broken',
    page: () => {
      throw new Error('the page broke');
    },
  });
  sdk.points.contribute('xr.fit_cases', s.fitCase());
}
"""


@pytest.fixture
def plugin_env(tmp_path):
    tree = plugins.make_tree(tmp_path / "plantkit", "plantkit", body=KIT, requires={"xr": "*"})
    static = tree / "src" / "actl_plantkit" / "static"
    static.mkdir()
    (static / "xr.js").write_text(XR_JS, encoding="utf-8")
    shutil.copy(SAMPLE, static / "samplekind.js")
    home = plugins.home_with([ROOT, tree], tmp_path / "actl-home")
    return {"ACTL_HOME": str(home)}


@pytest.mark.parametrize("role", ["owner", "viewer"])
def test_the_gallery_draws_every_page(server, open_page, shots, role):
    page = open_page(server, "/x/xr/?preview=1&gallery=1", role=role, viewport=browser.DESKTOP)
    writes = []
    page.on("request", lambda r: r.method != "GET" and writes.append(r.url))
    page.wait_for_function("() => !!(window.__xrboot?.ready && window.__xr?.gallery)")
    panels = page.evaluate("() => window.__xr.panels()")
    assert [p["name"] for p in panels] == [*OWN, "plant", "broken"]
    for panel in panels:
        pid = panel["id"]
        assert page.evaluate("id => window.__xr.layoutAudit(id)", pid) == [], pid
        assert xrdesign.audit(page, pid) == [], (pid, xrdesign.audit(page, pid))
        if panel["name"] in OWN and role == "owner":  # a local baseline, when asked for
            xrdesign.golden(page, pid, f"gallery-{panel['name']}")
        url = page.evaluate("id => window.__xr.panelCanvases(id)[0].toDataURL('image/png')", pid)
        picture = base64.b64decode(url.split(",", 1)[1])
        assert len(picture) > 5000, pid
        (shots / f"gallery-{panel['name']}-{role}.png").write_bytes(picture)
    assert page.evaluate("() => window.__xr.fitCases()") == [{"id": "plant-page", "problems": []}]
    page.evaluate("() => window.__xr.press('xr-gallery-switches', 'gx-sw-motion')")
    assert page.evaluate("() => window.__xr.state().sw.motion") is False
    page.screenshot(path=shots / f"gallery-view-{role}.png")
    assert writes == []
