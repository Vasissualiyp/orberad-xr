#!/usr/bin/env python3
"""Size limits for modules and functions.

src/**/*.py           module: 400 lines soft, 600 hard; function: 80 lines soft, 120 hard
src/**/*.js, *.mjs    module: 400 lines soft, 600 hard (functions are not measured)
tests/**/*.py         module: 800 lines hard

Soft limits print a warning. Hard limits fail unless scripts/size-allow.txt has an entry
"<path> <max>" or "<path>::<function> <max>" that allows the current size. An entry that is no
longer needed (the item is gone or back under the hard limit) also fails, so the list only shrinks.
"""

from __future__ import annotations

import ast
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ALLOW = ROOT / "scripts" / "size-allow.txt"
MODULE_SOFT, MODULE_HARD = 400, 600
FUNC_SOFT, FUNC_HARD = 80, 120
TEST_HARD = 800


def load_allow() -> dict[str, int]:
    allow: dict[str, int] = {}
    if not ALLOW.exists():
        return allow
    for raw in ALLOW.read_text().splitlines():
        line = raw.split("#", 1)[0].strip()
        if not line:
            continue
        item, _, limit = line.rpartition(" ")
        allow[item.strip()] = int(limit)
    return allow


def functions(tree: ast.AST) -> list[tuple[str, int]]:
    out = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            start = min([node.lineno] + [d.lineno for d in node.decorator_list])
            out.append((node.name, (node.end_lineno or node.lineno) - start + 1))
    return out


def measure() -> list[tuple[str, int, int, int]]:
    """(item, size, soft, hard) for every measured module and function."""
    items = []
    for path in sorted((ROOT / "src").rglob("*")):
        if path.suffix not in {".py", ".js", ".mjs"} or "node_modules" in path.parts:
            continue
        rel = path.relative_to(ROOT).as_posix()
        text = path.read_text(encoding="utf-8")
        items.append((rel, len(text.splitlines()), MODULE_SOFT, MODULE_HARD))
        if path.suffix == ".py":
            for name, size in functions(ast.parse(text, filename=rel)):
                items.append((f"{rel}::{name}", size, FUNC_SOFT, FUNC_HARD))
    for path in sorted((ROOT / "tests").rglob("*.py")):
        rel = path.relative_to(ROOT).as_posix()
        size = len(path.read_text(encoding="utf-8").splitlines())
        items.append((rel, size, TEST_HARD, TEST_HARD))
    return items


def main() -> int:
    allow = load_allow()
    errors, warnings, used = [], [], set()
    for item, size, soft, hard in measure():
        if size > hard:
            limit = allow.get(item)
            if limit is None:
                errors.append(f"{item}: {size} lines, hard limit {hard}")
            elif size > limit:
                errors.append(f"{item}: {size} lines, allow-list says at most {limit}")
            used.add(item)
        elif size > soft:
            warnings.append(f"{item}: {size} lines (soft limit {soft})")
    errors += [
        f"{item}: allow-list entry no longer needed, remove it"
        for item in allow
        if item not in used
    ]
    for w in warnings:
        print("size warning:", w)
    for e in errors:
        print("size error:", e, file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
