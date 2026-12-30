"""The headset's Tuning sliders: what the server keeps of them, per device, in the layout store.

`TUNING` names each slider of the browser's table (tuning/rows.js, input/cluepos.js) with its range;
tests/test_tuning.py holds the two against each other. Another plugin's sliders come as `xr.tuning`
items (`adapters`: key -> (lo, hi)).
"""

from __future__ import annotations

import json
from collections.abc import Mapping

from agentctl_core.kernel.store import JsonStore

from actl_xr.layouts import MAX_DEVICE_ENTRIES, _dev
from actl_xr.store import XrError, _num, _rounded, _write, load

TUNING = {
    "alyx.coneDeg": (5, 60),
    "alyx.tiltDeg": (0, 60),
    "alyx.flickSpeed": (0.6, 4),
    "alyx.gScale": (0.1, 1.5),
    "alyx.tau": (0.03, 0.5),
    "alyx.t0": (0, 2),
    "alyx.tPerM": (0, 1),
    "alyx.tMin": (0.4, 3),
    "alyx.tMax": (0.6, 4),
    "alyx.apexMin": (0, 2),
    "alyx.apexMax": (0.1, 3),
    "alyx.posGain": (0.5, 10),
    "alyx.turnGain": (0, 4),
    "alyx.impulseMin": (0.2, 3),
    "alyx.deadPos": (0, 0.08),
    "phys.throwSpeed": (0.5, 6),
    "phys.throwOut": (-1, 1),
    "phys.throwGScale": (0, 1.5),
    "phys.throwBrakeIn": (0, 4),
    "phys.regionPad": (0, 3),
    "near.fitEnd": (0, 1),
    "near.fitEndMax": (1, 3),
    "phys.throwTau": (0.05, 1.5),
    "phys.forceAmp": (0.25, 4),
    "phys.freeMax": (1, 10),
    "phys.drag": (0.5, 8),
    "flick2.pullSpeed": (0.3, 4),
    "flick2.homeSpeed": (0.3, 4),
    "flick2.throwMin": (0.05, 2),
    "flick2.windowMs": (60, 240),
    "flick2.wristRate": (1, 15),
    "grav.coneDeg": (2, 30),
    "grav.agentDeg": (0.5, 10),
    "user.reach": (0.4, 3),
    "user.surfM": (0, 2),
    "d.holdMs": (150, 1000),
    "near.grabBuffer": (0, 0.5),
    "near.agentPad": (0, 0.5),
    "near.agentPadK": (0, 4),
    "near.agentPadMin": (0, 0.05),
    "phys.flightScale": (1, 3),
    "phys.pathMax": (1, 6),
    "alyx.timeScale": (1, 3),
    "alyx.pullTMin": (0.6, 3),
    "alyx.pullTMax": (0.8, 4),
    "phys.curveK": (1, 3),
    "phys.travelNear": (0.05, 2),
    "phys.travelFar": (0.1, 4),
    "near.fitMs": (40, 250),
    "room.tipGrip": (0, 1),
    "room.tipFwd": (-0.1, 0.2),
    "room.pointRate": (0.05, 3),
    "room.pointStep": (0.001, 0.05),
    "room.pointInvert": (0, 1),
    "rot3.rollW": (0, 1.5),
    "worldrot.upDeg": (10, 60),
    "stick.dead": (0.05, 0.6),
    "stick.distRate": (0.2, 5),
    "stick.scaleRate": (0.1, 3),
    "raster.fbScale": (1, 2),
    "raster.autoLite": (0, 1),
    "raster.chatFocusPx": (1024, 3584),
    "raster.chatPx": (768, 2560),
    "raster.menuPx": (1024, 3072),
    "raster.ppd": (24, 64),
    "raster.arLite": (0, 1),
    "raster.fbScaleAr": (1, 2),
    "raster.uploadMpx": (1, 16),
    "floor.offset": (-3, 3),
    "phys.throwForce": (0.5, 3),
    "relax.on": (0, 1),
    "relax.strength": (0, 1),
    "relax.radius": (0, 0.2),
    "relax.settleMs": (0, 1000),
    "grab.maxSpeed": (2, 30),
    "grab.holdFrames": (1, 90),
    "flick2.smoothMs": (10, 100),
    "ready.frameMs": (10, 60),
    "room.pointMin": (0.02, 0.5),
    "btn.longMs": (300, 1500),
    "cap.ms": (10000, 120000),
    "clues.on": (0, 1),
    "clues.show": (0, 1),
    "clues.lookDeg": (5, 60),
    "clues.size": (0.006, 0.03),
    "room.pivotSec": (2, 10),
    "room.pivotMinSamples": (10, 120),
    "room.pivotSpreadDeg": (10, 120),
    "room.pivotRmsCm": (0.2, 5),
    "room.goodCm": (1, 30),
    "room.okCm": (2, 60),
    "menu.stickMs": (50, 1000),
    "menu.holdMs": (50, 600),
    "menu.rescueMs": (600, 4000),
    "menu.clickMaxMs": (100, 800),
    "menu.centerFrac": (0.1, 0.9),
    "grab.legacy": (0, 1),
    "grab.releaseGraceMs": (0, 500),
    "jitter.logMs": (500, 10000),
    "throw.fromHand": (0, 1),
    "alyx.arcOn": (0, 1),
    "alyx.arcTolDeg": (10, 60),
    "alyx.arcBackSpeed": (0.6, 4),
    "target.panelFirst": (0, 1),
    "space.wsMax": (2, 24),
    "grab.rotCutoffHz": (0, 120),
    "stick.deadDeg": (0, 40),
    "stick.distMPerS": (0.1, 6),
    "stick.rotDegPerS": (10, 360),
    "shot.delay": (0, 10),
    "shot.size": (512, 2048),
    "shot.quality": (0.5, 0.95),
    "sphere.agentMaxM": (0.03, 1.5),
    "panel.fullRot": (0, 1),
    "panel.zoomRate": (0.1, 2),
    "panel.zoomMin": (0.25, 1),
    "panel.zoomMax": (1, 3),
    "panel.zoomPreview": (0, 1),
    "panel.zoomCommitMs": (50, 1000),
    "sphere.dblGripMs": (150, 800),
    "sphere.bigR": (1.2, 30),
    "sphere.animMs": (100, 1500),
    "swim.on": (0, 1),
    "swim.simulMs": (50, 400),
    "swim.zoomStillV": (0.1, 1.5),
    "swim.gain": (0.5, 2.5),
    "swim.yGain": (0, 1),
    "swim.launch": (0, 2),
    "swim.drag": (0.5, 6),
    "swim.vMax": (0.5, 4),
    "swim.insideMax": (0.5, 0.98),
    "swim.vignette": (0, 1),
    "tip.on": (0, 1),
    "tip.reach": (0.02, 0.4),
    "tip.hyst": (0, 0.1),
    "pick.nearFirst": (0, 1),
    "pick.originIn": (0, 1),
    "fold.ms": (0, 1500),
    "fold.shrink": (0, 0.95),
    "fold.optimistic": (0, 1),
    "layout.shell3d": (0, 1),
    "layout.ringZ": (0, 0.8),
    "layout.capDeg": (60, 180),
    "layout.spread": (0.6, 2),
    "spring.on": (0, 1),
    "spring.reach": (0, 0.3),
    "spring.push": (0, 8),
    "spring.hz": (0.3, 4),
    "spring.zeta": (0.05, 1),
    "spring.settleZeta": (0.5, 1.5),
    "spring.wake": (0, 1),
    "cont.ms": (0, 1500),
    "relax.stepped": (0, 1),
    "amb.on": (0, 1),
    "amb.rate": (0, 0.3),
    "amb.inner": (0, 3),
    "amb.breath": (0, 0.08),
    "amb.breathS": (3, 20),
    "amb.bobK": (0, 1),
    "amb.easeS": (0.2, 4),
    "sphere.ambDecayS": (0.5, 20),
    "sphere.ambKickW": (0.2, 6),
    "sphere.ambDragW": (0, 4),
    "hl.on": (0, 1),
    "hl.bright": (0.4, 2),
    "hl.inner": (0, 1),
    "hl.innerTint": (0, 0.35),
    "label.needsInside": (0, 1),
    "label.projects": (0, 1),
    "label.critN": (2, 60),
    "label.nearK": (0, 30),
    "label.insideMax": (10, 500),
    "label.hyst": (0, 1),
    "label.fadeMs": (0, 1000),
    "label.nearM": (0.2, 5),
    "label.farM": (1, 20),
    "label.farSize": (0.2, 1),
    "label.farAlpha": (0.1, 1),
    "ui.haptics": (0, 1),
    "ui.haptic": (0.25, 2),
    "ui.sound": (0, 1),
    "hap.on": (0, 1),
    "hap.minMs": (5, 100),
    "hap.minV": (0, 1),
    "hap.gain": (0.25, 2),
    "hap.carry": (0, 1),
    "hap.hover": (0, 1),
    "hap.press": (0, 1),
    "hap.detent": (0, 1),
    "hap.arm": (0, 1),
    "hap.confirm": (0, 1),
    "hap.target": (0, 1),
    "hap.agent": (0, 1),
    "hap.sphere": (0, 1),
    "hap.grab": (0, 1),
    "hap.grabAgent": (0, 1),
    "hap.grabSphere": (0, 1),
    "hap.grab2": (0, 1),
    "hap.release": (0, 1),
    "hap.throw": (0, 1),
    "hap.pull": (0, 1),
    "hap.home": (0, 1),
    "hap.land": (0, 1),
    "hap.limit": (0, 1),
    "hap.refuse": (0, 1),
    "hap.menu": (0, 1),
}
TUNING_BYTES = 4096


def _clue_position_ranges() -> dict:
    """The clue position sliders (input/cluepos.js CP_ROWS), per hand: a single
    control moves in x y z by +-0.08 m; a cluster has a centre (+-0.08 m), a turn (+-180 degrees)
    and a spread (0.3-3)."""
    out = {}
    ctls = {
        "left": ("trig", "bump", "grip", "stick", "dpad", "face"),
        "right": ("trig", "bump", "grip", "stick", "face"),
    }
    for hand, names in ctls.items():
        for ctl in names:
            cluster = ctl in ("dpad", "face")
            fields = ("cx", "cy", "cz", "rx", "ry", "rz", "s") if cluster else ("x", "y", "z")
            for f in fields:
                rng = (0.3, 3) if f == "s" else (-180, 180) if f[0] == "r" else (-0.08, 0.08)
                out[f"cp.{hand}.{ctl}.{f}"] = rng
    return out


TUNING.update(_clue_position_ranges())
# the part before the dot of the headset's own keys: no other plugin may use one
OWN_PREFIXES = frozenset(key.split(".")[0] for key in TUNING)


def norm_tuning(values, adapters: Mapping[str, tuple] | None = None) -> dict:
    """A device's slider values, rounded to 4 places. A value must be a finite number; one of the
    headset's own keys must exist and be inside its range (400), another plugin's is clamped into
    its range, and a key of a plugin that is not here is dropped."""
    adapters = adapters or {}
    if not isinstance(values, dict):
        raise XrError(400, "bad tuning")
    if len(values) > len(TUNING) + len(adapters):
        raise XrError(413, "too many tuning values")
    out = {}
    for k, v in values.items():
        if k not in TUNING and k not in adapters:
            if k.split(".")[0] in OWN_PREFIXES:
                raise XrError(400, "unknown tuning key")
            continue
        if not _num(v):
            raise XrError(400, "bad tuning value")
        if k in TUNING:
            lo, hi = TUNING[k]
            if not lo <= v <= hi:
                raise XrError(400, "tuning value out of range")
        else:
            lo, hi = adapters[k]
            out[k] = _rounded(min(max(v, lo), hi), 4)
            continue
        out[k] = _rounded(v, 4)
    if len(json.dumps(out).encode()) > TUNING_BYTES:
        raise XrError(413, "tuning too large")
    return out


def _tuning_of(store: dict, dev: str, adapters: Mapping[str, tuple] | None = None):
    t = store.get("tuning")
    row = t.get(dev) if isinstance(t, dict) else None
    if not isinstance(row, dict) or not isinstance(row.get("values"), dict):
        return None
    rev = row.get("rev")
    if isinstance(rev, bool) or not isinstance(rev, int):
        return None
    try:
        values = norm_tuning(row["values"], adapters)
    except XrError:
        values = {}
    return {"rev": rev, "values": values}


def of_device(js: JsonStore, device: str, adapters: Mapping[str, tuple] | None = None):
    """The listing's `tuning` block; None while this device never saved."""
    return _tuning_of(load(js), _dev(device), adapters)


def tuning_save(
    js: JsonStore, body: dict, device: str, adapters: Mapping[str, tuple] | None = None
) -> dict:
    """Replace this device's slider values ({} = all defaults); expect_rev as for the layouts
    (0 before the first save)."""
    dev = _dev(device)
    if not isinstance(body, dict):
        raise XrError(400, "bad body")
    rev = body.get("expect_rev")
    if isinstance(rev, bool) or not isinstance(rev, int):
        raise XrError(400, "expect_rev required")
    values = norm_tuning(body.get("values"), adapters)
    with js.lock():
        store = load(js)
        cur = _tuning_of(store, dev, adapters) or {"rev": 0, "values": {}}
        if rev != cur["rev"]:
            raise XrError(409, "stale", tuning=cur)
        t = store.get("tuning")
        if not isinstance(t, dict):
            t = {}
        t.pop(dev, None)
        t[dev] = {"rev": cur["rev"] + 1, "values": values}
        while len(t) > MAX_DEVICE_ENTRIES:
            t.pop(next(iter(t)))
        store["tuning"] = t
        store["rev"] = int(store.get("rev", 0)) + 1
        _write(js, store)
        return {"rev": cur["rev"] + 1, "values": dict(values)}
