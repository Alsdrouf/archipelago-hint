"""Runs an Archipelago world's own rules, to tell which locations are reachable.

Rebuilds the player's world from the room's slot data, as Universal Tracker
does for worlds that set "ut_can_gen_without_yaml".
"""

import inspect
import json
import sys
import types
from argparse import Namespace
from collections import Counter

PLAYER = 1
STEPS = (
    "generate_early",
    "create_regions",
    "create_items",
    "set_rules",
    "connect_entrances",
    "generate_basic",
)


class NotSupported(Exception):
    """The world can't be rebuilt from the room alone."""


def _stub(name: str) -> None:
    """For libraries that Archipelago imports but the rules don't use."""
    module = types.ModuleType(name)
    module.__getattr__ = lambda attribute: _missing(name, attribute)  # type: ignore[method-assign]
    sys.modules[name] = module


def _missing(name: str, attribute: str) -> object:
    if attribute.startswith("__"):
        raise AttributeError(attribute)
    return type(attribute, (), {})


multiworld = None
world_class = None


def load(game: str) -> None:
    """Imports the world, which is already in the custom_worlds folder."""
    global world_class
    for name in ("Launcher", "bsdiff4", "jellyfish", "websockets", "certifi"):
        _stub(name)
    fast_json = types.ModuleType("orjson")
    fast_json.loads = json.loads
    fast_json.dumps = lambda value, *_, **__: json.dumps(value).encode()
    sys.modules["orjson"] = fast_json
    import worlds
    from worlds.AutoWorld import AutoWorldRegister

    world_class = AutoWorldRegister.world_types.get(game)
    if world_class is None:
        for reason in worlds.failed_world_loads.values():
            print(reason)
        raise NotSupported(
            "Its Python code didn't load here."
            if worlds.failed_world_loads
            else f"The file has no world for {game}."
        )
    if getattr(world_class, "disable_ut", False):
        raise NotSupported("The world's author has turned off tracking for it.")
    if not getattr(world_class, "ut_can_gen_without_yaml", False):
        raise NotSupported("This world needs the player's YAML file to know its rules.")


def _build(game: str, name: str, passthrough: object) -> object:
    from BaseClasses import CollectionState, MultiWorld
    from worlds.AutoWorld import call_all
    from worlds.generic.Rules import exclusion_rules

    args = Namespace(
        multi=1, game={PLAYER: game}, name={PLAYER: name}, race=False, outputname=None
    )
    for key, option in world_class.options_dataclass.type_hints.items():
        setattr(args, key, {PLAYER: option.from_any(option.default)})

    built = MultiWorld(1)
    built.generation_is_fake = True
    built.re_gen_passthrough = {game: passthrough}
    built.enforce_deferred_connections = "off"
    built.set_seed(1, False, None)
    built.game = args.game.copy()
    built.player_name = args.name.copy()
    built.set_options(args)
    built.state = CollectionState(built)
    for step in STEPS:
        call_all(built, step)
        if step == "set_rules":
            world = built.worlds[PLAYER]
            exclusion_rules(built, PLAYER, world.options.exclude_locations.value)
    # The room sends starting items itself; events stay.
    built.precollected_items = {
        player: [item for item in items if item.code is None]
        for player, items in built.precollected_items.items()
    }
    return built


def connect(game: str, name: str, slot_data_json: str) -> None:
    """Rebuilds the player's world from the room's slot data."""
    global multiworld
    slot_data = json.loads(slot_data_json)
    hook = inspect.getattr_static(world_class, "interpret_slot_data", None)
    if isinstance(hook, (staticmethod, classmethod)):
        multiworld = _build(
            game, name, world_class.interpret_slot_data(slot_data) or slot_data
        )
        return
    multiworld = _build(game, name, slot_data)
    if hook is not None:
        changed = multiworld.worlds[PLAYER].interpret_slot_data(slot_data)
        if changed:
            multiworld = _build(game, name, changed)


def reachable(items_json: str) -> str:
    """What can be reached with these items: [id, flags, location or 0].

    Locations are given by id. Entrances are given by the name that the map has
    for them: [level, region behind it], where level 0 is not reachable, 1 is
    reachable and 2 is only with glitches.
    """
    from BaseClasses import CollectionState, ItemClassification

    world = multiworld.worlds[PLAYER]
    state = CollectionState(multiworld)
    for item_id, flags, location_id in json.loads(items_json):
        name = world.item_id_to_name.get(item_id)
        if name is None:
            continue
        item = multiworld.create_item(name, PLAYER)
        location = world.location_id_to_name.get(location_id)
        if location in multiworld.regions.location_cache[PLAYER]:
            item.location = multiworld.get_location(location, PLAYER)
        item.classification |= ItemClassification(flags)
        state.collect(item, True)
    state.sweep_for_advancements(
        [spot for spot in multiworld.get_locations(PLAYER) if not spot.address]
    )
    glitch = getattr(world, "glitches_item_name", "")
    normal = _ids(state)
    glitched: list[int] = []
    entrances = _entrances(state)
    if glitch:
        state.collect(multiworld.create_item(glitch, PLAYER), True)
        state.sweep_for_advancements(
            [spot for spot in multiworld.get_locations(PLAYER) if not spot.address]
        )
        known = set(normal)
        glitched = [spot for spot in _ids(state) if spot not in known]
        for name, (level, _) in _entrances(state).items():
            if level and not entrances[name][0]:
                entrances[name][0] = 2
    return json.dumps(
        {
            "normal": normal,
            "glitched": glitched,
            "entrances": entrances,
            "canGlitch": bool(glitch),
            "map": _first_map(world),
        }
    )


def _map_settings(world: object) -> dict:
    settings = getattr(world, "tracker_world", None)
    return settings if isinstance(settings, dict) else {}


def _entrances(state: object) -> dict[str, list]:
    settings = _map_settings(multiworld.worlds[PLAYER])
    # Maps can have their own names for entrances.
    own_names: dict[str, list[str]] = {}
    for name, entrance in (settings.get("poptracker_entrance_mapping") or {}).items():
        own_names.setdefault(entrance, []).append(name)
    found = {}
    for entrance in multiworld.get_entrances(PLAYER):
        region = entrance.connected_region
        for name in (entrance.name, *own_names.get(entrance.name, ())):
            found[name] = [int(entrance.can_reach(state)), region.name if region else ""]
    return found


def _first_map(world: object) -> int:
    """The map the world opens at first, such as the one with the player's start."""
    choose = _map_settings(world).get("map_page_index")
    try:
        return int(choose("")) if callable(choose) else -1
    except Exception:
        return -1


def attempt(name: str, *args: str) -> str:
    """Calls a function above. Errors come back as text: [result, error, details]."""
    import traceback

    try:
        return json.dumps([globals()[name](*args) or "", "", ""])
    except NotSupported as error:
        return json.dumps(["", str(error), ""])
    except BaseException:
        return json.dumps(["", "Its rules stopped with an error.", traceback.format_exc()])


def _ids(state: object) -> list[int]:
    return [
        spot.address
        for spot in multiworld.get_reachable_locations(state, PLAYER)
        if isinstance(spot.address, int)
    ]
