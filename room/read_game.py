"""Reads an uploaded game and unpacks the players' files.

It runs in a container of its own without a network, as anyone could have made
the file. The last line it prints is JSON, for the runner.
"""

import io
import json
import os
import re
import sys
import zipfile

import MultiServer
import Utils
from goals import read_goals
from NetUtils import SlotType

GAME = "/game/game.zip"
FILES = "/game/files"
MAX_FILES = 1000
MAX_BYTES = 1024 * 1024 * 1024
MODES = {"auto", "enabled", "disabled", "goal", "auto-enabled"}


class Refused(Exception):
    """A problem that can be shown to the person who uploaded the file."""


def set_address(data: bytes, address: str) -> tuple[bytes, int | None]:
    """Puts the room's address in a patch file, so that its client connects by
    itself. Also returns whose file it is."""
    if not zipfile.is_zipfile(io.BytesIO(data)):
        return data, None
    with zipfile.ZipFile(io.BytesIO(data)) as patch:
        if "archipelago.json" not in patch.namelist():
            return data, None
        manifest = json.loads(patch.read("archipelago.json"))
        player = manifest.get("player")
        player = player if isinstance(player, int) else None
        if "server" not in manifest:
            return data, player
        manifest["server"] = address
        result = io.BytesIO()
        with zipfile.ZipFile(result, "w") as copy:
            for entry in patch.infolist():
                if entry.filename == "archipelago.json":
                    copy.writestr("archipelago.json", json.dumps(manifest))
                else:
                    copy.writestr(entry, patch.read(entry), entry.compress_type, 9)
        return result.getvalue(), player


def unpack(game: zipfile.ZipFile, address: str, slots: set[int]) -> list[dict]:
    entries = [entry for entry in game.infolist() if not entry.is_dir()]
    if len(entries) > MAX_FILES or sum(e.file_size for e in entries) > MAX_BYTES:
        raise Refused("This game has too many or too large files.")
    os.makedirs(FILES)
    files = []
    for entry in entries:
        name = re.sub(r"[^\w .()+\[\]&'!,-]", "_", os.path.basename(entry.filename))
        if name.startswith(".") or name.endswith(".archipelago"):
            continue
        path = os.path.join(FILES, name)
        if os.path.exists(path):
            continue
        data, slot = set_address(game.read(entry), address)
        if slot is None:
            match = re.search(r"[_-]P(\d+)(?=[_.-])", name)
            slot = int(match[1]) if match else None
        with open(path, "wb") as file:
            file.write(data)
        files.append(
            {
                "name": name,
                "slot": slot if slot in slots else None,
                "isSpoiler": "spoiler" in name.lower(),
                "size": len(data),
            }
        )
    return files


def read_mode(options: dict, name: str, default: str) -> str:
    value = str(options.get(name, default)).replace("_", "-")
    return value if value in MODES else default


def read_game(address: str) -> dict:
    try:
        game = zipfile.ZipFile(GAME)
        name = next(n for n in game.namelist() if n.endswith(".archipelago"))
    except (zipfile.BadZipFile, StopIteration):
        raise Refused(
            "This isn't a generated game. Choose the AP_….zip from Archipelago's output folder."
        ) from None
    try:
        data = MultiServer.Context.decompress(game.read(name))
    except Utils.VersionException:
        raise Refused("This game is from a newer Archipelago version.") from None

    needed = Utils.Version(*data["minimum_versions"]["server"])
    if needed > Utils.version_tuple:
        raise Refused(
            f"This game needs Archipelago {needed.as_simple_string()}, "
            f"and this website has {Utils.__version__}."
        )
    slots = data["slot_info"]
    missing = {s.game for s in slots.values()} - set(data.get("datapackage", {}))
    missing.discard("Archipelago")
    if missing:
        raise Refused(
            "This game is from an old Archipelago version and can't be hosted here."
        )
    players = [
        {"slot": slot, "name": info.name, "game": info.game}
        for slot, info in sorted(slots.items())
        if info.type == SlotType.player
    ]
    games = {player["slot"]: player["game"] for player in players}
    try:
        goals = read_goals(game, games)
    except Exception as error:  # The game works without knowing them.
        print(repr(error), file=sys.stderr)
        goals = {}
    for player in players:
        player["goal"] = goals.get(player["slot"])
    options = data.get("server_options", {})
    hint_cost = options.get("hint_cost", 10)
    return {
        "seed": str(data["seed_name"]),
        "version": ".".join(str(part) for part in data["version"][:3]),
        "players": players,
        "files": unpack(game, address, {player["slot"] for player in players}),
        # What the person who generated it chose. The passwords stay out.
        "settings": {
            "password": "",
            "hintCost": min(max(hint_cost, 0), 100) if isinstance(hint_cost, int) else 10,
            "releaseMode": read_mode(options, "release_mode", "auto"),
            "collectMode": read_mode(options, "collect_mode", "auto"),
            "remainingMode": (
                mode
                if (mode := read_mode(options, "remaining_mode", "goal"))
                in {"enabled", "disabled", "goal"}
                else "goal"
            ),
        },
    }


try:
    print(json.dumps({"game": read_game(sys.argv[1])}))
except Refused as problem:
    print(json.dumps({"problem": str(problem)}))
except Exception as error:  # The file can be broken in any way.
    print(repr(error), file=sys.stderr)
    print(json.dumps({"problem": "This game can't be read. The file may be damaged."}))
