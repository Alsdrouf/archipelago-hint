"""Finds out what each player can reach now, with the game's own rules.

A game's rules are code, and can't be kept with the game. So the game is made again
with the same seed, which has the same rules, and gets the items that were found.
"""

import os
import zipfile
import zlib

import Utils

TEAM = 0


def read_multidata(game: str) -> dict:
    with zipfile.ZipFile(game) as file:
        name = next(n for n in file.namelist() if n.endswith(".archipelago"))
        # The first byte is the version of the format.
        return Utils.restricted_loads(zlib.decompress(file.read(name)[1:]))


def read_save(save: str) -> dict:
    if not os.path.exists(save):
        return {}
    with open(save, "rb") as file:
        return Utils.restricted_loads(zlib.decompress(file.read()))


def find_reachable(multiworld, game: str, save_file: str) -> dict[str, list[int]]:
    """The locations that are left and can be reached, by slot. Empty when
    the game didn't become the same again, as when one of its worlds was updated since."""
    from BaseClasses import CollectionState

    real = read_multidata(game)["locations"]
    save = read_save(save_file)
    checked = {slot: ids for (_, slot), ids in save.get("location_checks", {}).items()}

    ours: dict[int, dict] = {slot: {} for slot in multiworld.player_ids}
    events = []
    for location in multiworld.get_locations():
        if location.item is None or location.player not in ours:
            continue
        if type(location.address) is int and location.item.code is not None:
            ours[location.player][location.address] = location
        else:
            events.append(location)
    for slot, locations in ours.items():
        made = {
            address: (location.item.code, location.item.player)
            for address, location in locations.items()
        }
        if made != {address: tuple(entry[:2]) for address, entry in real[slot].items()}:
            print(f"The world of player {slot} became another one.")
            return {}

    # It starts with what everyone had from the beginning.
    state = CollectionState(multiworld)
    for slot, locations in ours.items():
        for address in checked.get(slot, ()):
            if address in locations:
                location = locations[address]
                state.collect(location.item, prevent_sweep=True, location=location)
    # What the admin gave. It isn't from any location.
    for (_, slot, is_everything), items in save.get("received_items", {}).items():
        if not is_everything or slot not in ours:
            continue
        world = multiworld.worlds[slot]
        for item in items:
            if item.location == -1 and item.item in world.item_id_to_name:
                name = world.item_id_to_name[item.item]
                state.collect(world.create_item(name), prevent_sweep=True)
    state.sweep_for_advancements(locations=events)

    return {
        str(slot): sorted(
            address
            for address, location in locations.items()
            if address not in checked.get(slot, ()) and location.can_reach(state)
        )
        for slot, locations in ours.items()
    }
