"""Layouts: listing, create, save, delete, active, and what the normalisation refuses."""

import math
import stat
from pathlib import Path

import pytest
from agentctl_core.kernel.store import JsonStore
from agentctl_core.testing import plugins, web

from actl_xr import layouts, settings, store
from actl_xr.store import XrError

TREE = Path(__file__).resolve().parents[1]
WORDS = {"host_prefixes": ["lab-"], "host_suffixes": ["-pc"]}
NONE = {"host_prefixes": [], "host_suffixes": []}
PLACE = {"pos": [0.0, 1.05, -2.2], "rot": [0, 0, 0, 1], "space": "local-floor"}


def panel(pid="q-1a2b3c", **over):
    p = {
        "id": pid,
        "type": "chat",
        "agent": "host/key",
        "place": dict(PLACE),
        "size": [0.6, 0.75],
    }
    p.update(over)
    return p


@pytest.fixture
def js(tmp_path):
    return JsonStore(tmp_path / "state" / "web-xr.json")


def test_empty_load_and_listing_creates_main_when_writable(js):
    assert store.load(js) == store.empty()
    assert not js.path.exists()
    li = layouts.listing(js, "dev1", True)
    assert li["ro"] is True and li["on"] is True
    assert li["layout"]["id"] == "x-00000000" and li["layout"]["name"] == "Main"
    assert li["active"] == "x-00000000"
    assert li["layouts"] == [
        {
            "id": "x-00000000",
            "name": "Main",
            "rev": 1,
            "updated": li["layout"]["updated"],
            "panels": 0,
        }
    ]
    assert not js.path.exists()
    assert "probes" not in li["limits"] and "probe_bytes" not in li["limits"]
    assert li["limits"]["layouts"] == 8

    li = layouts.listing(js, "dev1", False)
    assert li["ro"] is False
    lid = li["layout"]["id"]
    assert store.LAYOUT_ID_RE.match(lid) and li["layout"]["name"] == "Main"
    assert li["active"] == lid and li["rev"] == 1
    assert js.path.exists()
    assert stat.S_IMODE(js.path.stat().st_mode) == 0o600
    assert store.load(js)["active"] == {"dev1": lid}


def test_create_copy_limit_and_default_names(js):
    main = layouts.listing(js, "d1", False)["layout"]
    saved = layouts.save(
        js,
        main["id"],
        {
            "expect_rev": 1,
            "groups": {"g-a": PLACE},
            "agents": {"host/key": {"gid": "g-a", "off": [0.1, 0.0, -0.05]}},
            "panels": [panel()],
            "background": "void",
        },
        "dev2",
    )
    copied = layouts.create(js, "Copy", main["id"], "dev3")
    assert copied["id"] != main["id"] and store.LAYOUT_ID_RE.match(copied["id"])
    assert copied["name"] == "Copy" and copied["rev"] == 1
    assert copied["updated_by"] == "dev3"
    assert copied["groups"] == saved["groups"]
    assert copied["agents"] == saved["agents"]
    assert copied["panels"] == saved["panels"]
    assert copied["background"] == "void"
    assert store.load(js)["active"]["dev3"] == copied["id"]
    # name taken (case-insensitive)
    with pytest.raises(XrError) as ei:
        layouts.create(js, "copy", None, "d1")
    assert ei.value.status == 400 and str(ei.value) == "name taken"
    # default names: lowest free N >= 2
    assert layouts.create(js, None, None, "d1")["name"] == "Layout 2"
    assert layouts.create(js, None, None, "d1")["name"] == "Layout 3"
    # delete Layout 2 and the next default reuses it
    lid2 = next(lid for lid, lay in store.load(js)["layouts"].items() if lay["name"] == "Layout 2")
    layouts.delete(js, lid2, "d1")
    assert layouts.create(js, None, None, "d1")["name"] == "Layout 2"
    with pytest.raises(XrError) as ei:
        layouts.create(js, "Bad copy", "x-deadbeef", "d1")
    assert ei.value.status == 404 and str(ei.value) == "no such layout"
    # now 5 layouts: fill up to 8, the 9th is refused
    while len(store.load(js)["layouts"]) < 8:
        layouts.create(js, None, None, "d1")
    with pytest.raises(XrError) as ei:
        layouts.create(js, "Too many", None, "d1")
    assert ei.value.status == 400 and str(ei.value) == "at most 8 layouts"


def test_save_bumps_rev_and_stale_carries_layout(js):
    main = layouts.listing(js, "d1", False)["layout"]
    saved = layouts.save(
        js,
        main["id"],
        {"expect_rev": 1, "name": "Desk", "background": "passthrough"},
        "device-1234",
    )
    assert saved["rev"] == 2 and saved["name"] == "Desk"
    assert saved["background"] == "passthrough"
    assert saved["updated_by"] == "device-1"
    assert len(saved["updated"]) == 20 and saved["updated"].endswith("Z")
    with pytest.raises(XrError) as ei:
        layouts.save(js, main["id"], {"expect_rev": 1, "name": "Other"}, "d1")
    assert ei.value.status == 409 and str(ei.value) == "stale"
    lay = ei.value.extra["layout"]
    assert lay["id"] == main["id"] and lay["rev"] == 2 and lay["name"] == "Desk"
    for rev in (True, "2", None, 2.0):
        with pytest.raises(XrError) as ei:
            layouts.save(js, main["id"], {"expect_rev": rev}, "d1")
        assert ei.value.status == 400 and str(ei.value) == "expect_rev required"
    with pytest.raises(XrError) as ei:
        layouts.save(js, "x-deadbeef", {"expect_rev": 1}, "d1")
    assert ei.value.status == 404 and str(ei.value) == "no such layout"
    with pytest.raises(XrError) as ei:
        layouts.save(js, main["id"], {"expect_rev": 2, "zzz": 1}, "d1")
    assert ei.value.status == 400 and str(ei.value) == "unknown field: zzz"


def bad_body(**kw):
    return kw


BAD_FIELDS = [
    bad_body(name=5),
    bad_body(name=""),
    bad_body(name="   "),
    bad_body(name="x" * 41),
    bad_body(name="a\nb"),
    bad_body(name="a\x7fb"),
    bad_body(home=[]),
    bad_body(home={}),
    bad_body(home={"yaw": "1"}),
    bad_body(home={"yaw": True}),
    bad_body(home={"yaw": float("nan")}),
    bad_body(home={"yaw": float("inf")}),
    bad_body(home={"yaw": 0.0, "other": 1}),
    bad_body(background="dark"),
    bad_body(background=1),
    bad_body(groups=[]),
    bad_body(groups={"g-bad id": PLACE}),
    bad_body(groups={"not-a-gid": PLACE}),
    bad_body(groups={f"g-{i}": PLACE for i in range(101)}),
    bad_body(groups={"g-a": {"pos": [0, 0]}}),
    bad_body(groups={"g-a": {"pos": [0, 0, 51]}}),
    bad_body(agents=[]),
    bad_body(agents={"bad": {"gid": "g-a", "off": [0, 0, 0]}}),
    bad_body(agents={"h/k": {"gid": "bad id", "off": [0, 0, 0]}}),
    bad_body(agents={"h/k": {"gid": "g-a"}}),
    bad_body(agents={"h/k": {"gid": "g-a", "off": [0, 0]}}),
    bad_body(agents={"h/k": {"gid": "g-a", "off": [0, 0, 1.01]}}),
    bad_body(agents={"h/k": {"gid": "g-a", "off": [0, 0, True]}}),
    bad_body(agents={"h/k": {"gid": "g-a", "off": [0, 0, 0], "x": 1}}),
    bad_body(agents={f"h/k{i}": {"gid": "g-a", "off": [0, 0, 0]} for i in range(301)}),
    bad_body(panels={}),
    bad_body(panels=[panel(id=0)]),
    bad_body(panels=[panel("q-000000"), panel("q-000000")]),
    bad_body(panels=[panel(type="graph")]),
    bad_body(panels=[panel(agent="bad")]),
    bad_body(panels=[panel(place={"pos": [0, 0]})]),
    bad_body(panels=[panel(size=[0.1, 0.5])]),
    bad_body(panels=[panel(size=[0.5, 3.1])]),
    bad_body(panels=[panel(size=[0.5])]),
    bad_body(panels=[panel(f"q-{i:06x}") for i in range(7)]),
    bad_body(panels=[panel(extra=1)]),
    bad_body(anchors=[]),
    bad_body(anchors={"a b": {"kind": "webxr", "handle": "h", "label": "l"}}),
    bad_body(anchors={"a1": {"kind": "steam", "handle": "h", "label": "l"}}),
    bad_body(anchors={"a1": {"kind": "webxr", "handle": "h" * 257, "label": "l"}}),
    bad_body(anchors={"a1": {"kind": "webxr", "handle": 1, "label": "l"}}),
    bad_body(anchors={"a1": {"kind": "webxr", "handle": "h", "label": "l" * 41}}),
    bad_body(anchors={"a1": {"kind": "webxr", "handle": "h"}}),
    bad_body(anchors={f"a{i}": {"kind": "webxr", "handle": "h", "label": "l"} for i in range(65)}),
    bad_body(calib={"id": "c1"}),
    bad_body(calib={"id": "bad id", "pos": [0, 0, 0], "rot": [0, 0, 0, 1]}),
    bad_body(calib={"id": "c1", "pos": [0, 0, 0], "rot": [0, 0, 0, 0]}),
    bad_body(calib={"id": "c1", "pos": [0, 0], "rot": [0, 0, 0, 1]}),
    bad_body(calib="x"),
    bad_body(projects=[]),
    bad_body(projects={"bad": {"gid": "g-a", "off": [0, 0, 0]}}),
    bad_body(projects={"p-a": {"gid": "bad id", "off": [0, 0, 0]}}),
    bad_body(projects={"p-a": {"gid": "g-a"}}),
    bad_body(projects={"p-a": {"gid": "g-a", "off": [0, 0]}}),
    bad_body(projects={"p-a": {"gid": "g-a", "off": [0, 0, 1.01]}}),
    bad_body(projects={"p-a": {"gid": "g-a", "off": [0, 0, True]}}),
    bad_body(projects={"p-a": {"gid": "g-a", "off": [0, 0, 0], "x": 1}}),
    bad_body(projects={f"p-{i}": {"gid": "g-a", "off": [0, 0, 0]} for i in range(101)}),
    bad_body(projects={"p-" + "a" * 65: {"gid": "g-a", "off": [0, 0, 0]}}),
    bad_body(zzz=1),
]


@pytest.mark.parametrize("body", BAD_FIELDS)
def test_norm_fields_rejects_bad_values(body):
    with pytest.raises(XrError) as ei:
        layouts.norm_fields(body)
    assert ei.value.status == 400


def test_a_two_hand_resized_chat_up_to_3_m_is_kept():
    """A panel resized by two hands is 0.3-2.4 m wide, 1.25 x as high; the store takes 3.0 m."""
    out = layouts.norm_fields({"panels": [panel(size=[2.4, 3.0])]})
    assert out["panels"][0]["size"] == [2.4, 3.0]
    assert layouts.norm_fields({"panels": [panel(size=[0.3, 0.375])]})["panels"][0]["size"] == [
        0.3,
        0.375,
    ]


def test_place_normalisation_and_defaults():
    p = layouts.norm_place({"pos": [1.23456, -0.00004, 50]})
    assert p == {
        "pos": [1.2346, 0.0, 50.0],
        "rot": [0.0, 0.0, 0.0, 1.0],
        "space": "local-floor",
    }
    p = layouts.norm_place({"pos": [0, 0, 0], "rot": [0, 0, 0, 2]})
    assert p["rot"] == [0.0, 0.0, 0.0, 1.0]
    p = layouts.norm_place({"pos": [0, 0, 0], "rot": [0, 3, 0, 4]})
    assert p["rot"] == [0.0, 0.6, 0.0, 0.8]
    assert layouts.norm_place({"pos": [0, 0, 0], "space": {"anchor": "a-1"}})["space"] == {
        "anchor": "a-1"
    }
    assert layouts.norm_place({"pos": [0, 0, 0], "space": {"calib": "c_2"}})["space"] == {
        "calib": "c_2"
    }
    for bad in (
        {"pos": [0, 0]},
        {"pos": [0, 0, 50.01]},
        {"pos": [0, 0, 0], "rot": [0, 0, 0, 0]},
        {"pos": [0, 0, 0], "rot": [0, 0, 0, 1e-9]},
        {"pos": [0, 0, 0], "space": "bounded-floor"},
        {"pos": [0, 0, 0], "space": {"other": "a"}},
        {"pos": [0, 0, 0], "space": {"anchor": "bad id"}},
        {"pos": [0, 0, 0], "space": {"anchor": "a", "calib": "c"}},
        {"pos": [0, 0, True]},
        {"pos": [0, 0, float("nan")]},
        {"pos": [0, 0, 0], "extra": 1},
    ):
        with pytest.raises(XrError) as ei:
            layouts.norm_place(bad)
        assert ei.value.status == 400, bad
    # valid full fields
    out = layouts.norm_fields(
        {
            "name": "  Main  ",
            "home": {"yaw": math.pi},
            "background": "void",
            "groups": {"g-a": PLACE},
            "agents": {"host/key": {"gid": "g-a", "off": [0.5, 0.0, -0.5]}},
            "panels": [panel()],
            "anchors": {"a1": {"kind": "webxr", "handle": "h", "label": "l"}},
            "calib": {"id": "c1", "pos": [0, 1, -2], "rot": [0, 0, 0, 1]},
        }
    )
    assert out["name"] == "Main"
    assert out["home"] == {"yaw": math.pi}
    assert out["anchors"]["a1"]["kind"] == "webxr"
    assert out["calib"] == {
        "id": "c1",
        "pos": [0.0, 1.0, -2.0],
        "rot": [0.0, 0.0, 0.0, 1.0],
    }


def test_home_yaw_wraps_into_minus_pi_pi():
    def yaw(v):
        return layouts.norm_fields({"home": {"yaw": v}})["home"]["yaw"]

    assert yaw(0) == 0.0
    assert yaw(math.pi) == pytest.approx(math.pi)
    assert yaw(-math.pi) == pytest.approx(math.pi)
    assert yaw(3 * math.pi) == pytest.approx(math.pi)
    assert yaw(2 * math.pi) == pytest.approx(0.0)
    assert yaw(-1.5 * math.pi) == pytest.approx(0.5 * math.pi)
    assert yaw(4) == pytest.approx(4 - 2 * math.pi)


def test_size_limit_is_413_and_leaves_layout_untouched(js):
    main = layouts.listing(js, "d1", False)["layout"]
    big = {
        f"{'h' * 100}/{str(i).rjust(150, '0')}": {
            "gid": "g-a",
            "off": [0.0, 0.0, 0.0],
        }
        for i in range(300)
    }
    with pytest.raises(XrError) as ei:
        layouts.save(js, main["id"], {"expect_rev": 1, "agents": big}, "d1")
    assert ei.value.status == 413 and str(ei.value) == "layout too large"
    assert store.load(js)["layouts"][main["id"]]["rev"] == 1


def test_delete_last_is_400_and_delete_active_falls_back(js):
    main = layouts.listing(js, "d1", False)["layout"]
    with pytest.raises(XrError) as ei:
        layouts.delete(js, main["id"], "d1")
    assert ei.value.status == 400 and str(ei.value) == "the last layout stays"
    with pytest.raises(XrError) as ei:
        layouts.delete(js, "x-deadbeef", "d1")
    assert ei.value.status == 404 and str(ei.value) == "no such layout"
    other = layouts.create(js, "Other", None, "d2")
    res = layouts.delete(js, other["id"], "d2")
    assert res == {"deleted": True, "active": main["id"]}
    assert store.load(js)["active"].get("d2") is None
    assert layouts.listing(js, "d2", True)["active"] == main["id"]
    # deleting the first layout makes the other the fallback for its device
    third = layouts.create(js, "Third", None, "d1")
    assert store.load(js)["active"]["d1"] == third["id"]
    res = layouts.delete(js, third["id"], "d1")
    assert res == {"deleted": True, "active": main["id"]}
    assert store.load(js)["order"] == [main["id"]]


def test_set_active_per_device_and_32_device_cap(js):
    main = layouts.listing(js, "dev00000", False)["layout"]
    other = layouts.create(js, "Other", None, "dev00001")
    assert layouts.set_active(js, main["id"], "dev00001") == main["id"]
    assert store.load(js)["active"]["dev00001"] == main["id"]
    with pytest.raises(XrError) as ei:
        layouts.set_active(js, "x-deadbeef", "dev00001")
    assert ei.value.status == 404
    assert layouts.set_active(js, other["id"], "dev00002") == other["id"]
    for i in range(3, 33):
        layouts.set_active(js, main["id"], f"dev{i:05d}")
    active = store.load(js)["active"]
    assert len(active) == 32
    assert "dev00000" not in active and "dev00001" in active
    assert "dev00002" in active and "dev00032" in active
    assert active["dev00032"] == main["id"]


def test_pulled_objects_and_group_scale_round_trip(js):
    """`pulled` {ref: place + pulled: true} for groups and agents; a group may carry `scale`."""
    main = layouts.listing(js, "d1", False)["layout"]
    body = {
        "expect_rev": main["rev"],
        "groups": {
            "g-a": {
                "pos": [0, 1.4, -2.2],
                "rot": [0, 0, 0, 1],
                "space": "local-floor",
                "scale": 3.25,
            }
        },
        "pulled": {
            "g-b": {"pos": [0.1, 1.3, -0.85], "pulled": True},
            "host/claude-1": {
                "pos": [-0.3, 1.3, -0.8],
                "rot": [0, 0, 0, 1],
                "space": "local-floor",
                "pulled": True,
            },
        },
    }
    saved = layouts.save(js, main["id"], body, "d1")
    assert saved["groups"]["g-a"]["scale"] == 3.25
    assert saved["pulled"]["g-b"] == {
        "pos": [0.1, 1.3, -0.85],
        "rot": [0, 0, 0, 1],
        "space": "local-floor",
        "pulled": True,
    }
    assert set(saved["pulled"]) == {"g-b", "host/claude-1"}
    again = layouts.listing(js, "d1", False)["layout"]
    assert again["pulled"] == saved["pulled"]
    # a pulled group keeps its two-hand scale
    s2 = layouts.save(
        js,
        main["id"],
        {
            "expect_rev": saved["rev"],
            "pulled": {"g-b": {"pos": [0.1, 1.3, -0.85], "pulled": True, "scale": 2}},
        },
        "d1",
    )
    assert s2["pulled"]["g-b"]["scale"] == 2
    saved = s2
    # unknown or out-of-range values are refused
    for bad in (
        {"groups": {"g-a": {"pos": [0, 1, -2], "scale": 0.1}}},
        {"groups": {"g-a": {"pos": [0, 1, -2], "scale": 151}}},  # the range is 0.25 .. 150
        {"groups": {"g-a": {"pos": [0, 1, -2], "scale": True}}},
        {"pulled": {"g-b": {"pos": [0, 1, -1]}}},
        {"pulled": {"g-b": {"pos": [0, 1, -1], "pulled": 1}}},
        {"pulled": {"host/claude-1": {"pos": [0, 1, -1], "pulled": True, "scale": 2}}},
        {"pulled": {"g-b": {"pos": [0, 1, -1], "pulled": True, "scale": 200}}},
        {"pulled": {"not a ref": {"pos": [0, 1, -1], "pulled": True}}},
        {"pulled": {f"g-{i}": {"pos": [0, 1, -1], "pulled": True} for i in range(25)}},  # cap 24
        {
            "panels": [
                {
                    "id": "q-000001",
                    "type": "chat",
                    "agent": "h/k",
                    "place": {"pos": [0, 1, -1], "scale": 2},
                    "size": [0.9, 1.1],
                }
            ]
        },
    ):
        with pytest.raises(XrError) as e:
            layouts.save(js, main["id"], {"expect_rev": saved["rev"], **bad}, "d1")
        assert e.value.status == 400, bad


def test_immerse_sizes_round_trip_and_are_bounded(js):
    """A group (or pulled group) place may carry `immerse` {small, big, at, yaw, home}."""
    main = layouts.listing(js, "d1", False)["layout"]
    plain = layouts.save(
        js,
        main["id"],
        {"expect_rev": main["rev"], "groups": {"g-a": {"pos": [0, 1.4, -2.2], "scale": 3}}},
        "d1",
    )
    assert "immerse" not in plain["groups"]["g-a"]
    im = {"small": 1, "big": 5.0, "at": [0.1, -0.2, 0.3], "yaw": -1.25, "home": [0.4, 1.3, -1.9]}
    saved = layouts.save(
        js,
        main["id"],
        {
            "expect_rev": plain["rev"],
            "groups": {"g-a": {"pos": [0, 1.4, -2.2], "scale": 5, "immerse": im}},
            "pulled": {
                "g-b": {
                    "pos": [0.1, 1.3, -0.85],
                    "pulled": True,
                    "scale": 5,
                    "immerse": {"small": 1, "big": 5},
                }
            },
        },
        "d1",
    )
    assert saved["groups"]["g-a"]["immerse"] == im
    assert saved["pulled"]["g-b"]["immerse"] == {"small": 1, "big": 5}
    assert layouts.listing(js, "d1", False)["layout"]["groups"]["g-a"]["immerse"] == im
    for bad in (
        {"groups": {"g-a": {"pos": [0, 1, -2], "immerse": {}}}},
        {"groups": {"g-a": {"pos": [0, 1, -2], "immerse": {"big": 151}}}},
        {"groups": {"g-a": {"pos": [0, 1, -2], "immerse": {"small": 0.1}}}},
        {"groups": {"g-a": {"pos": [0, 1, -2], "immerse": {"at": [0, 0]}}}},
        {"groups": {"g-a": {"pos": [0, 1, -2], "immerse": {"at": [0, 9, 0]}}}},
        {"groups": {"g-a": {"pos": [0, 1, -2], "immerse": {"yaw": 4}}}},
        {"groups": {"g-a": {"pos": [0, 1, -2], "immerse": {"home": [0, 99, 0]}}}},
        {"groups": {"g-a": {"pos": [0, 1, -2], "immerse": {"other": 1}}}},
        {"groups": {"g-a": {"pos": [0, 1, -2], "immerse": [1]}}},
        {"pulled": {"host/claude-1": {"pos": [0, 1, -1], "pulled": True, "immerse": {"big": 5}}}},
        {
            "panels": [
                {
                    "id": "q-000001",
                    "type": "chat",
                    "agent": "h/k",
                    "place": {"pos": [0, 1, -1], "immerse": {"big": 5}},
                    "size": [0.9, 1.1],
                }
            ]
        },
    ):
        with pytest.raises(XrError) as e:
            layouts.save(js, main["id"], {"expect_rev": saved["rev"], **bad}, "d1")
        assert e.value.status == 400, bad


def test_projects_round_trip_and_error_messages(js):
    """`projects` {pid: {gid, off}} round trips; errors as for agents."""
    main = layouts.listing(js, "d1", False)["layout"]
    assert "projects" not in main and "projects" not in layouts.new_layout("N", "x-00000000")
    saved = layouts.save(
        js,
        main["id"],
        {
            "expect_rev": main["rev"],
            "groups": {"g-a": PLACE},
            "projects": {"p-1": {"gid": "g-a", "off": [0.1, 0.0, -0.05]}},
        },
        "d1",
    )
    assert saved["projects"] == {"p-1": {"gid": "g-a", "off": [0.1, 0.0, -0.05]}}
    assert layouts.listing(js, "d1", False)["layout"]["projects"] == saved["projects"]
    # the layout's project places survive a save that carries other fields and a copy
    again = layouts.save(js, main["id"], {"expect_rev": saved["rev"], "home": {"yaw": 0.5}}, "d1")
    assert again["projects"] == saved["projects"]
    copied = layouts.create(js, "CopyP", main["id"], "d2")
    assert copied["projects"] == saved["projects"]
    # error messages (same rules as agents)
    cases = [
        ({"projects": []}, "bad projects"),
        (
            {"projects": {f"p-{i}": {"gid": "g-a", "off": [0, 0, 0]} for i in range(101)}},
            "bad projects",
        ),
        ({"projects": {"bad": {"gid": "g-a", "off": [0, 0, 0]}}}, "bad project id"),
        (
            {"projects": {"p-" + "a" * 65: {"gid": "g-a", "off": [0, 0, 0]}}},
            "bad project id",
        ),
        ({"projects": {"p-a": []}}, "bad project"),
        ({"projects": {"p-a": {"gid": "bad id", "off": [0, 0, 0]}}}, "bad project"),
        ({"projects": {"p-a": {"gid": "g-a"}}}, "bad project"),
        ({"projects": {"p-a": {"gid": "g-a", "off": [0, 0], "x": 1}}}, "bad project"),
        ({"projects": {"p-a": {"gid": "g-a", "off": [0, 0, 1.2]}}}, "bad offset"),
        ({"projects": {"p-a": {"gid": "g-a", "off": [0, 0, True]}}}, "bad offset"),
        ({"projects": {"p-a": {"gid": "g-a", "off": "x"}}}, "bad offset"),
    ]
    for body, msg in cases:
        with pytest.raises(XrError) as ei:
            layouts.norm_fields(body)
        assert ei.value.status == 400 and str(ei.value) == msg, (body, str(ei.value))


def test_a_layout_without_projects_is_byte_identical_to_before(js):
    """No `projects` key is written until a project head is moved."""
    main = layouts.listing(js, "d1", False)["layout"]
    saved = layouts.save(
        js,
        main["id"],
        {
            "expect_rev": main["rev"],
            "name": "Old",
            "groups": {"g-a": PLACE},
            "agents": {"host/key": {"gid": "g-a", "off": [0.1, 0.0, -0.05]}},
        },
        "d1",
    )
    assert "projects" not in saved
    assert '"projects"' not in js.path.read_text()
    lay = store.load(js)["layouts"][main["id"]]
    assert "projects" not in lay
    assert list(lay.keys()) == [
        "id",
        "name",
        "rev",
        "updated",
        "updated_by",
        "home",
        "background",
        "groups",
        "agents",
        "panels",
        "anchors",
        "calib",
    ]
    assert lay["name"] == "Old" and lay["groups"]["g-a"] == PLACE
    assert lay["agents"]["host/key"] == {"gid": "g-a", "off": [0.1, 0.0, -0.05]}
    assert "projects" not in layouts.create(js, "CopyOld", main["id"], "d2")


def test_pulled_cap_is_24(js):
    """The workspace cap counts up to 24 pulled objects; 25 is refused."""
    main = layouts.listing(js, "d1", False)["layout"]
    refs = {f"g-{i:02d}": {"pos": [0.1, 1.3, -1.0], "pulled": True} for i in range(24)}
    saved = layouts.save(js, main["id"], {"expect_rev": main["rev"], "pulled": refs}, "d1")
    assert len(saved["pulled"]) == 24
    too = {f"g-{i:02d}": {"pos": [0.1, 1.3, -1.0], "pulled": True} for i in range(25)}
    with pytest.raises(XrError) as ei:
        layouts.save(js, main["id"], {"expect_rev": saved["rev"], "pulled": too}, "d1")
    assert ei.value.status == 400 and str(ei.value) == "bad pulled"


def test_the_listing_carries_the_host_words_for_the_owner_and_a_viewer(js):
    # both returns of the listing: a viewer before the first layout, then a stored one
    assert settings.listing(js, "d1", True, WORDS)["settings"] == WORDS
    assert settings.listing(js, "d1", False, {})["settings"] == NONE
    assert settings.listing(js, "d1", True, WORDS)["settings"] == WORDS


def test_only_short_plain_texts_of_a_config_file_are_passed_on():
    values = {"host_prefixes": "lab-", "host_suffixes": ["", 7, "x" * 33, "x" * 32]}
    assert settings.public(values) == {"host_prefixes": [], "host_suffixes": ["x" * 32]}
    many = [str(i) for i in range(12)]
    assert settings.public({"host_prefixes": many})["host_prefixes"] == many[:8]


def test_the_web_may_set_the_host_words_and_the_listing_has_them_after_a_restart(tmp_path):
    home = plugins.home_with(TREE, tmp_path / "actl-home")
    env = {"ACTL_HOME": str(home)}
    with web.ServerProcess(env=env) as server:
        owner = web.pair(server.url, server.pair_link)
        assert owner.get("/api/x/xr/").json()["settings"] == NONE
        schemas = owner.get("/api/settings/schema").json()["schemas"]
        (mine,) = [s for s in schemas if s["owner"] == "xr"]
        assert set(mine["schema"]["properties"]) == set(WORDS) | set(settings.KEEP)
        assert not any("x-file-only" in rule for rule in mine["schema"]["properties"].values())
        saved = owner.post("/api/settings", {"owner": "xr", "values": WORDS})
        assert saved.status == 200, saved.body
    # the same port: the owner's session goes on (a later start prints no pairing link)
    with web.ServerProcess(env=env, port=server.port) as server:
        assert owner.get("/api/x/xr/").json()["settings"] == WORDS
        link = owner.post("/api/pair", {"via": "click", "viewer": True}).json()["link"]
        viewer = web.pair(server.url, link)
        seen = viewer.get("/api/x/xr/").json()
        assert seen["ro"] is True and seen["settings"] == WORDS
        assert viewer.post("/api/settings", {"owner": "xr", "values": NONE}).status == 403
        page = owner.get("/x/xr/").body.decode()
        assert '"host_prefixes"' in page and '"lab-"' in page
