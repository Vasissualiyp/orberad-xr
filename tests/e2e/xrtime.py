"""Time helpers for the browser tests: frame waits, the mock's time warp, a settle that polls per
frame, and a goto that first ends the live mock session. They need the live mock of `xrmock.js`
(`window.__xrmockSessions`, `__xrmockWarp`)."""

import contextlib
import time

XR_VIEWPORT = {"width": 960, "height": 600}
XR_VIEWPORT_FULL = {"width": 1440, "height": 900}

_FRAMES = (
    "(window.__xrmockSessions || []).filter(s => s.frames !== undefined && s.runNow)"
    ".slice(-1).map(s => s.frames)[0]"
)
_RAN = (
    "n => { const l = (window.__xrmockSessions || []).filter(s => s.runNow);"
    " const s = l[l.length - 1]; return !s || s.frames >= n; }"
)


def _page(p):
    return getattr(p, "page", p)


def frame_count(page):
    """frames the newest live mock session ran so far, None without a live session"""
    return _page(page).evaluate(_FRAMES)


_AFTER_FRAME = """([arg, limit]) => new Promise((resolve) => {
  const read = READ;
  const late = setTimeout(() => { over = true; resolve(null); }, limit);
  let over = false;
  const live = (window.__xrmockSessions || []).filter((s) => s.runNow).pop() || window;
  const next = () => live.requestAnimationFrame(() => {
    if (over) return;
    const value = read(arg);
    if (value === undefined) return next();
    clearTimeout(late);
    resolve(value);
  });
  next();
})"""


def after_frame(page, js, arg=None, timeout=10000):
    """What `js` (a function of `arg`) answers right after a frame, in the same task: an answer
    of the server can write a saved place into something held, and the next frame writes the held
    one back before it draws. The page's loop asks for its next frame at the end of the last one,
    so a callback asked for here runs behind it. While `js` answers undefined it is asked again
    after each frame; None when `timeout` is over."""
    return _page(page).evaluate(_AFTER_FRAME.replace("READ", js), [arg, timeout])


def frames(page, n, timeout=30000):
    """wait until the newest mock session ran n more frames; True, or False when the loop stalled
    (the caller's own assertion judges)"""
    page = _page(page)
    f0 = frame_count(page)
    if f0 is None:
        return False
    try:
        page.wait_for_function(_RAN, arg=f0 + n, timeout=timeout, polling=10)
        return True
    except Exception:
        return False


def coast(page, ms, step=100):
    """advance the mock's clock (Date.now / performance.now) by ms in steps of `step`, running one
    frame per step at once: a 3 s physics coast takes ceil(3000 / 100) = 30 frames instead of ~187
    wall-clock ones. setTimeout timers do not move."""
    return _page(page).evaluate("([t, s]) => window.__xrmockWarp(t, s)", [ms, step])


def settle(page, js, timeout=8000):
    """poll the JS expression `js` once per mock frame (10 ms ticks without a live session) until it
    is truthy"""
    page = _page(page)
    end = time.time() + timeout / 1000
    while True:
        if page.evaluate(js):
            return True
        left = end - time.time()
        if left <= 0:
            raise AssertionError("timeout waiting for " + js)
        if frame_count(page) is None or not frames(page, 1, timeout=min(left * 1000, 2000)):
            page.wait_for_timeout(10)


def end_sessions(page):
    """end every live mock session the way the runtime would (the page leaves XR), then give it a
    moment to wind down"""
    page = _page(page)
    page.evaluate(
        "() => { (window.__xrmockSessions || []).forEach((s, i) => {"
        " try { window.__xrmockEnd(i); } catch (e) {} }); }"
    )
    page.wait_for_timeout(300)


def goto_xr(app_or_page, url, timeout=30000):
    """leave a live XR page (end the mock sessions first: a software GL queue behind them is what
    made `goto` time out at 8 s) and open `url`"""
    page = _page(app_or_page)
    with contextlib.suppress(Exception):
        end_sessions(page)
    return page.goto(url, timeout=timeout)
