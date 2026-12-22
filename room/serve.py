"""Runs one room with Archipelago's own server.

/game holds the generated game (read only) and /save the progress. The room's
settings come from ROOM_SETTINGS, as JSON.
"""

import asyncio
import json
import os
import pickle
import threading
import zlib
from argparse import Namespace

import MultiServer
import Utils

GAME = "/game/game.zip"
SAVE = "/save/game.apsave"
PORT = 38281

# Loading every world only for this takes a lot of memory. These are all of them
# in Archipelago 0.6.8 (`hint_blacklist`).
NOT_HINTABLE = {
    "A Link to the Past": {"Triforce"},
    "Castlevania - Circle of the Moon": {"Battle Arena: End reward"},
}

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


# Archipelago looks its class up by name, so it can't be a subclass.
MultiServer.Context._load_world_data = load_world_data
MultiServer.Context.init_save = init_save
MultiServer.Context._save = save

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
