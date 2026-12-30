"""Every test, and this process from the moment it starts, lives in a temporary home.

core's `homeguard` comes first: it leaves the real home at import and refuses every child process
that has no temporary one.
"""

pytest_plugins = ["agentctl_core.testing.homeguard", "agentctl_core.testing.isolation"]
