"""Lets players protect their slot with a password of their own, which Archipelago
doesn't know. They enter it in their game in place of the room's password.

The website only gives hashes to this server: at the start in SLOT_PASSWORDS, as JSON by
slot, and later with a console command. backend/src/rooms/slot-password.ts makes them.
"""

import asyncio
import hashlib
import hmac
import json
import os
from base64 import urlsafe_b64decode

import MultiServer

# Same as in slot-password.ts. Takes about 50 ms, so that guessing is slow.
COST = {"n": 2**14, "r": 8, "p": 1, "dklen": 32}
WRONG_SECONDS = 1

hashes: dict[int, str] = {}
# One at a time, as each needs 16 MB of memory.
checking = asyncio.Lock()


class Message(dict):
    """What a client sent. Archipelago logs it when it refuses someone, and the
    admin shouldn't read there what players typed."""

    def __repr__(self) -> str:
        return repr({**self, "password": "(hidden)"})


def matches(password: str, known: str) -> bool:
    salt, expected = (
        urlsafe_b64decode(part + "=" * (-len(part) % 4)) for part in known.split(":")
    )
    made = hashlib.scrypt(password.encode("utf-8", "replace"), salt=salt, **COST)
    return hmac.compare_digest(made, expected)


async def is_right(password: str | None, known: str) -> bool:
    if not password or len(password) > 1000:
        return False
    async with checking:
        # The game goes on meanwhile.
        return await asyncio.to_thread(matches, password, known)


def slot_password(self: MultiServer.ServerCommandProcessor, text: str = "") -> bool:
    """For the website, which sets the passwords that players chose."""
    slot, _, known = text.partition(" ")
    if not slot.isdigit():
        self.output("Players set their password on the website.")
        return False
    if known:
        hashes[int(slot)] = known
    else:
        hashes.pop(int(slot), None)
    return True


def install() -> None:
    hashes.update(
        (int(slot), known)
        for slot, known in json.loads(os.environ.get("SLOT_PASSWORDS", "{}")).items()
    )
    process = MultiServer.process_client_cmd

    async def process_and_check(ctx, client, args: dict) -> None:
        if isinstance(args, dict) and args.get("cmd") == "Connect":
            args = Message(args)
            name, password = args.get("name"), args.get("password")
            _, slot = (
                ctx.connect_names.get(name, (0, 0)) if isinstance(name, str) else (0, 0)
            )
            known = hashes.get(slot)
            # Archipelago refuses anything else by itself.
            if known and isinstance(password, (str, type(None))):
                if not await is_right(password, known):
                    ctx.logger.info(f"Wrong password for the slot of {name}.")
                    await asyncio.sleep(WRONG_SECONDS)
                    await ctx.send_msgs(
                        client,
                        [{"cmd": "ConnectionRefused", "errors": ["InvalidPassword"]}],
                    )
                    return
                # It takes the place of the room's password.
                args["password"] = ctx.password
        await process(ctx, client, args)

    MultiServer.process_client_cmd = process_and_check
    MultiServer.ServerCommandProcessor.commands["slot_password"] = MultiServer.mark_raw(
        slot_password
    )
