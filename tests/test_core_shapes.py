"""The data tests/js/view.test.mjs reads is what core sends today: core's code builds it again."""

from __future__ import annotations

import importlib.util
from pathlib import Path

GENERATOR = Path(__file__).parent / "js" / "gen" / "core_shapes.py"


def test_fixture_is_core_shape() -> None:
    spec = importlib.util.spec_from_file_location("core_shapes", GENERATOR)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.TARGET.read_text(encoding="utf-8") == module.text()
