"""Checks players' settings and generates games, with all of Archipelago.

    python generator.py check           reads /players/new.yaml
    python generator.py generate SEED   makes a game of /players in /output. It tries again
                                        with other luck when that fails
    python generator.py reach SEED      makes the same game again, and finds out what
                                        everyone can reach now (see reach.py)
    python generator.py catalog CHANGED lists the games in /catalog, with those that
                                        were added. CHANGED is what to try again, or null
    python generator.py inspect         describes /upload/file, an .apworld that was
                                        not approved yet, without running it. Also
                                        lists what its code does (see analyze.py)
    python generator.py identify NAME   finds the games that need /upload/file, a ROM
    python generator.py try             makes the list of Archipelago's own games, when
                                        the image is built

Games that were added are in /worlds, and ROMs in /roms.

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
import time
import traceback
import zipfile

import Utils

# Where Archipelago writes its logs and settings. Nothing there is kept.
Utils.user_path.cached_path = tempfile.gettempdir()

PLAYERS = "/players"
OUTPUT = "/output"
WORLDS = "/worlds"
ROMS = "/roms"
UPLOAD = "/upload/file"
CATALOG = "/catalog"
PREVIOUS_CATALOG = "/previous"
# Only Archipelago's own games, without any ROM.
OWN_CATALOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "catalog")
MAX_GAMES_PER_FILE = 20
TRY_SECONDS = 100
# How often to try to make a game, as some only fail with a few seeds.
ATTEMPTS = 3
# Settings that take longer than this to fail aren't tried again.
ATTEMPT_SECONDS = 180


class Refused(Exception):
    """A problem that can be shown to the player."""


def read_catalog(folder: str) -> dict:
    with open(os.path.join(folder, "games.json"), encoding="utf-8") as file:
        return json.load(file)


def use_worlds(wanted=lambda module: True) -> list[str]:
    """Has to come before anything imports the worlds. Returns the added ones."""
    folder = Utils.user_path("worlds")
    # It is there already when a game is tried again.
    shutil.rmtree(folder, ignore_errors=True)
    os.makedirs(folder)
    modules = []
    for file in sorted(os.listdir(WORLDS)) if os.path.isdir(WORLDS) else []:
        module = file.removesuffix(".apworld")
        if module != file and wanted(module):
            os.symlink(os.path.join(WORLDS, file), os.path.join(folder, file))
            modules.append(module)
    return modules


def use_worlds_for(text: str, catalog: dict) -> None:
    """Only those that these settings mention, as each one takes time to load."""
    needed = {
        game["module"]
        for game in catalog["games"]
        if game["module"] and game["name"] in text
    }
    use_worlds(lambda module: module in needed)


def rom_settings(world) -> dict:
    """The ROMs that a game asks for, by the name that they get here."""
    import settings

    try:
        group = world.settings
        key = world.settings_key
    except Exception:
        return {}
    if group is None:
        return {}
    found = {}
    for name in dir(type(group)):
        value = getattr(type(group), name, None)
        # Others are for playing, such as where the game is installed.
        is_rom = (
            isinstance(value, settings.FilePath) and value.copy_to and not value.is_exe
        )
        if is_rom and re.fullmatch(r"\w+", f"{key}{name}"):
            found[f"{key}.{name}"] = (group, name, value)
    return found


def use_roms() -> None:
    from worlds import AutoWorldRegister

    for world in AutoWorldRegister.world_types.values():
        for rom, (group, name, value) in rom_settings(world).items():
            path = os.path.join(ROMS, rom)
            if os.path.exists(path):
                setattr(group, name, type(value)(path))


def causes(error: BaseException) -> str:
    """Archipelago's own words for what went wrong, without its call stack."""
    parts: list[str] = []
    current: BaseException | None = error
    while current is not None:
        text = str(current).strip()
        if isinstance(current, (AttributeError, IndexError, KeyError, TypeError)):
            # On its own it doesn't say anything, and it can be long.
            text = f"{type(current).__name__}: {text[:300]}"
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


def check_document(text: str, games: dict[str, dict]) -> dict:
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
        if not games[game]["isAvailable"]:
            raise Refused(
                f"{game} needs a ROM that this website doesn't have."
                if games[game]["missingRoms"]
                else f"{game} can't be generated on this website."
            )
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
    catalog = read_catalog(CATALOG)
    use_worlds_for(text, catalog)
    games = {game["name"]: game for game in catalog["games"]}
    try:
        documents = split_documents(text)
    except yaml.YAMLError as error:
        raise Refused(f"This isn't valid YAML.\n{error}") from None
    if not documents:
        raise Refused("This file is empty.")
    if len(documents) > MAX_GAMES_PER_FILE:
        raise Refused("This file has too many games.")
    return {"entries": [check_document(document, games) for document in documents]}


def make_game(players: str, output: str, seed: int | None = None, *more: str):
    import Generate
    from Main import main as generate_multiworld

    arguments = Generate.mystery_argparse(
        ["--player_files_path", players, "--outputpath", output, *more]
    )
    arguments.seed = seed
    use_roms()
    return generate_multiworld(*Generate.main(arguments))


def try_again(seed: int, attempt: int) -> None:
    """Starts over as a new program, as games keep things from the last attempt."""
    for name in os.listdir(OUTPUT):
        path = os.path.join(OUTPUT, name)
        shutil.rmtree(path) if os.path.isdir(path) else os.remove(path)
    print(f"\nTrying again ({attempt} of {ATTEMPTS})\n", flush=True)
    os.execv(sys.executable, [sys.executable, __file__, "generate", str(seed), str(attempt)])


def use_worlds_of_players() -> None:
    texts = []
    for name in os.listdir(PLAYERS):
        with open(os.path.join(PLAYERS, name), encoding="utf-8") as file:
            texts.append(file.read())
    use_worlds_for("\n".join(texts), read_catalog(CATALOG))


def generate() -> dict:
    seed = int(sys.argv[2])
    attempt = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    started = time.monotonic()
    use_worlds_of_players()
    Utils.init_logging("Generate", loglevel="info")
    try:
        make_game(PLAYERS, OUTPUT, seed)
    except Exception as error:
        logging.error("Generation failed", exc_info=error)
        logging.shutdown()
        if attempt < ATTEMPTS and time.monotonic() - started < ATTEMPT_SECONDS:
            try_again(seed + 1, attempt + 1)
        raise Refused(causes(error)) from error
    games = [name for name in os.listdir(OUTPUT) if name.endswith(".zip")]
    if len(games) != 1:
        raise Refused("Archipelago didn't make a game.")
    return {"file": games[0], "seed": str(seed)}


def reach() -> dict:
    from reach import find_reachable

    use_worlds_of_players()
    Utils.init_logging("Generate", loglevel="warning")
    with tempfile.TemporaryDirectory() as folder:
        multiworld = make_game(PLAYERS, folder, int(sys.argv[2]), "--skip_output")
    return {"reachable": find_reachable(multiworld, "/game/game.zip", "/save/game.apsave")}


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


def try_games(templates: dict[str, str]) -> dict[str, str | None]:
    """Finds out which games can be made. Returns the problems of the others."""
    # The worlds are loaded once, and each copy of this process has them.
    context = multiprocessing.get_context("fork")
    waiting = list(templates)
    running: dict[str, tuple] = {}
    problems: dict[str, str | None] = {}
    attempts: dict[str, int] = {}
    while waiting or running:
        while waiting and len(running) < min(os.cpu_count() or 1, 6):
            name = waiting.pop(0)
            result = context.SimpleQueue()
            process = context.Process(target=try_game, args=(templates[name], result))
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
                attempts[name] = attempts.get(name, 0) + 1
                if problems[name] is not None and attempts[name] < ATTEMPTS:
                    # It can be bad luck, which must not hide the game for good.
                    waiting.append(name)
            else:
                continue
            del running[name]
        time.sleep(0.05)
    return problems


def write_template(name: str, world, target: str) -> None:
    import Options
    from worlds import AutoWorldRegister

    everything = AutoWorldRegister.world_types
    try:
        # It makes them for all games, and stops at the first that fails.
        AutoWorldRegister.world_types = {name: world}
        with tempfile.TemporaryDirectory() as folder:
            Options.generate_yaml_templates(folder)
            (file,) = [file for file in os.listdir(folder) if file.endswith(".yaml")]
            with open(os.path.join(folder, file), encoding="utf-8-sig") as source:
                text = source.read()
    finally:
        AutoWorldRegister.world_types = everything
    with open(target, "w", encoding="utf-8") as file:
        file.write(text)


def ordered(keys) -> list[str]:
    return [str(key) for key in (keys if isinstance(keys, (list, tuple)) else sorted(keys))]


def plain_value(option, value):
    """A value of an option as it is written in YAML."""
    import Options

    if value == "random":
        return value
    parsed = option.from_any(value)
    if issubclass(option, Options.Toggle):
        return bool(parsed.value)
    if issubclass(option, Options.Choice):
        return parsed.value if isinstance(parsed.value, str) else parsed.current_key
    if issubclass(option, (Options.OptionSet, Options.OptionList)):
        return ordered(parsed.value)
    if issubclass(option, Options.OptionDict):
        return dict(parsed.value)
    if issubclass(option, Options.FreeText):
        return str(parsed.value)
    return parsed.value


def describe_kind(option) -> dict:
    """How an option is filled in."""
    import Options

    if issubclass(option, Options.Toggle):
        return {"type": "toggle"}
    if issubclass(option, Options.Choice):
        return {
            "type": "choice",
            "choices": [
                {"value": key, "label": str(option.get_option_name(number))}
                for number, key in option.name_lookup.items()
                if key != "random"
            ],
            "allowsText": issubclass(option, Options.TextChoice),
        }
    if issubclass(option, Options.Range):
        names = getattr(option, "special_range_names", {})
        return {
            "type": "range",
            "min": option.range_start,
            "max": option.range_end,
            "names": [{"name": name, "number": names[name]} for name in names],
        }
    if issubclass(option, Options.FreeText):
        return {"type": "text"}
    is_counter = issubclass(option, Options.OptionCounter)
    if is_counter or issubclass(option, (Options.OptionSet, Options.OptionList)):
        if option.valid_keys:
            keys = ordered(option.valid_keys)
        elif option.verify_item_name:
            keys = "items"
        elif option.verify_location_name:
            keys = "locations"
        else:
            keys = None
        # The entries of these are more than a name.
        if not is_counter and issubclass(option, Options.OptionList) and keys is None:
            return {"type": "other"}
        if is_counter:
            return {
                "type": "counter",
                "keys": keys,
                "min": option.min,
                "max": option.max,
            }
        return {"type": "set", "keys": keys}
    return {"type": "other"}


def describe_options(world) -> dict:
    """What the website needs to make a form of a game's options."""
    from inspect import cleandoc

    import Options

    groups = []
    collapsed = {group.name for group in world.web.option_groups if group.start_collapsed}
    for group, options in Options.get_option_groups(
        world, Options.Visibility.simple_ui
    ).items():
        described = []
        for key, option in options.items():
            kind = describe_kind(option)
            if kind["type"] != "other":
                try:
                    kind["default"] = plain_value(option, option.default)
                except Exception:
                    kind = {"type": "other"}
            described.append(
                {
                    "key": key,
                    "name": str(getattr(option, "display_name", key)),
                    "description": cleandoc(option.__doc__ or ""),
                    **kind,
                }
            )
        if described:
            groups.append(
                {
                    "name": group,
                    "isCollapsed": group in collapsed,
                    "options": described,
                }
            )

    presets = []
    for name, values in world.web.options_presets.items():
        try:
            options = {
                key: plain_value(world.options_dataclass.type_hints[key], value)
                for key, value in values.items()
            }
        except Exception:
            continue
        presets.append({"name": name, "values": options})
    return {
        "groups": groups,
        "presets": presets,
        "items": sorted(world.item_name_groups.keys() - {"Everything"})
        + sorted(world.item_names),
        "locations": sorted(world.location_name_groups.keys() - {"Everywhere"})
        + sorted(world.location_names),
    }


def list_games(target: str, earlier: list[str], added: list[str], changed) -> dict:
    """Writes the list of games, and the settings of each.

    What didn't change comes from an earlier list, the first that has it.
    """
    from worlds import AutoWorldRegister, failed_world_loads

    known = [
        (folder, {game["name"]: game for game in read_catalog(folder)["games"]})
        for folder in earlier
    ]
    games: dict[str, dict] = {}
    to_try: dict[str, str] = {}
    failures: dict[str, str] = {}
    roms: dict[str, dict] = {}
    loaded = set()
    worlds = sorted(
        AutoWorldRegister.world_types.items(), key=lambda pair: pair[0].casefold()
    )
    for name, world in worlds:
        module = world.__module__.split(".")[1]
        is_added = module in added
        loaded.add(module)
        needed = rom_settings(world)
        present = [rom for rom in needed if os.path.exists(os.path.join(ROMS, rom))]
        if world.hidden:
            continue
        for rom, (_, _, value) in needed.items():
            roms.setdefault(
                rom,
                {
                    "id": rom,
                    "name": str(value.description or value.copy_to),
                    "fileName": str(value.copy_to),
                    "games": [],
                    "isPresent": rom in present,
                },
            )["games"].append(name)

        file = f"added-{module}-{len(games)}" if is_added else f"own-{len(games)}"
        # Without a ROM, Archipelago's own games are as when the image was built.
        is_same = (not is_added and not present) or (
            changed is not None and not {module, *needed} & set(changed)
        )
        source = next(
            (
                (folder, by_name[name])
                for folder, by_name in known
                if name in by_name and is_same
                # The first list knows nothing about ROMs.
                and (not present or folder != OWN_CATALOG)
            ),
            None,
        )
        if not is_added and not present and source:
            source = next((f, g[name]) for f, g in known if f == OWN_CATALOG)
        if source:
            folder, game = source
            for end in ("yaml", "json"):
                shutil.copy(
                    os.path.join(folder, f"{game['file']}.{end}"),
                    os.path.join(target, f"{file}.{end}"),
                )
            games[name] = {**game, "file": file}
        else:
            path = os.path.join(target, file)
            try:
                write_template(name, world, f"{path}.yaml")
                form = json.dumps(describe_options(world))
                with open(f"{path}.json", "w", encoding="utf-8") as output:
                    output.write(form)
            except Exception as error:
                failures[module] = f"The options of {name} can't be read: {causes(error)}"
                continue
            games[name] = {"name": name, "file": file, "module": module if is_added else None}
            to_try[name] = f"{path}.yaml"
        version = getattr(world, "world_version", None)
        games[name]["version"] = (
            version.as_simple_string() if version and any(version) else None
        )
        games[name]["missingRoms"] = [rom for rom in needed if rom not in present]

    for name, problem in try_games(to_try).items():
        games[name]["isAvailable"] = problem is None
        games[name]["problem"] = problem and problem[-1000:]
        print(f"{'no ' if problem else 'yes'} {name} {(problem or '')[:200]!r}")

    for module in added:
        if module not in loaded:
            reasons = [
                reason
                for reason in (failed_world_loads.get(module), *failed_world_loads.values())
                if reason and module in reason
            ]
            failures[module] = (
                reasons[0].strip().split("\n")[-1]
                if reasons
                else "Archipelago already has this game, or it is made for another version."
            )
    result = {
        "games": list(games.values()),
        "roms": list(roms.values()),
        "failures": failures,
    }
    with open(os.path.join(target, "games.json"), "w", encoding="utf-8") as output:
        json.dump(result, output)
    return result


def try_all() -> dict:
    from worlds import failed_world_loads

    if failed_world_loads:
        raise RuntimeError(f"These games don't load: {list(failed_world_loads)}")
    os.makedirs(OWN_CATALOG)
    games = list_games(OWN_CATALOG, [], [], None)["games"]
    available = sum(game["isAvailable"] for game in games)
    if available < 30:
        raise RuntimeError(f"Only {available} games work, so something is wrong.")
    return {"available": available, "of": len(games)}


def catalog() -> dict:
    changed = json.loads(sys.argv[2])
    added = use_worlds()
    earlier = [
        folder
        for folder in (PREVIOUS_CATALOG, OWN_CATALOG)
        if os.path.exists(os.path.join(folder, "games.json"))
    ]
    return {"failures": list_games(CATALOG, earlier, added, changed)["failures"]}


def inspect() -> dict:
    """Only reads it, as nobody approved to run it yet."""
    from analyze import analyze

    try:
        with zipfile.ZipFile(UPLOAD) as file:
            names = file.namelist()
            if len(names) > 20_000 or sum(i.file_size for i in file.infolist()) > 2**30:
                raise Refused("This file is too large.")
            # Python could use another one than the one that is read here.
            if len(names) != len(set(names)):
                raise Refused("This file has two files with the same name in it.")
            folders = {name.split("/")[0] for name in names if "/" in name}
            modules = [
                folder
                for folder in folders
                if {f"{folder}/__init__.py", f"{folder}/__init__.pyc"} & set(names)
            ]
            if len(modules) != 1 or not re.fullmatch(r"[a-z]\w{0,60}", modules[0]):
                raise Refused("This isn't an .apworld file, with one game in it.")
            (module,) = modules
            manifest = {}
            path = f"{module}/archipelago.json"
            if path in names and file.getinfo(path).file_size < 100_000:
                manifest = json.loads(file.read(path).decode("utf-8-sig"))
            needs = []
            path = f"{module}/requirements.txt"
            if path in names and file.getinfo(path).file_size < 100_000:
                lines = file.read(path).decode("utf-8-sig").splitlines()
                needs = [
                    line.strip()[:200]
                    for line in lines
                    if line.strip() and not line.strip().startswith(("#", "-"))
                ]
    except (zipfile.BadZipFile, ValueError, NotImplementedError, RuntimeError):
        raise Refused("This isn't an .apworld file, or it is damaged.") from None
    if os.path.isdir(os.path.join(os.path.dirname(OWN_CATALOG), "worlds", module)):
        raise Refused(
            f'Archipelago itself already has "{module}". Its own games can\'t be replaced.'
        )

    def text(key: str) -> str | None:
        value = manifest.get(key) if isinstance(manifest, dict) else None
        return value[:200] if isinstance(value, str) else None

    game = text("game")
    if game and any(one["name"] == game for one in read_catalog(OWN_CATALOG)["games"]):
        raise Refused(f"Archipelago itself already has {game}.")
    return {
        "module": module,
        "game": game,
        "version": text("world_version"),
        "requirements": needs[:50],
        "size": os.path.getsize(UPLOAD),
        "report": analyze(UPLOAD),
    }


def identify() -> dict:
    from pathlib import PurePath

    use_worlds()
    from worlds import AutoWorldRegister

    name = PurePath(sys.argv[2]).name.casefold()
    found = {}
    for world in AutoWorldRegister.world_types.values():
        for rom, (_, _, value) in rom_settings(world).items():
            # Without checksums, only its name tells.
            if not value.md5s and value.copy_to.casefold() != name:
                continue
            try:
                type(value).validate(UPLOAD)
            except Exception:
                continue
            found[rom] = str(value.description or value.copy_to)
    if not found:
        raise Refused(
            "No game here needs this file. It has to be the exact version that the "
            "game asks for, and not in a zip."
        )
    return {"roms": [{"id": rom, "name": found[rom]} for rom in found]}


ACTIONS = {
    "check": check,
    "generate": generate,
    "reach": reach,
    "catalog": catalog,
    "inspect": inspect,
    "identify": identify,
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
