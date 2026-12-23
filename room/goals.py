"""Finds out what each player has to do to win.

Archipelago has no common way to say this. Most games have an option for it, and
the spoiler log lists everyone's options in words. So this goes by what those
options are called, and works for games that nobody here has heard of. Games made
without a spoiler log, such as those for a race, don't tell.
"""

import io
import re
import zipfile

# What the option that chooses the goal is called.
GOAL = re.compile(
    r"\b(goals?|objectives?|victory|win condition|ending|required route)\b"
    r"|\bcompletion (condition|type)\b",
    re.IGNORECASE,
)
# Options about the goal that don't choose it.
NOT_GOAL = re.compile(
    r"\b(amount|bad|count|custom|hide|list|lock|percent\w*|requirements?|songs?|speed)\b",
    re.IGNORECASE,
)
# How much of something it takes. Often only some of these count for the goal.
AMOUNT = re.compile(r"\b(goals?|needed|require[ds]?|requirements?|to win)\b", re.IGNORECASE)
LIMIT = re.compile(r"^(max|min)(imum)?\b|\b(level|multiplier|trap)\b", re.IGNORECASE)
SWITCH = {"yes", "no", "on", "off"}
MAX_RELATED = 12
MAX_TEXT = 200
# Far more than the options of a large game need. Anyone can upload a file.
MAX_LINES = 500_000
MAX_LINE = 10_000


def read_options(lines, slots: dict[int, str]) -> dict[int, list[tuple[str, str]]]:
    """Everyone's options, as (name, value). `slots` has the players' games."""
    options: dict[int, list[tuple[str, str]]] = {}
    # With one player, the log doesn't say whose options these are.
    slot = next(iter(slots)) if len(slots) == 1 else None
    is_inside = False
    for _ in range(MAX_LINES):
        line = lines.readline(MAX_LINE)
        if not line:
            break
        text = line.strip()
        if match := re.match(r"Player (\d+): ", line):
            slot = int(match[1])
            is_inside = False
        elif line.startswith("Game:") and slot in slots and slot not in options:
            options[slot] = []
            is_inside = True
        elif not text:
            is_inside = False
            if len(options) == len(slots):
                break
        elif is_inside and ":" in text:
            name, _, value = text.partition(":")
            options[slot].append((name.strip(), value.strip()))
    return options


def find_goal(options: list[tuple[str, str]]) -> dict:
    """What to do to win, and the amounts that can belong to it. The goal is None when
    no option chooses it, as in games that only have one ending."""
    goals = []
    amounts = []
    for name, value in options:
        if not value or value.lower() in SWITCH:
            continue
        entry = {"name": name[:MAX_TEXT], "value": value[:MAX_TEXT]}
        if value[0].isdigit():
            if AMOUNT.search(name) and not LIMIT.search(name):
                amounts.append(entry)
        elif GOAL.search(name) and not NOT_GOAL.search(name):
            goals.append(entry)
    if not goals:
        # Some games only have an amount to reach, such as a score.
        own = next(
            (one for one in amounts if re.search(r"\b(goal|to win)\b", one["name"], re.I)),
            None,
        )
        if own is not None:
            amounts.remove(own)
            goals.append({"name": "Goal", "value": f"{own['name']}: {own['value']}"})
    return {
        "goal": goals[0]["value"] if goals else None,
        "related": (goals[1:] + amounts)[:MAX_RELATED],
    }


def read_goals(game: zipfile.ZipFile, slots: dict[int, str]) -> dict[int, dict]:
    """By slot. A slot is missing when its goal isn't known."""
    log = next((n for n in game.namelist() if n.endswith("_Spoiler.txt")), None)
    if log is None:
        return {}
    with game.open(log) as file:
        lines = io.TextIOWrapper(file, encoding="utf-8-sig", errors="replace")
        options = read_options(lines, slots)
    return {slot: find_goal(options[slot]) for slot in options}


def describe(goal: dict | None) -> str:
    if goal is None:
        return "not known, as this game has no spoiler log"
    return goal["goal"] or "no goal setting found"
