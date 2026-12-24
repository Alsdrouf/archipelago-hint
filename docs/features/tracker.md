# Tracker

The "Tracker" tab shows a map of your game, and follows your items and checks from the room.
Open one of these in it, or drop it on the tab:

- a [PopTracker](https://github.com/black-sliver/PopTracker) pack, as a zip
- an `.apworld` with a
  [Universal Tracker](https://github.com/FarisTheAncient/Archipelago/tree/tracker/worlds/tracker)
  map, for games without a pack

It is kept in your browser, one per game, and never uploaded.

> Packs and worlds are programs. They run apart from the page, and can't reach the
> connection or your password. Still, only open those that you trust.

## Colors

| Color                | Meaning                            |
| -------------------- | ---------------------------------- |
| Green                | Can be reached                     |
| Half green, half red | Partly                             |
| Yellow               | Only with a trick (sequence break) |
| Blue                 | Can be looked at                   |
| Red                  | Can't be reached                   |
| Grey                 | Done                               |

The legend only lists what the open map can show.

A **star** marks a location with a hint that isn't found yet:

|               | Can be reached | Can't be reached yet |
| ------------- | -------------- | -------------------- |
| Hint          | White          | Black                |
| Priority hint | Yellow         | Purple               |

## Use it

- **Locations:** point at one for its details, and click to keep them open. "Details on
  hover" turns the first off.
- **Items:** click to go forward and right click to go back, for what the room doesn't track.

## What works

**PopTracker packs** work when they list their locations in `LOCATION_MAPPING`, as most do.
Not supported yet: game memory and UAT tracking (the room does that here), pinned locations,
marking checks by hand, and sending checks for manual games.

**Worlds** show what can be reached by their own rules, if Universal Tracker can follow them
without the player's YAML file (`ut_can_gen_without_yaml`). For the others, checks are only
blue (not done) or grey (done).

- Many keep the pictures of the map in a separate zip. Add it when the tab asks, or drop both
  together. Without it, the background is empty.
- Diamonds are entrances: grey when you can reach them and it is known where they lead, green
  when it isn't known, and red when any can't be reached.
- Not supported: events, and maps that switch by themselves.
