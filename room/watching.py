"""Lets the admin look at the room through the website without being one of its players.

The website gives this server the hash of a key that works once, with a console command.
Whoever connects with that key sees what the player of that slot sees, but nobody is told,
the player doesn't count as connected, and only links between hints can be changed.
"""

import asyncio
import hashlib
import logging
import re
import time
from weakref import WeakSet

import MultiServer

# Same as in backend/src/rooms/watch-key.ts.
KEY = re.compile(r"watch:[A-Za-z0-9_-]{43}")
KEY_SECONDS = 60
# The key can come through the console a bit later than the connection.
WAIT_SECONDS = 3
# How long the console waits to see who connects.
LOGIN_SECONDS = 5
READING = {"Get", "SetNotify", "GetDataPackage"}
# Where the website keeps which hint needs which.
LINKS = "archipelago-hint:needs:"

# Slot and time until which it works, by hash.
keys: dict[str, tuple[int, float]] = {}
watchers: WeakSet = WeakSet()
# Connections of the admin, which the console doesn't tell about.
hidden: WeakSet = WeakSet()
# Those that it told about.
shown: WeakSet = WeakSet()
connections = logging.getLogger("websockets.server")


def show(socket) -> None:
    if socket not in shown and socket not in hidden:
        shown.add(socket)
        connections.getChild("shown").info("connection open")


def is_shown(record: logging.LogRecord) -> bool:
    """Whether it's the admin is only known once they log in, so that someone connected
    is written then, or after a while for those who never do, such as port scanners."""
    socket = getattr(record, "websocket", None)
    message = record.getMessage()
    if socket is None or message not in ("connection open", "connection closed"):
        return True
    if message == "connection open":
        asyncio.get_running_loop().call_later(LOGIN_SECONDS, show, socket)
        return False
    show(socket)
    return socket in shown


def watch_key(self: MultiServer.ServerCommandProcessor, text: str = "") -> bool:
    """For the website, which shows the admin what players see."""
    slot, _, known = text.partition(" ")
    if not slot.isdigit() or not known:
        self.output("The website uses this to look at the room.")
        return False
    now = time.monotonic()
    for old in [one for one, (_, until) in keys.items() if until < now]:
        del keys[old]
    keys[known] = (int(slot), now + KEY_SECONDS)
    return True


async def use_key(password: str) -> int | None:
    """The slot that it is for. None for a key that doesn't work, or no longer."""
    known = hashlib.sha256(password.encode("utf-8", "replace")).hexdigest()
    end = time.monotonic() + WAIT_SECONDS
    while known not in keys and time.monotonic() < end:
        await asyncio.sleep(0.1)
    slot, until = keys.pop(known, (None, 0))
    return slot if time.monotonic() < until else None


def install(install_passwords) -> None:
    """Goes around the passwords of players, which don't matter here."""
    connect = MultiServer.process_client_cmd
    joined = MultiServer.on_client_joined
    left = MultiServer.on_client_left

    async def join_quietly(ctx, client) -> None:
        if client not in watchers:
            await joined(ctx, client)

    async def leave_quietly(ctx, client) -> None:
        if client not in watchers:
            await left(ctx, client)

    async def watch(ctx, client, args: dict) -> bool:
        """False when this isn't about someone who watches."""
        cmd = args.get("cmd")
        if client in watchers:
            is_link = cmd == "Set" and str(args.get("key", "")).startswith(LINKS)
            if cmd in READING or is_link:
                await connect(ctx, client, args)
            return True
        password = args.get("password")
        if (
            cmd != "Connect"
            or client.auth
            or not isinstance(password, str)
            or not KEY.fullmatch(password)
        ):
            if cmd == "Connect":
                show(client.socket)
            return False
        hidden.add(client.socket)
        slot = await use_key(password)
        if slot is None or ctx.connect_names.get(args.get("name")) != (0, slot):
            hidden.discard(client.socket)
            show(client.socket)
            await ctx.send_msgs(
                client, [{"cmd": "ConnectionRefused", "errors": ["InvalidPassword"]}]
            )
            return True
        watchers.add(client)
        await connect(ctx, client, {**args, "password": ctx.password})
        # So that it isn't counted as the player, and gets no messages.
        if client in ctx.clients[0][slot]:
            ctx.clients[0][slot].remove(client)
        if client in ctx.endpoints:
            ctx.endpoints.remove(client)
        return True

    MultiServer.on_client_joined = join_quietly
    MultiServer.on_client_left = leave_quietly
    MultiServer.ServerCommandProcessor.commands["watch_key"] = MultiServer.mark_raw(
        watch_key
    )
    connections.addFilter(is_shown)
    install_passwords()
    process = MultiServer.process_client_cmd

    async def watch_or_play(ctx, client, args: dict) -> None:
        if not isinstance(args, dict) or not await watch(ctx, client, args):
            await process(ctx, client, args)

    MultiServer.process_client_cmd = watch_or_play
