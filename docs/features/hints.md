# Hints and checks

## Search

Hints, checks, items, the history and the logs all have the same kind of search. Type a name,
or filters joined with `and`, `or`, `not` and brackets. It suggests them as you type:

```
(status: open and inTheWorldOf: me) or (status: blocked and itemFor: me)
```

- `me` stands for you. Your own name works too.
- Put names with spaces in quotes.
- Click a filter to change its value.
- **"Save filter"** keeps a search as a button, in your browser only.

## Hints

The page starts with the hints that you can do now. Clear the search to see all that aren't
found yet.

| Filter                             | Values                                     |
| ---------------------------------- | ------------------------------------------ |
| `status`                           | `open`, `blocked`, `found` or `any`        |
| `itemFor`                          | Who gets the item                          |
| `inTheWorldOf`                     | Who has to find it                         |
| `isBlocking`                       | `true` when others wait for it, or `false` |
| `priority`                         | Who marked it                              |
| `item`, `location`, `game`, `type` | What it is about                           |

**Priorities:** star a hint, and everyone who uses this website in the room sees it.

## What blocks what

Click a hint for a small map of what it needs and unlocks. The "Map" view shows all of them.

- Drag from the dot of a card to another card to link them, for everyone.
- Drop it on an empty spot to pick a hint, or to ask the server for a new one. Servers only
  answer for your own items and locations.
- Move the cards as you like. Only your browser remembers that.
- The small map also has what was already found and unlocked. You can turn that off there.

Archipelago servers don't share the rules of games, so links are drawn by hand. The map can
also guess at possible ones. For **Balatro**, the website knows the rules: "Nebula Deck Ante 2
Orange Stake" is blocked until "Nebula Deck Orange Stake" is found, and in your own world
until you have the deck and the stake.

## Checks

Every location in your world, whether it is done, and the item there if it was hinted. Click
one to open its hint, or to ask for one.

It has two more filters, `isHinted` and `isReachable`, and its `status` is `left`, `blocked`
or `done`.

In [rooms hosted here](hosting.md) you can also:

- look at the checks of any player
- search for `isReachable: true`, to see what can be done right now by the game's own rules

The website makes the game again in the background to find out what can be reached, so it is
up to a minute behind. It isn't known for uploaded games, or once an update of a game or of
Archipelago makes it come out differently.
