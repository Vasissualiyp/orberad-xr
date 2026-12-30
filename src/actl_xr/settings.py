"""The settings a person may change in the web page, and the listing that carries them.

`probes_keep`, `movesets_keep` and `shots_keep` say how many uploads stay on disk. `host_prefixes`
and `host_suffixes` are the words cut from host names on labels. They are labels, not data: a viewer
gets them too.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from agentctl_core.kernel.store import JsonStore

from actl_xr import layouts, points, rooms, tuning
from actl_xr.store import LIMITS

MAX_WORDS = 8
MAX_LEN = 32
MAX_KEEP = 200
KEEP = {  # setting -> default, what the plugin kept before it could be set
    "probes_keep": LIMITS["probes"],
    "movesets_keep": LIMITS["moveset_keep"],
    "shots_keep": LIMITS["shot_keep"],
}


def _words(title: str) -> dict[str, Any]:
    return {
        "type": "array",
        "items": {"type": "string", "maxLength": MAX_LEN},
        "maxItems": MAX_WORDS,
        "default": [],
        "title": title,
        "description": f"Cut from host names on labels. At most {MAX_WORDS}.",
        "x-restart": True,
    }


def _keep(name: str, title: str) -> dict[str, Any]:
    return {
        "type": "integer",
        "minimum": 1,
        "maximum": MAX_KEEP,
        "default": KEEP[name],
        "title": title,
        "description": "The oldest ones are removed when a new one arrives.",
        "x-restart": True,
    }


SCHEMA = {
    "type": "object",
    "properties": {
        "host_prefixes": _words("Host name beginnings to hide"),
        "host_suffixes": _words("Host name endings to hide"),
        "probes_keep": _keep("probes_keep", "Probe reports to keep"),
        "movesets_keep": _keep("movesets_keep", "Recorded movesets to keep"),
        "shots_keep": _keep("shots_keep", "Headset screenshots to keep"),
    },
}


def host_words(value: Any) -> list[str]:
    """The usable words of a saved list; a config file may hold anything."""
    if not isinstance(value, (list, tuple)):
        return []
    return [w for w in value if isinstance(w, str) and 0 < len(w) <= MAX_LEN][:MAX_WORDS]


def keep(values: Mapping[str, Any], name: str) -> int:
    """How many to keep; a config file may hold anything."""
    value = values.get(name)
    if type(value) is not int:
        return KEEP[name]
    return max(1, min(value, MAX_KEEP))


def public(values: Mapping[str, Any]) -> dict[str, list[str]]:
    return {name: host_words(values.get(name)) for name in ("host_prefixes", "host_suffixes")}


def listing(  # noqa: PLR0917 (what the listing is made of)
    js: JsonStore,
    device: str,
    ro: bool,
    values: Mapping[str, Any],
    adapters: Mapping[str, tuple] | None = None,
    plugged: points.Plugged | None = None,
) -> dict:
    out = layouts.listing(js, device, ro)
    out["settings"] = public(values)
    out.update(rooms.listing_keys(js, device))
    if plugged and plugged.fields:
        out["x"] = points.session_values(plugged.fields, device, ro)
    saved = tuning.of_device(js, device, adapters)
    if saved is not None:
        out["tuning"] = saved
    return out
