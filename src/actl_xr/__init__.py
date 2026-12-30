"""Headset mode: the fleet as a WebXR space. Loaded by agentctl-core as a plugin."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from agentctl_core.kernel.contrib import (
    AssetBundle,
    CliCommand,
    RateCategory,
    SettingsSchema,
    SseEvent,
)

from actl_xr import page, points, routes, settings, store

STATIC = Path(__file__).resolve().parent / "static"


def asset_bundle() -> AssetBundle:
    """The files of the headset page, which may start an immersive session."""
    return AssetBundle(
        "xr",
        str(STATIC),
        entries=("xr.js",),
        surface=page.SURFACE,
        css=("xr.css",),
        permissions=("xr-spatial-tracking",),
    )


def app_bundle() -> AssetBundle:
    """The headset's entry in the main app: a page under More and a command."""
    return AssetBundle("xr", str(STATIC), entries=("app.js",), surface="app")


class Contributor:
    id = "xr"
    owner = "xr"
    requires: tuple[str, ...] = ()
    optional: tuple[str, ...] = ()

    def register(self, api: Any) -> None:
        layouts = api.store(store.FILE)
        values = api.settings
        api.points.define("xr.tuning", points.TuningRange, key="key", validate=points.check_range)
        adapters: dict[str, tuple] = {}
        api.points.define("xr.room_kinds", points.RoomKind, key="kind", validate=points.check_kind)
        api.points.define(
            "xr.session_fields", points.SessionField, key="owner", validate=points.check_field
        )
        plugged = points.Plugged()

        def ready(booted: Any) -> None:
            adapters.update({r.key: (r.lo, r.hi) for r in booted.points.items("xr.tuning")})
            plugged.kinds.update({k.kind: k for k in booted.points.items("xr.room_kinds")})
            plugged.fields.update({f.owner: f for f in booted.points.items("xr.session_fields")})

        api.on_ready(ready)
        for route in (
            *routes.build(layouts, api.bus, values, adapters, plugged),
            page.build(layouts, values, adapters, plugged),
        ):
            api.points.contribute("core.routes", route)
        api.points.contribute("core.rate_limits", RateCategory(routes.RATE, 120))
        api.points.contribute("core.sse_events", SseEvent(routes.CHANGED))
        api.points.contribute(
            "core.cli",
            CliCommand(
                "xr",
                "headset mode: saved layouts, rooms, probe reports, movesets and screenshots",
                "actl_xr.cli:Command",
            ),
        )
        api.points.contribute("core.assets", asset_bundle())
        api.points.contribute("core.assets", app_bundle())
        api.points.contribute("core.settings", SettingsSchema("xr", "server", settings.SCHEMA))


contributor = Contributor()
