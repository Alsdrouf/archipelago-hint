"""Runs one room with Archipelago's own server.

/game holds the generated game (read only) and /save the progress. The room's
settings come from ROOM_SETTINGS, as JSON.
"""

import asyncio
import json
import os
import pickle
import threading
import zipfile
import zlib
from argparse import Namespace

import MultiServer
import slot_passwords
import Utils
import watching
from activity import install
from goals import describe, read_goals
from NetUtils import ClientStatus, SlotType

GAME = "/game/game.zip"
SAVE = "/save/game.apsave"
PORT = 38281

# Loading every world only for this takes a lot of memory. These are all of them
# in Archipelago 0.6.8 (`hint_blacklist`).
NOT_HINTABLE = {
    "A Link to the Past": {"Triforce"},
    "Castlevania - Circle of the Moon": {"Battle Arena: End reward"},
}

# Where the website finds the goals, with "_read_" in front. Clients can't change it.
GOALS_KEY = "archipelago_hint_goals"

# Where Archipelago writes its logs. Docker keeps the ones that count.
Utils.user_path.cached_path = "/tmp"

settings = json.loads(os.environ["ROOM_SETTINGS"])
save_lock = threading.Lock()


def load_world_data(self: MultiServer.Context) -> None:
    self.non_hintable_names.update(NOT_HINTABLE)


def init_save(self: MultiServer.Context, enabled: bool = True) -> None:
    """Unlike the original, stops when a save can't be read, instead of starting
    over and writing over it."""
    self.saving = True
    self.save_filename = SAVE
    if os.path.exists(SAVE):
        with open(SAVE, "rb") as file:
            self.set_save(Utils.restricted_loads(zlib.decompress(file.read())))
        # The save also has the settings of last time.
        self.password = settings["password"] or None
        self.server_password = None
        self.hint_cost = settings["hintCost"]
        self.release_mode = settings["releaseMode"]
        self.collect_mode = settings["collectMode"]
        self.remaining_mode = settings["remainingMode"]
    self._start_async_saving()
    # Kept, as Python would otherwise be free to stop it.
    self.activity_task = asyncio.get_running_loop().create_task(self.activity.run())


def save(self: MultiServer.Context, exit_save: bool = False) -> bool:
    """Unlike the original, never leaves half a file behind."""
    try:
        data = zlib.compress(pickle.dumps(self.get_save()))
        with save_lock:
            with open(SAVE + ".new", "wb") as file:
                file.write(data)
                file.flush()
                os.fsync(file.fileno())
            os.replace(SAVE + ".new", SAVE)
    except Exception as error:
        self.logger.exception(error)
        return False
    return True


def load(self: MultiServer.Context, multidatapath: str, *arguments) -> None:
    """Also finds everyone's goal, for the website and "!goal"."""
    original_load(self, multidatapath, *arguments)
    self.goals = {}
    try:
        slots = {
            slot: info.game
            for slot, info in self.slot_info.items()
            if info.type == SlotType.player
        }
        with zipfile.ZipFile(multidatapath) as game:
            self.goals = read_goals(game, slots)
    except Exception as error:  # The game can be played without knowing them.
        self.logger.exception(error)
    goals = {str(slot): goal for slot, goal in self.goals.items()}
    self.read_data[GOALS_KEY] = lambda: goals
    self.start_activity()


def goal_line(ctx: MultiServer.Context, team: int, slot: int) -> str:
    is_done = ctx.client_game_state[team, slot] == ClientStatus.CLIENT_GOAL
    return (
        f"{ctx.get_aliased_name(team, slot)} ({ctx.games[slot]}): "
        f"{describe(ctx.goals.get(slot))}{' - reached' if is_done else ''}"
    )


def show_goals(self: MultiServer.CommandProcessor, player_name: str = "") -> bool:
    """Show what everyone has to do to win, or only one player with the
    settings that can belong to it. For example: goal Alice"""
    if not player_name:
        players = [
            (team, slot)
            for team, slot in self.ctx.player_names
            if self.ctx.slot_info[slot].type == SlotType.player
        ]
        self.output(
            "\n".join(["Goals:", *(goal_line(self.ctx, *player) for player in players)])
        )
        return True
    name, usable, response = MultiServer.get_intended_text(
        player_name, self.ctx.player_names.values()
    )
    if not usable:
        self.output(response)
        return False
    team, slot = self.ctx.player_name_lookup[name]
    related = (self.ctx.goals.get(slot) or {}).get("related", [])
    self.output(
        "\n".join(
            [
                goal_line(self.ctx, team, slot),
                *(f"  {one['name']}: {one['value']}" for one in related),
            ]
        )
    )
    return True


# Archipelago looks its class up by name, so it can't be a subclass.
MultiServer.Context._load_world_data = load_world_data
MultiServer.Context.init_save = init_save
MultiServer.Context._save = save
original_load = MultiServer.Context.load
MultiServer.Context.load = load
# "!goal" for players, and "/goal" in the console.
for processor in (
    MultiServer.ClientMessageProcessor,
    MultiServer.ServerCommandProcessor,
):
    processor.commands["goal"] = MultiServer.mark_raw(show_goals)

install(os.environ.get("ROOM_ID", ""), settings)
watching.install(slot_passwords.install)

asyncio.run(
    MultiServer.main(
        Namespace(
            multidata=GAME,
            host="0.0.0.0",
            port=PORT,
            # Moderators use the website, so there is no "!admin" in the chat.
            server_password=None,
            password=settings["password"] or None,
            disable_save=False,
            cert=None,
            cert_key=None,
            loglevel="info",
            logtime=False,
            location_check_points=1,
            hint_cost=settings["hintCost"],
            disable_item_cheat=True,
            release_mode=settings["releaseMode"],
            collect_mode=settings["collectMode"],
            countdown_mode="auto",
            remaining_mode=settings["remainingMode"],
            auto_shutdown=0,
            use_embedded_options=False,
            compatibility=2,
            log_network=False,
        )
    )
)
