# Host a game

> This needs the full stack. See
> [Website only, or full stack?](../installation.md#website-only-or-full-stack)

The website can host one game at a time, on the "Room" page. Players don't need an account.
The admin manages the room. See [The admin](admin.md) for signing in.

## Start a game

The admin chooses "Start a new game", and then either:

- **Open a lobby:** players add their settings on the website, and the admin makes the game.
- **Upload a game:** the `AP_….zip` that Archipelago generated, up to version 0.6.8.

If there is a game already, the website asks whether to keep or delete it. Kept games are
listed on the same page. They can be opened again later, and go on where they were. Click
one for its players, progress, files and logs.

## The lobby

1. Each player chooses a game, and fills in its settings in a form that explains every
   option. They can also bring or edit a YAML file, such as by dropping it on the page. The
   website says right away when it doesn't have a game in it, and checks the rest when it is
   saved.
2. They mark their settings as ready.
3. The admin makes the game, and the room opens. The admin can also go on without waiting,
   after a warning that names who isn't ready.

- The browser remembers which settings are yours. Only it and the admin can change them.
  After you clear its cookies, only the admin can.
- The admin chooses how many games one player can add, and can add any number, up to 100 in
  the room.
- When Archipelago can't place all items, the website tries again up to two times.
- **"Back to the lobby"** keeps the players and their settings, for when someone wants to
  change theirs after all. The admin then makes the game again.

The options can be searched by name, or with filters like those of the hints:

| Filter      | Finds options                     | Example                        |
| ----------- | --------------------------------- | ------------------------------ |
| `category:` | In a group                        | `category: "Game Options"`     |
| `type:`     | Of a kind                         | `type: number`, `type: list`   |
| `value:`    | Set to this, or with it in a list | `value: true`, `value: random` |

`isChanged: true` finds what differs from the defaults, as does the switch "Only what was
changed". `value: none` finds empty lists. Filters can be combined, such as
`type: list and not value: none`.

## Play

The page has the address for everyone's games, their files, and a button that opens the
[hints](hints.md) as one of the players. Everyone can view and download the settings of
their own games.

When nobody is connected for two hours, the room goes to sleep. It wakes up when someone
connects. When the admin stopped it, only the admin can start it.

### Share the link

Discord and other chats show a card under a link to the website. For the "Room" page, it has
the room's name, whether it is open, and the number of players and games, but no player
names. With a room password, it only says that one is needed.

Discord keeps a card for a while, so an older message doesn't follow the game.

## Passwords

**For the room:** one password that everyone uses, which the admin sets in the settings, in the
lobby or later.

- Visitors have to enter it before the "Room" page shows them anything, and then again in
  their game. The website doesn't even send the room's name before that.
- The browser remembers that it was entered. When the admin changes it, everyone has to enter
  the new one.
- Only the admin can look it up on the page, and gives it to the players.
- Programs that connect to the room's address still learn which games are in it before they
  log in, as Archipelago needs that.

**For each player:** normally, anyone who knows the address can connect as any player. To
prevent that, the admin can turn on "Players can set their own password", when starting the
game or later in the settings. It is off by default.

1. The player chooses a password while filling in their game's settings in the lobby. They can
   also set or change it under their name in the list of players, in the lobby and once the
   game is made, in the browser that added their settings.
2. They enter it in their game where it asks for the password, in place of the room's.

- From another browser, such as on another device, "Change password" asks for the current one.
  Whoever has forgotten it can ask the admin.
- Every program that connects as this player needs it, such as trackers.
- Players without one connect as before.
- The admin can set, change or remove everyone's, such as when it is forgotten or for an
  uploaded game. This also works while the option is off, and then only the passwords from the
  admin count.
- Games that are connected at that moment stay connected.
- The website only keeps a hash of it.
- "Back to the lobby" keeps it.
- This isn't a part of Archipelago itself, so it only works in rooms hosted here. If a game
  never asks for a password, look for one in its connection settings.

## Manage the room

The admin finds on the page:

- start, stop and restart
- the server's console, which completes commands and names. Click a player, item or check in it
  for more, like in the [server feed](room.md). The window with what a hint needs and unlocks
  works without joining as a player, and players don't see that the admin looks
- "Manage" next to each player: release, collect, give an item, tell where an item is, or
  give a free hint
- the settings: name, passwords, hint cost, and the rules for release, collect and remaining
- free hints for everyone after some time of play, and a hint for whoever is stuck
- the spoiler log
- the logs of the room, with the commands that players typed

### Discord

Tells a channel when someone reaches their goal, gets a hint or finds something important. It
needs the address of a webhook, which only the server keeps.

### Backups

The website saves the progress every hour while people play, and when the room stops. The
admin can also save it at any time, and go back to any of them.

## More games

Most of Archipelago's official games work right away. Others are on the "Games" page.

**Added games** come from `.apworld` files. Anyone can send one or drop it on the page, and it
waits until the admin approves it. Until then nothing in it runs. Once approved, players can
download it, as they need it to play. A file with the same name replaces the older version.
Python packages that it asks for aren't installed, and Archipelago's own games can't be
replaced.

**ROMs:** some games need their original file. Only the admin can add them, also by dropping
them on the page, and download them again. The website finds out which game they belong to. It
doesn't come with any ROM.

> An `.apworld` is a program, and players run it on their own computers too. The website
> reads its code without running it, and lists what it could do, such as starting programs,
> using the network or changing files, with the lines where it does. Many good games do some
> of this, and bad code can hide from it. Only approve files from a source that you trust.
> On the server, they only run in a container without a network.
