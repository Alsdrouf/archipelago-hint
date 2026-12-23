# Archipelago Web UI

A [Next.js](https://nextjs.org) app that connects to an [Archipelago](https://archipelago.gg)
room. It runs with Docker Compose and uses [Mantine](https://mantine.dev) components.

![The hints of a room, with its players and a live server feed](docs/images/hints.webp)

- **Follow a room:** its players, their progress, and a live feed with chat and commands
- **Work through the hints:** search them, mark priorities, and see what blocks what
- **See what is left:** checks and items, and a tracker with maps from PopTracker packs
- **Host games:** players set up their game in the browser, and the admin makes and runs it

|                                                                                                                     |                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| ![A map with arrows between hints that depend on each other](docs/images/map.webp)<br>**What each hint unlocks**    | ![A list of checks, with those that can be reached now](docs/images/checks.webp)<br>**Checks, and which can be reached now** |
| ![A graph of the progress of four players over time](docs/images/results.webp)<br>**Everyone's progress over time** | ![The room page with its players and the server's console](docs/images/room.webp)<br>**Running a room, with its console**    |
| ![A lobby in which two of four players are ready](docs/images/lobby.webp)<br>**The lobby, before a game is made**   | ![A form with the settings of a game](docs/images/settings.webp)<br>**Game settings as a form, or as YAML**                  |

The names and the room in these pictures are made up.

## Connect to a room

Enter the server, port, slot name and, if the room has one, the password. The
server defaults to `archipelago.gg`. Rooms there each get their own port, which
is shown on the room page; 38281 is the default for self-hosted servers.

The details of the last room are remembered in your browser, unless you untick
"Remember me and log in automatically". The password is stored there unencrypted.
Opening the page then logs in by itself. If that fails, or once you disconnect, the
password is erased and it stops trying until you connect again.
The names of the games' items and locations are kept in the browser too, so that only new
or changed ones are downloaded.

Logging in happens on `/login`, where `/` leads too. The hints, checks, items and
tracker each have their own page, and opening one without a connection goes to the
login first, then back to it.

Once connected, the page shows the room, its players with their status (offline,
online, ready, playing or finished) and a live server feed that
can be filtered by items, hints and chat. Your own progress is always shown next
to your game. For the others, "Update %" sends `!status`, which the whole room sees
in chat; their checks are then counted live and shared with everyone using this app. The box under the feed sends chat and
server commands such as `!hint`, and completes commands, items and locations.

In a room that this website hosts, the page also shows what everyone has to do to win.
Players can ask for it in any client with `!goal`, or `!goal Alice` for one player, and the
admin with `/goal` in the console. It comes from the spoiler log inside the generated game,
so games made without one don't tell. It goes by what a game calls its options, and says so
when none of them chooses the goal. Other servers don't share this.

These rooms also share the following, which other servers don't:

- everyone's exact progress as it happens, when they did their last check and how long they
  have played, so there is no "Update %"
- the checks of every player, and which of them can be reached now
- a history of everything that was found, with the results: who reached their goal first,
  who found the most for others, and everyone's progress over time

It is kept with the room's progress. For a room from before this, the history starts with
what was found until then, without times. Play time counts while a game is connected, and
not for tools like this one.

### Hints

The page lists every hint in the room. The search bar takes names, or filters
joined with `and`, `or`, `not` and brackets, and suggests them as you type:

```
(status: open and inTheWorldOf: me) or (status: blocked and itemFor: me)
```

The filters are `status`, `isBlocking` (`true` or `false`), `itemFor`, `inTheWorldOf`, `priority`, `item`,
`location`, `type` and `game`. Put names with spaces in quotes. `me`
is short for your own username, which works too. The search starts
with what you can do now; clear it to see every hint that is not found yet.
"Save filter" keeps the current search as a button under a name of your choice, in
your browser only. Raising `QUERY_VERSION` in `src/lib/hint-query.ts` deletes them.

Archipelago servers don't
share game logic. For Balatro the app knows the rules, so a location such as
"Nebula Deck Ante 2 Orange Stake" is blocked until "Nebula Deck Orange Stake" is
found. In your own Balatro world, hints on a deck or
stake you have not received yet are blocked too. For other games, mark which hints have to be found before another one can
be reached (or add the game's rules to `src/lib/hint-rules.ts`). The links are kept in
the room's data storage, so everyone using this app there sees them. The map
draws them, and can also guess at possible links in games without rules. On the map
you can move the cards, which is remembered in your browser only, and drag from one
card's dot to another card to add a link for everyone. Dropping it on an empty spot
opens a list of the hints that fit, and can ask the server for a new one, which is
then linked by itself. Servers only answer for your own items and locations. Clicking a hint opens a small map of what it needs
and unlocks, which can be edited the same way. It includes everything that was
found to get to it and everything it already unlocked, even items you received without a
hint, unless you turn that off there. Only the links that players drew or that come from known rules are shown.

Anyone can star a hint as a priority, which everyone using the app sees too.

The checks table lists every location in your own world, whether it is done, and
the item there if it was hinted. Clicking a check
opens its hint, or asks for one. It has the same search, plus `isHinted`, and its
`status` is `left`, `blocked` or `done`. Servers don't share other players' checks,
except for the rooms of this website, where you can choose a player above the table.

In a game that was made on this website, `isReachable: true` shows what can be done right
now by the game's own rules, for any game. The website makes the game again in the background
to find out, so it is up to a minute behind. It isn't known for uploaded games, or once an
update of a game or of Archipelago makes it come out differently.

The items tab lists what you received, newest first or added up, and can be searched
with `type`, `from`, `item` and `location`. Clicking an item in the
history opens the same small map as a hint, without a priority as it is already found.

In the rooms of this website, clicking a player's name shows the files that they play with,
and the `.apworld` if their game was added to the website. For your own games, and all of
them as the admin, it also shows the settings (YAML) that the game was made with.

### Tracker

The tracker tab opens a [PopTracker](https://github.com/black-sliver/PopTracker)
pack's zip for your game (pick it, or drop it on the tab) and shows its layout: items, maps, and each location in
green (reachable), half green and half red (partly), yellow (sequence break), blue (can be looked
at), red (not reachable) or grey (done). The legend
only lists what the open pack or map can show. It follows your items and checks from the
room, as PopTracker's Archipelago tracking does. Click an item to go forward and
right click to go back, for things the room doesn't track. A star marks locations
that hold a hint not found yet (yellow when someone marked it as a priority, white otherwise; purple and black when they can't be reached yet), and the location's popup says which item and for whom.
The popup opens when the mouse is on a location, unless "Details on hover" is off, and a click keeps it open.
This works for packs that list their locations in `LOCATION_MAPPING`, as most
Archipelago packs do, and also shows locations that a pack highlights itself. The pack is kept in your
browser (IndexedDB), one per game, and is never uploaded.

Packs run their own Lua scripts. They run in a web worker with
[wasmoon](https://github.com/ceifa/wasmoon), so they can't reach the page, the
connection or the saved password, but only open packs you trust. Most of
PopTracker's pack interface is there. Not supported yet: game memory and UAT
tracking (the room does that job here), pinned locations, marking checks by hand,
and sending checks for manual games.

For a game without a pack, the tab can open its `.apworld` instead, if it has a
[Universal Tracker](https://github.com/FarisTheAncient/Archipelago/tree/tracker/worlds/tracker)
map. Many worlds keep the map's pictures in a separate zip: add it when the tab
asks, or drop both files together. Without it, the locations show on an empty
background.

What's reachable then comes from the world's own Python rules. They run in the
same kind of web worker with [Pyodide](https://pyodide.org), never on the server,
but only open worlds you trust. The world is rebuilt from the room's slot data, so
this only works for worlds that Universal Tracker can follow without the player's
YAML file (`ut_can_gen_without_yaml`). For the others, checks are only blue (not
done) or grey (done). Entrances on the map are
diamonds, colored as in Universal Tracker: grey when you can reach them and it's
known where they lead, green when it isn't known, and red when any can't be reached. Not
supported: events, and maps that switch by themselves while you play.

`public/python/archipelago.zip` holds the part of
[Archipelago](https://github.com/ArchipelagoMW/Archipelago) (MIT) that the rules
need and a few Python libraries, with their licenses. To update it, change the
version in `scripts/build-archipelago.mts` and run `npm run python:archipelago`.

The open tab, the searches and the views are kept in the page's address, so they
survive a refresh and can be bookmarked. Room details are never put in it.

The browser connects straight to the Archipelago server, trying `wss://` first
and then `ws://`. If you serve this app over HTTPS, browsers only allow `wss://`.

## Admin and players

The hints, checks and tracker need nothing but a room to connect to. The website can
also host one game itself, which is on the "Room" page at the top right.

**Players** don't sign in. Everyone who can open the website sees the room, can add
settings to a lobby and can download the files. Their browser remembers which settings
are theirs, so only that browser and the admin can change them. After clearing its
cookies, only the admin can.

**The admin** signs in with the "Admin" button and a password, and manages the room and
the games. The password comes from the `ADMIN_PASSWORD` setting when the database is
first made. Changing the setting later changes nothing. "Password and passkeys" in the
admin's menu has:

- **Password**, to change it.
- **Two-step sign-in**, which also asks for a code from an authenticator app after the
  password. It comes with backup codes.
- **Passkeys**, which use a fingerprint, a face or a PIN instead of the password and the
  code. Browsers only allow them on sites with HTTPS and a name, or on `localhost`. They
  belong to the host in `SITE_URL`, so they stop working when it changes.

Adding or removing a passkey needs a sign-in from the last 24 hours.

If the password or the phone is lost, this makes the password `ADMIN_PASSWORD` again and
removes two-step sign-in and the passkeys. Run it where the website runs, without
`-f docker-compose.prod.yml` in development:

```bash
docker compose -f docker-compose.prod.yml exec api node dist/src/reset-admin.js
```

"Logs" in the admin's menu has everything important that happened:

- rooms, games and the players' settings, such as console commands and restored backups
- sign-ins, wrong passwords and codes, and changes of the password or passkeys, with the
  visitor's address and browser
- problems, such as a room that crashed, a game that couldn't be made or an error of the
  website. "Problems" in the filter shows only these

What happens again within an hour is counted in one entry. The logs keep the names of what
was deleted, never have passwords, and forget everything after 180 days.

The search works like the one of the hints, such as `who: admin and not about: security`, with
`who`, `what`, `about`, `isProblem`, `name` and `detail`. It starts with `what: any`.

Each room also has its own logs, in the "Logs" tab where the admin manages it and in the
window of a kept game. They have the settings that players added, changed and removed, what
the admin did with the room, and the commands that players type with `!`, up to the last
2,000. They stay as long as the room, and are deleted with it.

`backend/` holds the API: [NestJS](https://nestjs.com) with
[Better Auth](https://better-auth.com) and PostgreSQL. Browsers only reach it through
the website, which passes `/api` on to the address in `API_URL`. Without `API_URL`, the
website works as before and hides everything about hosting.
`backend/src/contract.ts` has the types that both use.

## Host a game

The admin chooses "Start a new game" on the "Room" page, and either opens a lobby, or
uploads the `AP_….zip` that Archipelago generated. Games up to Archipelago 0.6.8 work.

In a lobby, players choose a game and fill in its settings in a form, which has every
option with its explanation. The form writes a YAML file, which they can also change
themselves or bring along. The website checks it right away. Once everyone is ready, the
admin makes the game, and the room opens. The admin can also go on without waiting, after a
warning that names who isn't ready. When Archipelago can't place all items, the
website tries again up to two times. The admin chooses how many games one player can add.
The admin can add any number, up to 100 games in the room.

The settings can be downloaded as a YAML file while filling them in. Once the game is made,
players can still view and download their own, and the admin everyone's. They are shown in
words, with what was changed, or as the file itself.

The page has the address for the players' games, their files, and a button that opens the
hints as one of them. The admin also finds there:

- start, stop and restart
- the server's console, which completes commands and names, with colors for players, items
  and locations
- "Manage" next to each player, to release or collect, give an item, tell where an item is
  or give a free hint
- the name, password, hint cost, and the release, collect and remaining rules
- whether players can set a password of their own
- a free hint for everyone after some time of play, and a hint for whoever hasn't found
  anything for a while
- Discord, to tell a channel when someone reaches their goal, gets a hint or finds something
  important. It needs the address of a webhook, which only the server keeps
- backups, made every hour while people play and when the room stops, to go back to
- the spoiler log

Anyone who knows the room's address can connect as any player. To prevent that, the admin
can let players set a password of their own, when starting the game or later in the
settings. They set it in the list of players, from the browser that added their settings,
and enter it in their game in place of the room's password. The admin can set or remove
everyone's, such as when it is forgotten or for an uploaded game. The website only keeps a
hash of it. Archipelago itself doesn't have this, so it only works in rooms hosted here.

Only one game can be played at a time. When the admin starts a new one, the website asks
whether to delete the previous one or to keep it. Kept games are listed on the same page,
and go on where they were when the admin opens them again.

When someone wants another game or other settings after all, "Back to the lobby" keeps the
players and all of their settings. Whoever wants to changes theirs, and then the admin
makes the game again. The game from before is deleted, or kept if the admin prefers that.

When nobody is connected for two hours, the room goes to sleep, and wakes up when someone
connects. When the admin stopped it, only the admin can start it.

### More games

Most of Archipelago's official games work right away. Others are on the "Games" page:

- **Added games**, from `.apworld` files. Anyone can send one, and it waits until the
  admin approves it. Until then nothing in it runs, and only the admin can download it.
  Once approved, players can download it, as they need it to play. A file with the same
  name replaces the older version. Python packages that an `.apworld` asks for aren't
  installed, and Archipelago's own games can't be replaced.
- **ROMs**: some games need their original file, which only the admin can add. It can
  have any name, and only the admin can download it again. The website finds out which game it
  belongs to. It doesn't come with any ROM.

An `.apworld` is a program, and players run it on their own computers too. To help the
admin decide, the website reads its code without running it, and lists what it could do:
starting programs, running hidden code, looking for passwords, using the network or
changing files, with the lines where it does. Many good games do some of this, and bad code
can be written so that this doesn't find it. So the report says where to look, and only
files from a source that you trust should be approved. Here they only run in a container
without a network.

### How it works

The room is a container of its own, with Archipelago's server from `room/`. It has no
access to the internet, the database or the other parts, and can only write to its own
progress. Settings are checked and games are made in such
containers too, without any network. Two more servers, both from `backend/`, take care of them:

- The **runner** starts and stops the containers. It is the only part that controls
  Docker, which amounts to full control of the machine, so nothing but the API can reach it.
- The **gateway** takes the connections of games, and has the room woken up when it
  sleeps.

The room goes on while the website is updated, but players then have to reconnect.
`docker compose down` leaves it running. Stop it on the website first.

## Run with Docker

```bash
npm run setup
docker compose up --build
```

`npm run setup` makes a `.env` file with random passwords, including the admin's.
Without npm, copy `.env.example` to `.env` and fill it in.

Open http://localhost:3000. The room is on port 28000. Set `WEB_PORT` to use a different host port.

## Run in production

Make the `.env` file as above, set `SITE_URL` in it, then:

```bash
docker compose -f docker-compose.prod.yml up --build --detach --wait
```

`npm run docker:prod` does the same. Run it again after pulling changes to update.
Everything restarts by itself. Only the website and the port of the room are reachable
from outside.

By default only the server itself can open it, at http://localhost:3000, so put a
reverse proxy with HTTPS in front. It has to pass on the `Host` header and add the
visitor's address to `X-Forwarded-For`, which limits how often someone can try
passwords. Traefik and Caddy do both by themselves. Without one, visitors can make up an
address and get around these limits, so only open it directly in a network you trust.

With HTTPS in `SITE_URL`, browsers remember for half a year to only open this name with
HTTPS, on any port. Other names under it aren't affected.

These can be set in the `.env` file:

| Setting               | Default       | Use                                                                             |
| --------------------- | ------------- | ------------------------------------------------------------------------------- |
| `SITE_URL`            |               | Required. The address people open, such as `https://hints.example.com`          |
| `AUTH_SECRET`         |               | Required. Random text, at least 32 characters                                   |
| `POSTGRES_PASSWORD`   |               | Required. Letters and digits, set when the database is first made               |
| `INTERNAL_SECRET`     |               | Required. Other random text, at least 32 characters                             |
| `ROOM_DOMAIN`         | As `SITE_URL` | Where games connect. It must lead straight to this server                       |
| `ROOM_PORT`           | `28000`       | Where games connect                                                             |
| `ROOM_SLEEP_MINUTES`  | `120`         | When an unused room goes to sleep. `0` is never                                 |
| `ROOM_MEMORY_MB`      | `512`         | The most memory for the room                                                    |
| `GENERATOR_MEMORY_MB` | `2048`        | The most memory for making a game, one at a time                                |
| `ADMIN_PASSWORD`      |               | The password of the admin, at least 10 characters. Only used at the first start |
| `WEB_PORT`            | `3000`        | Port on the server                                                              |
| `WEB_BIND`            | `127.0.0.1`   | Set to `0.0.0.0` to allow access from other computers                           |

Unless you use Traefik as below, open the port of the room in the firewall. It doesn't go
through the reverse proxy, so
with a service such as Cloudflare in front of the website, set `ROOM_DOMAIN` to a name
that leads to the server itself. Games connect without encryption there, as to
self-hosted servers. To also offer it, mount a certificate in the `gateway` service and
set `ROOM_CERT` and `ROOM_CERT_KEY` to its files. The website's own pages reach the
room through the website, so they need neither.

Changing the domain or port doesn't change files that players already have.

### With Traefik

If Traefik already runs on the server, `docker-compose.traefik.yml` puts the website and the
room behind it. Games then connect encrypted, on the same port as websites, so the port of
the room doesn't have to be open. Traefik gets the certificates and renews them.

1. Make two names lead to the server, such as `hints.example.com` for the website and
   `room.example.com` for the room.
2. Set `SITE_URL=https://hints.example.com`, `SITE_DOMAIN=hints.example.com` and
   `ROOM_DOMAIN=room.example.com` in `.env`.
3. Set `TRAEFIK_NETWORK` (`traefik`), `TRAEFIK_ENTRYPOINT` (`websecure`) and
   `TRAEFIK_CERT_RESOLVER` (`myresolver`) if they are called otherwise in your Traefik.
4. Start it with both files:

```bash
docker compose -f docker-compose.prod.yml -f docker-compose.traefik.yml up --build --detach --wait
```

Players connect to `room.example.com:443`. Set `ROOM_PUBLIC_PORT` if Traefik uses another
port. A game that can't use encryption can't connect this way. Each address can have 50
connections to the room at once.

With another reverse proxy, send the room's name to the `gateway` service with WebSockets
allowed, and set `ROOM_PUBLIC_PORT` and `ROOM_BEHIND_PROXY=true` yourself.

### Backups

The password, the players' settings and the log are in the `db` volume, and the games and
their progress in `rooms`. To back up the first:

```bash
docker compose -f docker-compose.prod.yml exec db pg_dump -U archipelago archipelago > backup.sql
```

### Published images

GitHub Actions tests the API, builds the images on every push to `main` and publishes them as
`ghcr.io/alsdrouf/archipelago-web-ui:latest` (the website),
`ghcr.io/alsdrouf/archipelago-web-ui-api:latest` (the API, runner and gateway) and
`ghcr.io/alsdrouf/archipelago-web-ui-room:latest` (a room). Pushing a tag such as `v1.2.0` also
publishes `1.2.0` and `1.2`. The website's image also runs alone, without hosting games.

## Develop with hot reload

```bash
npm run docker:dev
```

This runs everything in Docker on the same address, and makes
the `.env` file if there is none. Saved changes appear in the browser straight away, and
stay connected to the room. The API restarts by itself.
Changing the dependencies rebuilds the container.

To test the API, start a database and run its tests:

```bash
docker run --rm --detach --publish 127.0.0.1:55432:5432 --env POSTGRES_PASSWORD=test postgres:18-alpine
cd backend
npm install
npm run build
npm test
```

## Develop without Docker

```bash
npm install
npm run dev
```

This runs without hosting games, unless `API_URL` points to a running API.
