"""Checks players' settings and generates games, with all of Archipelago.

    python generator.py check     reads /players/new.yaml
    python generator.py generate  makes a game of /players in /output
    python generator.py catalog   copies the list of games to /catalog
    python generator.py try       makes that list, when the image is built

It runs in a container of its own without a network, as players write the files.
The last line it prints is JSON, for the runner.
"""

import json
import logging
import multiprocessing
import os
import re
import shutil
import sys
import tempfile
import traceback

import Utils

# Where Archipelago writes its logs and settings. Nothing there is kept.
Utils.user_path.cached_path = tempfile.gettempdir()

PLAYERS = "/players"
OUTPUT = "/output"
CATALOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "catalog")
MAX_GAMES_PER_FILE = 20
TRY_SECONDS = 180


class Refused(Exception):
    """A problem that can be shown to the player."""


def causes(error: BaseException) -> str:
    """Archipelago's own words for what went wrong, without its call stack."""
    parts: list[str] = []
    current: BaseException | None = error
    while current is not None:
        text = str(current).strip()
        # These come from trying things out, and only confuse.
        is_noise = parts and isinstance(current, (AttributeError, KeyError))
        if text and not is_noise and not any(text in part for part in parts):
            parts.append(text)
        current = current.__cause__ or current.__context__
    return "\n".join(parts)[:4000] or type(error).__name__


def split_documents(text: str) -> list[str]:
    """One file can have the settings of several games, with --- in between."""
    import yaml

    starts = [
        event.start_mark.index
        for event in yaml.parse(text, Loader=yaml.SafeLoader)
        if isinstance(event, yaml.DocumentStartEvent) and event.explicit
    ]
    edges = sorted({0, *starts, len(text)})
    parts = [text[a:b] for a, b in zip(edges, edges[1:])]
    return [part for part in parts if yaml.safe_load(part) is not None]


def check_document(text: str, games: dict[str, bool]) -> dict:
    import Generate

    (weights,) = Utils.parse_yamls(text)
    if not isinstance(weights, dict):
        raise Refused("These aren't the settings of a game.")
    name = weights.get("name")
    if not isinstance(name, (str, int)) or not str(name).strip():
        raise Refused('Fill in one "name" for the player.')
    name = str(name).strip()
    # Archipelago shortens it, once it filled in what is between { and }.
    if "{" not in name:
        name = name[:16].strip()
    if name.lower() == "archipelago":
        raise Refused("Archipelago itself has this name. Choose another one.")
    if weights.get("quantity", 1) != 1:
        raise Refused('"quantity" has to be 1. Add the game again instead.')

    chosen = weights.get("game")
    options = (
        [game for game, weight in chosen.items() if weight]
        if isinstance(chosen, dict)
        else [chosen]
    )
    if not options or options == [None]:
        raise Refused('Fill in which "game" it is.')
    for game in options:
        if game not in games:
            raise Refused(f"This website doesn't have the game {game}.")
        if not games[game]:
            raise Refused(f"{game} can't be generated on this website yet.")
    try:
        Generate.roll_settings(weights, Generate.mystery_argparse([]).plando)
    except Exception as error:
        raise Refused(f"{name}: {causes(error)}") from error
    return {
        "name": name[:100],
        "game": options[0] if len(options) == 1 else "Random game",
        "yaml": text,
    }


def check() -> dict:
    import yaml

    with open(os.path.join(PLAYERS, "new.yaml"), encoding="utf-8") as file:
        # Invisible, and only allowed at the start. Pasting files together moves it.
        text = file.read().replace("\ufeff", "")
    with open(os.path.join(CATALOG, "games.json"), encoding="utf-8") as file:
        games = {game["name"]: game["isAvailable"] for game in json.load(file)}
    try:
        documents = split_documents(text)
    except yaml.YAMLError as error:
        raise Refused(f"This isn't valid YAML.\n{error}") from None
    if not documents:
        raise Refused("This file is empty.")
    if len(documents) > MAX_GAMES_PER_FILE:
        raise Refused("This file has too many games.")
    return {"entries": [check_document(document, games) for document in documents]}


def make_game(players: str, output: str) -> None:
    import Generate
    from Main import main as generate_multiworld

    arguments = Generate.mystery_argparse(
        ["--player_files_path", players, "--outputpath", output]
    )
    generate_multiworld(*Generate.main(arguments))


def generate() -> dict:
    Utils.init_logging("Generate", loglevel="info")
    try:
        make_game(PLAYERS, OUTPUT)
    except Exception as error:
        logging.error("Generation failed", exc_info=error)
        raise Refused(causes(error)) from error
    games = [name for name in os.listdir(OUTPUT) if name.endswith(".zip")]
    if len(games) != 1:
        raise Refused("Archipelago didn't make a game.")
    return {"file": games[0]}


def try_game(template: str, result) -> None:
    """Runs in a process of its own, as some games stop the whole program."""
    problem = None
    with tempfile.TemporaryDirectory() as folder, open(os.devnull, "w") as nowhere:
        sys.stdout = sys.stderr = nowhere
        players = os.path.join(folder, "players")
        os.mkdir(players)
        shutil.copy(template, players)
        try:
            make_game(players, os.path.join(folder, "output"))
        except BaseException as error:
            problem = "".join(traceback.format_exception_only(error)).strip()
    result.put(problem)


def try_all() -> dict:
    """Finds out which games can be made without anything else, such as a ROM."""
    import Options
    from worlds import AutoWorldRegister, failed_world_loads

    if failed_world_loads:
        raise RuntimeError(f"These games don't load: {list(failed_world_loads)}")
    everything = os.path.join(tempfile.mkdtemp(), "templates")
    Options.generate_yaml_templates(everything, False)
    os.makedirs(CATALOG)
    names = sorted(
        (name for name, world in AutoWorldRegister.world_types.items() if not world.hidden),
        key=str.casefold,
    )
    # The worlds are loaded once, and each copy of this process has them.
    context = multiprocessing.get_context("fork")
    waiting = list(names)
    running: dict[str, tuple] = {}
    problems: dict[str, str | None] = {}
    import time

    while waiting or running:
        while waiting and len(running) < min(os.cpu_count() or 1, 6):
            name = waiting.pop(0)
            template = os.path.join(everything, Utils.get_file_safe_name(name) + ".yaml")
            result = context.SimpleQueue()
            process = context.Process(target=try_game, args=(template, result))
            process.start()
            running[name] = (process, result, time.monotonic())
        for name, (process, result, since) in list(running.items()):
            if process.is_alive() and time.monotonic() - since > TRY_SECONDS:
                process.kill()
                process.join()
                problems[name] = "It took too long."
            elif not process.is_alive():
                problems[name] = (
                    result.get() if not result.empty() else "It stopped the program."
                )
            else:
                continue
            del running[name]
        time.sleep(0.05)

    games = []
    for index, name in enumerate(names):
        problem = problems[name]
        print(f"{'no ' if problem else 'yes'} {name} {(problem or '')[:200]!r}")
        # A name can have characters that a file can't.
        file = f"{index}.yaml"
        template = os.path.join(everything, Utils.get_file_safe_name(name) + ".yaml")
        with open(template, encoding="utf-8-sig") as source:
            text = source.read()
        with open(os.path.join(CATALOG, file), "w", encoding="utf-8") as target:
            target.write(text)
        games.append({"name": name, "isAvailable": problem is None, "template": file})
    with open(os.path.join(CATALOG, "games.json"), "w", encoding="utf-8") as output:
        json.dump(games, output)
    available = sum(game["isAvailable"] for game in games)
    if available < 30:
        raise RuntimeError(f"Only {available} games work, so something is wrong.")
    return {"available": available, "of": len(games)}


def copy_catalog() -> dict:
    shutil.copytree(CATALOG, "/catalog", dirs_exist_ok=True)
    return {}


ACTIONS = {
    "check": check,
    "generate": generate,
    "catalog": copy_catalog,
    "try": try_all,
}

if __name__ == "__main__":
    try:
        answer = ACTIONS[sys.argv[1]]()
    except Refused as refused:
        answer = {"problem": str(refused)}
    except Exception as error:
        if sys.argv[1] == "try":
            raise
        traceback.print_exception(error)
        answer = {"problem": "This file can't be read."}
    print("\n" + json.dumps(answer), flush=True)
    # Some games leave threads behind, which would keep it from ending.
    sys.stdout.flush()
    os._exit(0)
