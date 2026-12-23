"""Tells how far everyone is in a game whose server isn't running, as the server itself
does in activity.py. The last line it prints is JSON, for the runner."""

import json

from NetUtils import ClientStatus, SlotType
from reach import read_multidata, read_save

GAME = "/game/game.zip"
SAVE = "/save/game.apsave"
TEAM = 0


def find_progress() -> dict[str, dict]:
    game = read_multidata(GAME)
    save = read_save(SAVE)
    kept = save.get("archipelago_hint", {})
    checks = save.get("location_checks", {})
    states = save.get("client_game_state", {})
    # Pairs in older saves.
    states = dict(states)
    checks = dict(checks)

    players = {}
    for slot, info in game["slot_info"].items():
        if info.type != SlotType.player:
            continue
        is_finished = states.get((TEAM, slot)) == ClientStatus.CLIENT_GOAL
        players[str(slot)] = {
            "checked": len(checks.get((TEAM, slot), ())),
            "total": len(game["locations"].get(slot, {})),
            "lastCheckAt": kept.get("last_check", {}).get(slot),
            "playedSeconds": kept.get("played", {}).get(slot, 0),
            "finishedAt": kept.get("finished", {}).get(slot, 0 if is_finished else None),
        }
    return players


print(json.dumps({"players": find_progress()}))
