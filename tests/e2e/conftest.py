"""Browser tests: a server with the plugin, on the fixture fleet or a real one.

The page draws with WebGL, so the browser is launched here: Chromium without a graphics card draws
with SwiftShader. Sizes and the console watch come from `agentctl_core.testing.browser`.
"""

import os
from pathlib import Path

import pytest

sync_api = pytest.importorskip("playwright.sync_api")

from agentctl_core.auth.pairing import Pairing  # noqa: E402
from agentctl_core.kernel.paths import Paths  # noqa: E402
from agentctl_core.testing import browser, plugins, web  # noqa: E402
from agentctl_core.web.cmd import new_pairing  # noqa: E402

from e2e import xrtime  # noqa: E402
from e2e.roomkit import App  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
NO_BROWSERS = "PLAYWRIGHT_BROWSERS_PATH is unset: run them in nix develop of agentctl-core"
# WebGL2 without a graphics card: ANGLE on SwiftShader, which current Chromium wants allowed by name
WEBGL_ARGS = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
]


@pytest.fixture(autouse=True)
def browsers() -> None:
    if not os.environ.get("PLAYWRIGHT_BROWSERS_PATH"):
        pytest.skip(NO_BROWSERS)


@pytest.fixture
def shots(tmp_path: Path) -> Path:
    out = Path(os.environ.get("XR_SHOTS") or tmp_path / "shots")
    out.mkdir(parents=True, exist_ok=True)
    return out


@pytest.fixture
def plugin_env(tmp_path: Path) -> dict[str, str]:
    """The environment of a server that has this tree as a plugin."""
    return {"ACTL_HOME": str(plugins.home_with(ROOT, tmp_path / "actl-home"))}


@pytest.fixture
def server(plugin_env):
    with web.ServerProcess("--fixture", "--seed", "0", env=plugin_env) as running:
        yield running


@pytest.fixture
def real_server(plugin_env):
    with web.ServerProcess(env=plugin_env) as running:
        yield running


@pytest.fixture(scope="module")
def chromium():
    if not os.environ.get("PLAYWRIGHT_BROWSERS_PATH"):
        pytest.skip(NO_BROWSERS)
    with sync_api.sync_playwright() as driver:
        launched = driver.chromium.launch(args=WEBGL_ARGS)
        yield launched
        launched.close()


def assert_pages_clean(test: str, watched) -> None:
    """Every page must end with a clean console. The failure names the test, what the console
    said and every request the server refused (the browser's note alone says neither)."""
    bad = [(watch.unexpected(), refused) for watch, refused in watched]
    lines = [f"the page reported errors in {test}"]
    for errors, refused in bad:
        if not errors:
            continue
        lines += [f"  console: {e}" for e in errors]
        lines += [f"  refused: {r}" for r in refused] or ["  no request was refused"]
    assert not any(errors for errors, _ in bad), "\n".join(lines)


@pytest.fixture
def open_page(chromium, plugin_env, request):
    """`open_page(server, path, role=..., viewport=...)`: a signed-in page at `path`, in a context
    of its own, with its console watched (`page.console_watch.allow(pattern)` expects an error);
    every page must end with a clean console. `env` is that of a server with a home of its
    own."""
    watches = []
    contexts = []

    def opened(server, path, *, role="owner", viewport=browser.DESKTOP, scheme="light", env=None):
        context = chromium.new_context(**viewport, color_scheme=scheme)
        contexts.append(context)
        context.set_default_timeout(20_000)
        page = context.new_page()
        page.console_watch = browser.watch_console(page)
        refused = []
        page.on("response", _note_refused(refused))
        watches.append((page.console_watch, refused))
        pairing = Pairing(Paths.from_env(env or plugin_env))
        link = new_pairing(pairing, server.url.rstrip("/"), name="", role=role)["link"]
        page.goto(link)
        page.wait_for_url("**/app/**")
        page.goto(server.url.rstrip("/") + path)
        return page

    yield opened
    for context in contexts:
        context.close()
    assert_pages_clean(request.node.nodeid, watches)


def _note_refused(refused: list):
    def seen(response):
        if response.status >= 400:
            refused.append(f"{response.request.method} {response.url} -> {response.status}")

    return seen


def _xr_app(server, open_page, size):
    """A signed-in owner's page of the headset view (at its start page), as roomkit's `App`."""
    page = open_page(server, "/x/xr/", viewport={"viewport": size}, scheme="dark")
    page.set_default_timeout(20_000)
    return App(page, server)


@pytest.fixture
def xr_app(server, open_page):
    return _xr_app(server, open_page, xrtime.XR_VIEWPORT)


@pytest.fixture
def xr_app_full(server, open_page):
    return _xr_app(server, open_page, xrtime.XR_VIEWPORT_FULL)
