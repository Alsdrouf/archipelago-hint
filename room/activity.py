"""What the website shows about a room that Archipelago doesn't keep: who does how
much and when, everything that was found, and hints for players who are stuck.

The website reads it like any other value of the server, with "_read_" in front of the
keys, which clients can't change. The names are also in backend/src/contract.ts.
"""

import asyncio
import json
import random
import time

import MultiServer
from NetUtils import ClientStatus, SlotType

PREFIX = "archipelago_hint_"
PAGE = 1000
TICK_SECONDS = 10
PROGRESSION = 0b001
# Clients with these tags only look at the room.
WATCHING = {"HintGame", "Tracker", "TextOnly"}
TEAM = 0
COMMAND_MAX = 500


class Activity:
    def __init__(self, ctx: MultiServer.Context, room_id: str, settings: dict) -> None:
        self.ctx = ctx
        self.free_seconds = settings.get("freeHintMinutes", 0) * 60
        self.stuck_seconds = settings.get("stuckHintMinutes", 0) * 60
        self.players = [
            slot for slot, info in ctx.slot_info.items() if info.type == SlotType.player
        ]
        # [time, finder, receiver, item, location, flags, whether nobody played for it].
        # The time is 0 for what was found before this was kept.
        self.history: list[list[int]] = []
        self.last_check: dict[int, int] = {}
        self.finished: dict[int, int] = {}
        self.played = dict.fromkeys(self.players, 0)
        # Playing time that counts for the next free hint, and since the last check.
        self.towards_free = dict.fromkeys(self.players, 0)
        self.without_check = dict.fromkeys(self.players, 0)
        # While all items of a player are given out at once.
        self.is_automatic = False
        self.is_changed = False
        self.spheres = {
            (slot, location): number
            for number, sphere in enumerate(ctx.spheres)
            for slot, locations in sphere.items()
            for location in locations
        }
        self.pages = 0
        self.publish_as("room", lambda: {"id": room_id})
        self.publish_as("progress", self.progress)
        for slot in self.players:
            self.publish_as(f"checks_{slot}", lambda slot=slot: self.checks(slot))

    def publish_as(self, name: str, read) -> None:
        self.ctx.read_data[PREFIX + name] = read

    # Keeping it

    def get_save(self) -> dict:
        return {
            "history": self.history,
            "last_check": self.last_check,
            "finished": self.finished,
            "played": self.played,
            "towards_free": self.towards_free,
            "without_check": self.without_check,
        }

    def set_save(self, save: dict) -> None:
        self.history = save.get("history", [])
        for name in ("last_check", "finished", "played", "towards_free", "without_check"):
            getattr(self, name).update(save.get(name, {}))
        # What happened before this was kept.
        known = {(row[1], row[4]) for row in self.history}
        earlier = []
        for (_, slot), locations in self.ctx.location_checks.items():
            for location in sorted(locations):
                if (slot, location) not in known and location in self.ctx.locations[slot]:
                    item, receiver, flags = self.ctx.locations[slot][location]
                    earlier.append([0, slot, receiver, item, location, flags, 0])
        self.history = earlier + self.history
        for slot in self.players:
            if self.is_finished(slot):
                self.finished.setdefault(slot, 0)
        self.add_pages()

    # Telling it

    def is_finished(self, slot: int) -> bool:
        return self.ctx.client_game_state[TEAM, slot] == ClientStatus.CLIENT_GOAL

    def progress(self) -> dict:
        return {
            "historyCount": len(self.history),
            "players": {
                str(slot): {
                    "checked": len(self.ctx.location_checks[TEAM, slot]),
                    "total": len(self.ctx.locations[slot]),
                    "lastCheckAt": self.last_check.get(slot),
                    "playedSeconds": self.played[slot],
                    "finishedAt": self.finished.get(slot),
                }
                for slot in self.players
            },
        }

    def checks(self, slot: int) -> dict:
        return {
            "done": MultiServer.get_checked_checks(self.ctx, TEAM, slot),
            "left": MultiServer.get_missing_checks(self.ctx, TEAM, slot),
        }

    def add_pages(self) -> None:
        while self.pages * PAGE < len(self.history):
            start = self.pages * PAGE
            self.publish_as(
                f"history_{self.pages}",
                lambda start=start: self.history[start : start + PAGE],
            )
            self.pages += 1

    def send_progress(self) -> None:
        key = f"_read_{PREFIX}progress"
        targets = set(self.ctx.stored_data_notification_clients[key])
        if targets:
            self.ctx.broadcast(
                targets, [{"cmd": "SetReply", "key": key, "value": self.progress()}]
            )

    def report(self, kind: str, **details) -> None:
        """For the website, for Discord and the logs of the room. The console hides it."""
        print("@event " + json.dumps({"type": kind, **details}), flush=True)

    # What happens

    def name(self, slot: int) -> str:
        return self.ctx.player_names[TEAM, slot]

    def item_name(self, receiver: int, item: int) -> str:
        return self.ctx.item_names[self.ctx.games[receiver]][item]

    def location_name(self, finder: int, location: int) -> str:
        return self.ctx.location_names[self.ctx.games[finder]][location]

    def on_checks(self, slot: int, locations: list[int], is_automatic: bool) -> None:
        now = int(time.time())
        for location in locations:
            item, receiver, flags = self.ctx.locations[slot][location]
            self.history.append(
                [now, slot, receiver, item, location, flags, int(is_automatic)]
            )
            if flags & PROGRESSION and not is_automatic:
                self.report(
                    "item",
                    item=self.item_name(receiver, item),
                    location=self.location_name(slot, location),
                    finder=self.name(slot),
                    receiver=self.name(receiver),
                )
        self.add_pages()
        if not is_automatic:
            self.last_check[slot] = now
            self.without_check[slot] = 0
        self.is_changed = True

    def on_command(self, slot: int, text: str) -> None:
        # Nothing after "!admin", as that can be a password.
        if text.lower().startswith("!admin"):
            text = "!admin"
        self.report("command", player=self.name(slot), text=text[:COMMAND_MAX])

    def on_goal(self, slot: int) -> None:
        self.finished[slot] = int(time.time())
        self.is_changed = True
        self.report("goal", player=self.name(slot), game=self.ctx.games[slot])
        if len(self.finished) == len(self.players):
            self.report("end")

    def on_hints(self, hints) -> None:
        for hint in hints:
            self.report(
                "hint",
                item=self.item_name(hint.receiving_player, hint.item),
                location=self.location_name(hint.finding_player, hint.location),
                finder=self.name(hint.finding_player),
                receiver=self.name(hint.receiving_player),
            )

    # Hints that nobody pays for

    def say(self, slot: int, text: str) -> None:
        for client in self.ctx.clients[TEAM][slot]:
            self.ctx.notify_client(client, text)

    def give_free_hint(self, slot: int) -> bool:
        """The player chooses what to use it for. False when hints cost nothing."""
        if not self.ctx.get_hint_cost(slot):
            return False
        self.ctx.hints_used[TEAM, slot] -= 1
        self.ctx.broadcast(
            self.ctx.clients[TEAM][slot],
            [
                {
                    "cmd": "RoomUpdate",
                    "hint_points": MultiServer.get_slot_points(self.ctx, TEAM, slot),
                }
            ],
        )
        self.say(slot, "You got a free hint. Use it with !hint and the name of an item.")
        self.ctx.save()
        return True

    def hint_for_stuck(self, slot: int) -> bool:
        """Tells where something important is, starting with what is needed first."""
        wanted = [
            (finder, location)
            for finder, locations in self.ctx.locations.get_for_player(slot).items()
            for location in locations
            if self.ctx.locations[finder][location][2] & PROGRESSION
            and location not in self.ctx.location_checks[TEAM, finder]
            and not self.ctx.get_hint(TEAM, finder, location)
        ]
        if not wanted:
            return False
        last = len(self.ctx.spheres)
        first = min(self.spheres.get(place, last) for place in wanted)
        finder, location = random.choice(
            [place for place in wanted if self.spheres.get(place, last) == first]
        )
        self.say(slot, "You haven't found anything for a while, so here is a hint.")
        hints = MultiServer.collect_hint_location_id(self.ctx, TEAM, finder, location)
        self.ctx.notify_hints(TEAM, hints)
        self.ctx.save()
        return True

    def tick(self, seconds: int) -> None:
        """Only counts the time that someone really plays."""
        for slot in self.players:
            is_playing = not self.is_finished(slot) and any(
                not WATCHING & set(client.tags)
                for client in self.ctx.clients[TEAM][slot]
            )
            if not is_playing:
                continue
            self.played[slot] += seconds
            self.is_changed = True
            if self.free_seconds:
                self.towards_free[slot] += seconds
                if self.towards_free[slot] >= self.free_seconds:
                    self.towards_free[slot] = 0
                    self.give_free_hint(slot)
            if self.stuck_seconds:
                self.without_check[slot] += seconds
                if self.without_check[slot] >= self.stuck_seconds:
                    self.without_check[slot] = 0
                    self.hint_for_stuck(slot)

    async def run(self) -> None:
        last = time.monotonic()
        while not self.ctx.exit_event.is_set():
            # Many checks can come at once, so they are told together.
            await asyncio.sleep(1)
            try:
                elapsed = time.monotonic() - last
                if elapsed >= TICK_SECONDS:
                    last = time.monotonic()
                    self.tick(round(elapsed))
                if self.is_changed:
                    self.is_changed = False
                    self.send_progress()
            except Exception as error:  # The game goes on without it.
                self.ctx.logger.exception(error)


def install(room_id: str, settings: dict) -> None:
    """Makes the server keep all of this. Its functions look each other up by name,
    so they can be replaced."""
    context = MultiServer.Context
    register = MultiServer.register_location_checks
    release = MultiServer.release_player
    get_save = context.get_save
    set_save = context.set_save
    on_goal = context.on_goal_achieved
    notify_hints = context.notify_hints
    process = MultiServer.ClientMessageProcessor.__call__

    def register_and_keep(ctx, team, slot, locations, count_activity=True):
        locations = list(locations)
        new = (set(locations) & set(ctx.locations[slot])) - ctx.location_checks[
            team, slot
        ]
        register(ctx, team, slot, locations, count_activity)
        if new:
            is_automatic = ctx.activity.is_automatic or not count_activity
            ctx.activity.on_checks(slot, sorted(new), is_automatic)

    def release_and_keep(ctx, team, slot):
        ctx.activity.is_automatic = True
        try:
            release(ctx, team, slot)
        finally:
            ctx.activity.is_automatic = False

    def save_with(self) -> dict:
        return {**get_save(self), "archipelago_hint": self.activity.get_save()}

    def load_with(self, save: dict) -> None:
        set_save(self, save)
        self.activity.set_save(save.get("archipelago_hint", {}))

    def goal_and_keep(self, client) -> None:
        self.activity.on_goal(client.slot)
        on_goal(self, client)

    def notify_and_keep(self, team, hints, *arguments, **options) -> None:
        new = [
            hint
            for hint in hints
            if not hint.found and hint not in self.hints[team, hint.finding_player]
        ]
        notify_hints(self, team, hints, *arguments, **options)
        self.activity.on_hints(new)

    def process_and_keep(self, raw: str):
        if raw.startswith(self.marker):
            self.ctx.activity.on_command(self.client.slot, raw)
        return process(self, raw)

    def free_hint(self, player_name: str) -> bool:
        """Give a player a hint that costs them nothing, for what they want."""
        player = self.resolve_player(player_name)
        if not player:
            self.output(f"Could not find player {player_name}.")
            return False
        _, slot, name = player
        if not self.ctx.activity.give_free_hint(slot):
            self.output("Hints cost nothing in this room.")
            return False
        self.output(f"{name} got a free hint.")
        return True

    MultiServer.register_location_checks = register_and_keep
    MultiServer.release_player = release_and_keep
    context.get_save = save_with
    context.set_save = load_with
    context.on_goal_achieved = goal_and_keep
    context.notify_hints = notify_and_keep
    MultiServer.ClientMessageProcessor.__call__ = process_and_keep
    context.start_activity = lambda self: setattr(
        self, "activity", Activity(self, room_id, settings)
    )
    MultiServer.ServerCommandProcessor.commands["free_hint"] = MultiServer.mark_raw(
        free_hint
    )
