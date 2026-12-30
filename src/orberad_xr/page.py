"""The headset page, /x/xr/: the one module that builds it."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from orberad.kernel.contrib import Policy, Route
from orberad.kernel.errors import OrberadError
from orberad.kernel.store import JsonStore
from orberad.web import pages
from orberad.web.http import Request, Response

from orberad_xr import points, routes, settings

SURFACE = "xr.page"
PATH = "/x/xr/"


def build(
    js: JsonStore,
    values: Mapping[str, Any],
    adapters: Mapping[str, tuple],
    plugged: points.Plugged,
) -> Route:
    def show(req: Request) -> Response:
        try:
            device, ro = routes.device_of(req), routes.read_only(req)
            listing = settings.listing(js, device, ro, values, adapters, plugged)
        except (OSError, OrberadError):
            req.app.log.warning("xr: no listing for the page", exc_info=True)
            listing = None
        return pages.document(req, SURFACE, "orberad headset", boot={"xr": listing})

    return Route("GET", PATH, show, Policy(role="viewer", body="none"))
