# Follow a room

Works with any Archipelago room, on archipelago.gg or anywhere else.

## Connect

Enter the server, the port and your slot name, and a password if there is one. The room's
page on archipelago.gg shows its port. Servers that people host themselves often use 38281.

- **It remembers the last room** in your browser and logs in by itself, unless you untick
  "Remember me and log in automatically". The password is stored there unencrypted.
- **If logging in fails, or once you disconnect,** the password is erased, and it stops
  trying until you connect again.
- **A refresh or a bookmark** brings back the open tab, the searches and the views, as they
  are part of the page's address. Room details never are.

The browser connects straight to the Archipelago server, first with `wss://`, then with
`ws://`. When the website itself uses HTTPS, browsers only allow `wss://`.

## Install it as an app

The website can have its own icon and window, like a program:

- **Chrome and Edge:** open the settings at the top right and choose "Install as an app", or
  use the icon in the address bar.
- **Firefox on Windows:** use the web app icon in the address bar.
- **iPhone and iPad:** share the page in Safari and choose "Add to Home Screen".
- **Safari on a Mac:** choose "Add to Dock" in the File menu.

It is the same website, so it is always up to date, and it needs a connection to work.
Browsers only offer it over HTTPS, or on `localhost`.

## On a phone

There isn't enough space for the whole room at once, so a floating bar at the bottom switches
between the players, the feed, the hints and the checks. Items, history and the tracker are
under "More". Tables become cards, and windows open from the bottom.

## Players

The list shows who is offline, online, ready, playing or finished, and how far they are.
Your own progress is always there. For the others, "Update %" sends `!status`, which the
whole room sees in the chat. Their checks are then counted live, for everyone who uses this
website.

## Server feed

The feed shows what happens, and can be limited to items, hints or chat. The box under it
sends chat and commands such as `!hint`, and completes commands, items and locations.

What it mentions can be clicked:

| Click on                            | Opens                                             |
| ----------------------------------- | ------------------------------------------------- |
| An item or a check                  | Its details, with what it needs and unlocks       |
| A hint                              | The hint                                          |
| A check in the answer to `!missing` | The window to ask for a hint about it             |
| A player                            | Their files, in the rooms that this website hosts |

## Items

Everything that you received, newest first or added up. Clicking an item in the history
opens the same window as a hint. Search it with `type`, `from`, `item` and `location`.

## More in rooms hosted here

Rooms that this website hosts share more than other servers do:

- **Goals:** what everyone has to do to win. Players can also ask with `!goal`, or
  `!goal Alice` for one player, and the admin with `/goal` in the console.
- **Exact progress** as it happens, with everyone's last check and play time.
- **Everyone's checks**, and which of them can be reached now.
- **History:** everything that was found, and the results, such as who reached their goal
  first, who found the most for others, and the progress over time.
- **Files:** click a player's name for the files they play with, and the `.apworld` if their
  game needs one. For your own games it also shows their settings.

Good to know:

- Goals come from the spoiler log, so a game that was made without one doesn't tell them.
- Play time only counts while a game is connected, not tools like this one.

See [Host a game](hosting.md) to make such a room.

## Look

The round button at the top right has the switch for dark mode, the color of buttons and
links, boxes that look like glass, and the background. Your browser remembers what you
choose. The backgrounds are:

| Background    | What it does                     | With "Interactive"              |
| ------------- | -------------------------------- | ------------------------------- |
| Lines         | Stay still. The one at first     | Avoid the mouse, and make waves |
| Rain          | Falls                            | Click or tap a drop to pop it   |
| Linked points | Drift around, with lines between | Link to the mouse too           |

"Interactive" is off at first. All backgrounds take the color chosen under their pictures.
Until you choose one, the lines are gray, and rain and linked points have the color of the
buttons. When your computer or phone is set to show less motion, you only see the lines, and
they stay still.
