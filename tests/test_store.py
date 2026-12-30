import json
import stat

import pytest
from agentctl_core.kernel.store import JsonStore

from actl_xr import layouts, store


@pytest.fixture
def js(tmp_path):
    return JsonStore(tmp_path / "state" / "web-xr.json")


def test_a_missing_file_is_empty_and_reading_writes_nothing(js):
    assert store.load(js) == store.empty()
    assert not js.path.exists()


def test_the_file_is_private(js):
    layouts.listing(js, "dev1", False)
    assert stat.S_IMODE(js.path.stat().st_mode) == 0o600


def test_a_file_of_the_wrong_shape_is_empty_and_untouched_until_a_write(js):
    js.path.parent.mkdir(parents=True)
    js.path.write_text(json.dumps({"v": 1, "rev": 0}))
    assert store.load(js) == store.empty()
    assert json.loads(js.path.read_text()) == {"v": 1, "rev": 0}
    created = layouts.create(js, "Recovered", None, "d1")
    assert store.load(js)["layouts"][created["id"]]["name"] == "Recovered"


def test_a_file_that_is_not_json_is_empty_and_set_aside(js):
    js.path.parent.mkdir(parents=True)
    js.path.write_text("{not json")
    assert store.load(js) == store.empty()
    aside = list(js.path.parent.glob("web-xr.json.corrupt-*"))
    assert len(aside) == 1 and aside[0].read_text() == "{not json"
    created = layouts.create(js, "Recovered", None, "d1")
    assert store.load(js)["layouts"][created["id"]]["name"] == "Recovered"


def test_a_file_of_a_newer_version_is_left_alone(js):
    js.path.parent.mkdir(parents=True)
    js.path.write_text(json.dumps({"v": 2, "rev": 3}))
    assert store.load(js) == store.empty()
    assert json.loads(js.path.read_text()) == {"v": 2, "rev": 3}
