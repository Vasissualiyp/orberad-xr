"""Writes tests/js/fixtures/core/shapes.json: what core sends for a made-up fleet of two machines,
built with core's own model and frame code, so that the shapes are core's. tests/test_core_shapes.py
builds it again and fails when core's shapes have moved. Run from the tree:
python tests/js/gen/core_shapes.py
"""

from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path

from agentctl_core.agents.brief import derive
from agentctl_core.groups import rules
from agentctl_core.model.card import card_of
from agentctl_core.model.codec import to_dict
from agentctl_core.model.types import (
    Agent,
    Fleet,
    Group,
    HostRow,
    LayoutEntry,
    Mark,
    Option,
    Permission,
    Project,
    Question,
    QuestionPart,
    Registry,
    Tool,
    Turn,
    TurnPage,
)
from agentctl_core.web.backend import AgentView
from agentctl_core.web.sse import frames

TARGET = Path(__file__).resolve().parent.parent / "fixtures" / "core" / "shapes.json"
SINCE = "2026-01-15T10:00:00Z"
LATER = "2026-01-15T10:05:00Z"
GROUP, OTHER, PROJECT = "g-1a2b3c", "g-4d5e6f", "p-1a2b3c"


def agent(host: str, key: str, state: str, **more: object) -> Agent:
    more.setdefault("state_since", SINCE)
    more.setdefault("cwd", "/home/alice/demo")
    more.setdefault("task", "Tidy the demo")
    return Agent(key=key, host=host, kind=key.split("-", maxsplit=1)[0], state=state, **more)


YES_NO = (Option(1, "Yes"), Option(2, "Yes, and do not ask again"), Option(3, "No"))
ASKED = Question(
    "fake",
    (QuestionPart("q0", "Which colour?", options=(Option(1, "Red"), Option(2, "Blue"))),),
)

RECORDS = (
    agent(
        "box1",
        "claude-0a1b2c3d4e",
        "needs_permission",
        name="ada",
        permission=Permission("Bash: rm -rf dist/", YES_NO),
    ),
    agent("box1", "claude-1b2c3d4e5f", "waiting_input", question=ASKED),
    agent("box2", "claude-2c3d4e5f6a", "done", background="1 shell"),
    agent("box2", "codex-3d4e5f6a7b", "done", label="Unread result"),
    agent("box2", "claude-4e5f6a7b8c", "done", seen_at=LATER),
    agent("box1", "claude-5f6a7b8c9d", "working", mark=Mark("done", LATER, "working", SINCE)),
    agent("box1", "claude-6a7b8c9d0e", "limited"),
    agent(
        "box1",
        "claude-7b8c9d0e1f",
        "dead",
        handoff_to=({"ref": "box1/claude-0a1b2c3d4e", "sid": "x", "id": "h1", "kind": "claude"},),
    ),
    agent("box1", "claude-8c9d0e1f2a", "idle", dismissed_since=SINCE),
    agent("box1", "claude-9d0e1f2a3b", "working", parent="claude-0a1b2c3d4e"),
)

GROUPS = (
    Group(GROUP, "Demo", 39, order=1),
    Group(OTHER, "Docs", 208, order=2),
    Group("g-7a8b9c", "Old", 100, order=3, archived=True),
)
PROJECTS = (
    Project(
        PROJECT,
        "Site",
        GROUP,
        members=("box1/claude-0a1b2c3d4e", "box1/claude-1b2c3d4e5f"),
        master="box1/claude-0a1b2c3d4e",
    ),
)
LAYOUT = {GROUP: LayoutEntry(120.0, -40.0, 60.0), OTHER: LayoutEntry(-80.0, 30.0)}
GROUP_OF = {
    "claude-0a1b2c3d4e": GROUP,
    "claude-1b2c3d4e5f": GROUP,
    "claude-2c3d4e5f6a": OTHER,
}
HOSTS = (
    HostRow("box1", local=True, colour=39),
    HostRow("box2", colour=None),
)


def fleet(records: tuple[Agent, ...], groups: tuple[Group, ...], hosts, layout, rev: int) -> Fleet:
    members = {ref for p in PROJECTS for ref in p.members}
    cards = []
    for rec in records:
        card = card_of(rec)
        gid = GROUP_OF.get(rec.key)
        pid = PROJECT if card.ref in members else None
        cards.append(replace(card, group_id=gid, project_id=pid))
    rows = tuple(
        rules._row(g, [c for c in cards if c.group_id == g.id]) for g in groups if not g.archived
    )
    return Fleet(
        cards=tuple(cards),
        rev=rev,
        epoch="e1",
        ts=SINCE,
        hosts=hosts,
        groups=rows,
        projects=PROJECTS,
        projects_rev=3,
        layout=layout,
        layout_rev=4,
    )


def agent_view(rec: Agent) -> dict:
    return to_dict(AgentView(card_of(rec), to_dict(rec), derive(rec, TURNS)))


TURNS = (
    Turn("t1", 1, SINCE, "user", "Tidy the demo"),
    Turn(
        "t2",
        2,
        SINCE,
        "assistant",
        "Looking at **dist**.",
        tools=(Tool("c1", "Bash", "bash", "$ ls dist"),),
    ),
    Turn("t3", 3, LATER, "event", "Permission asked", marker="permission_pending", options=YES_NO),
)


def turn_page() -> dict:
    page = TurnPage(TURNS, cursor="c3", first="c0", kind="claude", key="claude-0a1b2c3d4e")
    # as the transcript route answers
    return to_dict(replace(page, turns=())) | {"turns": [frames.turn_dict(t) for t in page.turns]}


def build() -> dict:
    first = fleet(RECORDS, GROUPS, HOSTS, LAYOUT, 1)
    changed = (
        replace(RECORDS[0], state="working", permission=None, state_since=LATER),
        *RECORDS[1:4],
        replace(RECORDS[4], state="idle", dismissed_since=SINCE),
        *RECORDS[5:6],
        *RECORDS[7:],
    )
    second = fleet(
        changed,
        (replace(GROUPS[0], name="Demo renamed"), *GROUPS[1:]),
        (HOSTS[0], replace(HOSTS[1], up=False, colour=208)),
        {**LAYOUT, OTHER: LayoutEntry(-90.0, 30.0)},
        2,
    )
    _, main = frames.delta(frames.View.of(first), frames.View.of(second))
    registry = Registry(
        rev=7,
        updated_at=SINCE,
        groups=GROUPS,
        projects=PROJECTS,
        projects_rev=3,
        layout=LAYOUT,
        layout_rev=4,
    )
    return {
        "fleet": to_dict(replace(first, cards=tuple(c for c in first.cards if c.main))),
        "snapshot": frames.View.of(first).snapshot(False),
        "delta": main,
        "registry": to_dict(registry),
        "turns": turn_page(),
        "permission": agent_view(RECORDS[0]),
        "question": agent_view(RECORDS[1]),
    }


def text() -> str:
    return json.dumps(build(), indent=1, sort_keys=True) + "\n"


if __name__ == "__main__":
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_text(text(), encoding="utf-8")
