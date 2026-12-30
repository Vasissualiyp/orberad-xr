"""The headset page in a browser, on the fixture fleet: the start page (owner and viewer), the
hello scene, the desktop preview and the way to it from the main app.

Screenshots go to the directory named by XR_SHOTS, else to the test's own temporary directory."""

import base64
import json

import pytest
from orberad.testing import browser

pytestmark = pytest.mark.e2e

SIZES = {"desktop": browser.DESKTOP, "phone": browser.PHONE}
WRITERS = ["xr-layout-new", "xr-layout-delete", "xr-report", "xr-room-new", "xr-probe-ar"]
# pixels of a picture that are clearly not the page's background #0b0e14
COUNT_LIT = """async (data) => {
  const image = new Image();
  image.src = 'data:image/png;base64,' + data;
  await image.decode();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [image.width, image.height];
  const draw = canvas.getContext('2d');
  draw.drawImage(image, 0, 0);
  const rgba = draw.getImageData(0, 0, image.width, image.height).data;
  let lit = 0;
  for (let i = 0; i < rgba.length; i += 4)
    if (Math.abs(rgba[i] - 11) + Math.abs(rgba[i+1] - 14) + Math.abs(rgba[i+2] - 20) > 30) lit++;
  return lit;
}"""


def until(page, js: str) -> None:
    """Wait until `js` is true (`wait_for_function` needs eval, which the page refuses)."""
    for _ in range(200):
        if page.evaluate(js):
            return
        page.wait_for_timeout(100)
    raise AssertionError(f"never true: {js}")


def start_page(page):
    page.get_by_test_id("xr-row-webgl2").wait_for()
    page.locator("#xr-layouts input").first.wait_for()


def lit_pixels(page) -> int:
    picture = page.locator("#xr-canvas").screenshot()
    return page.evaluate(COUNT_LIT, base64.b64encode(picture).decode())


def running(page):
    until(page, "!!(window.__xrboot && window.__xrboot.ready)")


@pytest.mark.parametrize("size", SIZES)
@pytest.mark.parametrize("role", ["owner", "viewer"])
def test_the_start_page(server, open_page, shots, role, size):
    page = open_page(server, "/x/xr/", role=role, viewport=SIZES[size])
    start_page(page)
    page.screenshot(path=shots / f"start-{size}-{role}.png", full_page=True)
    assert page.title() == "orberad headset"
    assert page.locator("h1").inner_text() == "orberad headset"
    assert page.get_by_test_id("xr-row-webgl2").inner_text().endswith("yes")
    assert page.get_by_test_id("xr-preview").is_enabled()
    # no plugin of the fixture server asks for the microphone, so the page may not use it
    assert page.get_by_test_id("xr-mic").count() == 0
    # no headset here: the Enter buttons are shown but cannot be pressed
    assert page.get_by_test_id("xr-enter-ar").is_disabled()
    assert page.get_by_test_id("xr-enter-vr").is_disabled()
    # the Room block; the probe button is the owner's
    page.get_by_test_id("xr-room-none").wait_for()
    box = page.locator("#xr-start").bounding_box()
    width = SIZES[size]["viewport"]["width"]
    # 760 px of content and the 18 px at each side
    assert box["width"] == pytest.approx(min(796, width), abs=1)
    assert box["x"] == pytest.approx((width - box["width"]) / 2, abs=1)
    assert page.locator("body").evaluate("b => b.scrollWidth <= window.innerWidth")
    if role == "owner":
        assert page.get_by_test_id("xr-row-ro").inner_text().endswith("no")
        assert page.get_by_test_id("xr-layout-new").is_enabled()
        assert page.get_by_test_id("xr-room-new").is_enabled()
        assert page.get_by_test_id("xr-probe-ar").is_enabled()
        assert page.locator("#xr-layouts input").first.is_enabled()
    else:
        assert page.get_by_test_id("xr-row-ro").inner_text().endswith("yes")
        for name in WRITERS:
            assert page.get_by_test_id(name).count() == 0, name
        assert page.locator("#xr-layouts input").first.is_disabled()


def test_the_microphone_button_shows_when_the_page_may_use_it(server, open_page):
    page = open_page(server, "/x/xr/")
    start_page(page)

    def allowed(route):
        answer = route.fetch()
        policy = answer.headers["permissions-policy"]
        assert "microphone=()" in policy
        headers = answer.headers | {
            "permissions-policy": policy.replace("microphone=()", "microphone=(self)")
        }
        route.fulfill(response=answer, headers=headers)

    page.route("**/x/xr/", allowed)
    page.reload()
    start_page(page)
    assert page.get_by_test_id("xr-mic").inner_text() == "Enable microphone"
    page.unroute_all(behavior="ignoreErrors")


def test_the_owner_adds_a_layout_and_picks_it(server, open_page):
    page = open_page(server, "/x/xr/")
    start_page(page)
    radios = page.locator("#xr-layouts input")
    before = radios.count()
    page.get_by_test_id("xr-layout-new").click()
    until(page, f"document.querySelectorAll('#xr-layouts input').length > {before}")
    # a new layout is the active one; picking the first again is a write of its own
    assert radios.last.is_checked()
    radios.first.check()
    until(page, "document.getElementById('xr-msg').textContent.startsWith('Active')")


def test_the_owner_makes_a_room_on_the_start_page(server, open_page):
    page = open_page(server, "/x/xr/")
    start_page(page)
    page.get_by_test_id("xr-room-new").click()
    page.get_by_test_id("xr-room-name").fill("Room A")
    page.get_by_test_id("xr-room-create").click()
    until(page, "document.getElementById('xr-msg').textContent === 'Room created: Room A'")
    page.locator("#xr-rooms .xr-room-item").wait_for()
    assert page.locator("#xr-rooms .xr-room-item input").is_checked()


@pytest.mark.parametrize("role", ["owner", "viewer"])
def test_a_room_block_gives_a_viewer_no_buttons(server, open_page, role):
    page = open_page(server, "/x/xr/", role=role)
    start_page(page)

    def with_a_room(route):
        answer = route.fetch()
        listing = json.loads(answer.body())
        listing["rooms"] = [{"id": "r-00000001", "name": "Studio", "rev": 1}]
        route.fulfill(response=answer, json=listing)

    page.route("**/api/x/xr/", with_a_room)
    page.reload()
    page.get_by_test_id("xr-room-r-00000001").wait_for()
    buttons = page.locator("#xr-rooms button").count()
    if role == "owner":
        assert buttons > 0
    else:
        assert buttons == 0
        assert page.get_by_test_id("xr-room-r-00000001").is_disabled()
    page.unroute_all(behavior="ignoreErrors")


@pytest.mark.parametrize("path", ["/x/xr/?hello=1", "/x/xr/?hello=1&preview=1"])
def test_the_hello_scene(server, open_page, shots, path):
    page = open_page(server, path)
    if "preview" not in path:
        start_page(page)
        page.screenshot(path=shots / "hello-start.png")
        assert page.get_by_test_id("xr-enter-ar").count() == 1
        page.get_by_test_id("xr-preview").click()
    running(page)
    assert page.locator("#xr-canvas").is_visible()
    assert page.locator("#xr-start").is_hidden()
    assert lit_pixels(page) > 1000
    page.screenshot(path=shots / "hello.png")
    first = page.evaluate("window.__xrboot.cubeColour")
    at = page.evaluate("window.__xrboot.cubeScreen()")
    page.mouse.click(at["x"], at["y"])
    until(page, f"window.__xrboot.cubeColour !== '{first}'")


@pytest.mark.parametrize("size", SIZES)
def test_the_preview_draws_the_fixture_fleet(server, open_page, shots, size):
    page = open_page(server, "/x/xr/?preview=1", viewport=SIZES[size])
    running(page)
    until(page, "!!(window.__xr && window.__xr.ready)")
    until(page, "window.__xr.model().agents.length > 0")
    model = page.evaluate("window.__xr.model()")
    assert model["agents"] and model["groups"]
    page.wait_for_timeout(1500)  # the labels fade in
    assert lit_pixels(page) > 5000
    page.screenshot(path=shots / f"preview-{size}.png")


def test_the_main_app_leads_to_the_page(server, open_page, shots):
    page = open_page(server, "/app/x/xr")
    link = page.get_by_test_id("xr-open")
    page.screenshot(path=shots / "app-page.png")
    assert link.get_attribute("href") == "/x/xr/"
    link.click()
    start_page(page)


def test_the_page_on_a_real_server(real_server, open_page):
    page = open_page(real_server, "/x/xr/?preview=1")
    running(page)
    assert page.locator("#xr-canvas").is_visible()
    until(page, "!!(window.__xr && window.__xr.ready)")
    page.wait_for_timeout(2000)
    assert page.evaluate("window.__xr.model().agents") == []
