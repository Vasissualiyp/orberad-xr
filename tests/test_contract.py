from pathlib import Path

from agentctl_core.testing import plugins

TREE = Path(__file__).resolve().parents[1]


def test_contract():
    assert plugins.contract(TREE) == []
