"""core's guard of the real home is switched on for these tests (tests/conftest.py)."""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest
from agentctl_core.testing import homeguard


def test_the_guard_is_on(request):
    assert request.config.pluginmanager.has_plugin("agentctl_core.testing.homeguard")
    assert homeguard.is_temporary(Path.home())
    for env in ({}, {"HOME": "/srv/kite"}):  # what is started does nothing, should it get through
        with pytest.raises(homeguard.RealHome):
            subprocess.run(["true"], env=env, check=False)
