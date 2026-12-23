# Archipelago Hint

A [Next.js](https://nextjs.org) app that connects to an [Archipelago](https://archipelago.gg)
room. It runs with Docker Compose and uses [Mantine](https://mantine.dev) components.

## Connect to a room

Enter the server, port, slot name and, if the room has one, the password. The
server defaults to `archipelago.gg`. Rooms there each get their own port, which
is shown on the room page; 38281 is the default for self-hosted servers.

The details of the last room are remembered in your browser, unless you untick
"Remember me and log in automatically". The password is stored there unencrypted.
Opening the page then logs in by itself. If that fails, the password is erased and it
stops trying until you connect again.

Once connected, the page shows the room, its players with their status (offline,
online, ready, playing or finished) and a live server feed that
can be filtered by items, hints and chat. Your own progress is always shown next
to your game. For the others, "Update %" sends `!status`, which the whole room sees
in chat; their checks are then counted live and shared with everyone using this app. The box under the feed sends chat and
server commands such as `!hint`, and completes commands, items and locations.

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
and unlocks, which can be edited the same way.

Anyone can star a hint as a priority, which everyone using the app sees too.

The checks table lists every location in your own world, whether it is done, and
the item there if it was hinted. Clicking a check
opens its hint, or asks for one. It has the same search, plus `isHinted`, and its
`status` is `left`, `blocked` or `done`. Servers don't share other players' checks.

The items tab lists what you received, newest first or added up, and can be searched
with `type`, `from`, `item` and `location`.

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

## Accounts

The hints, checks and tracker need no account. Accounts are there for the rooms that
this website hosts. Sign up or in from the top right corner.

| Role        | Can                                                                       |
| ----------- | ------------------------------------------------------------------------- |
| `user`      | Open rooms, choose who they play and download their files                 |
| `moderator` | Also host games, and manage their own rooms and those an admin gives them |
| `admin`     | Also manage every room, and change roles, block and delete accounts       |

The first admin comes from the `ADMIN_USERNAME` and `ADMIN_PASSWORD` settings, when
there is no admin yet. Changing them later changes nothing. There are no email
addresses, so an admin resets forgotten passwords. Admins can't change their own role,
so there is always one left.

"Admin log" in the account menu shows admins who did what with accounts, rooms and
games: new accounts, role changes, blocked and deleted accounts, console commands,
approved files and so on. It keeps the names of what was deleted, never has passwords,
and forgets everything after 180 days.

"Your account" in the account menu has the username and the ways to sign in:

- **Two-step sign-in** also asks for a code from an authenticator app after the password.
  It comes with backup codes. Someone who lost both can ask an admin, who can turn it off
  under "Manage users".
- **Passkeys** use a fingerprint, a face or a PIN instead of the password and the code.
  Browsers only allow them on sites with HTTPS and a name, or on `localhost`. They belong
  to the host in `SITE_URL`, so they stop working when it changes.
- **Google and Discord** only show up when they are set up, see below. The website asks
  them who someone is, and keeps nothing else: no email address, and no name from Google.

Adding or removing one of these needs a sign-in from the last 24 hours.

### Sign in with Google or Discord

Both are optional. Each needs an app that you register there, and restarting the website
after adding its settings to the `.env` file. Replace `https://hints.example.com` by your
`SITE_URL`, or by `http://localhost:3000` in development. An app can have several of these
addresses, so one works for both.

**Discord**

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and
   choose "New Application". People see its name when signing in.
2. Under "OAuth2", add this redirect and save:
   `https://hints.example.com/api/auth/callback/discord`
3. On the same page, copy the client ID to `DISCORD_CLIENT_ID`. Choose "Reset Secret" and
   copy the client secret to `DISCORD_CLIENT_SECRET`.

**Google**

1. Open the [Google Cloud Console](https://console.cloud.google.com/auth/overview), make a
   project and choose "Get started". Fill in the name of the site and your address, and
   choose "External" as the audience.
2. Under "Clients", choose "Create client" and "Web application". Add this under
   "Authorized redirect URIs":
   `https://hints.example.com/api/auth/callback/google`
3. Copy the client ID to `GOOGLE_CLIENT_ID` and the client secret to
   `GOOGLE_CLIENT_SECRET`. Google only shows the secret now.
4. Under "Audience", choose "Publish app". Until then, only the test users listed there
   can sign in.

`backend/` holds the API: [NestJS](https://nestjs.com) with
[Better Auth](https://better-auth.com) and PostgreSQL. Browsers only reach it through
the website, which passes `/api` on to the address in `API_URL`. Without `API_URL`, the
website works as before and hides everything about accounts.
`backend/src/contract.ts` has the types that both use.

## Host a game

Moderators and admins choose "Host a game" under "Rooms" in their account menu. They
either open a lobby, or upload the `AP_….zip` that Archipelago generated. Games up to
Archipelago 0.6.8 work.

In a lobby, players choose a game and fill in its settings in a form, which has every
option with its explanation. The form writes a YAML file, which they can also change
themselves or bring along. The website checks it right away. Once everyone is ready, a
moderator makes the game, and the room opens with each player in their own slot. When
Archipelago can't place all items, the website tries again up to two times. The
moderator chooses how many games one person can add.

The room's page has the address for the players' games, their files, and a button that
opens the hints as one of them. People need its link, unless the room is listed for
everyone, and an account. Its moderators also find there:

- start, stop and restart
- the server's console, with its commands
- the name, password, hint cost, and the release, collect and remaining rules
- backups, made every hour while people play and when the room stops, to go back to
- the spoiler log

A room without anyone connected for two hours goes to sleep, and wakes up when someone
connects. A room that a moderator stopped only starts when they start it.

### More games

Most of Archipelago's official games work right away. The rest is under "Games" in the
account menu:

- **Added games**: anyone with an account can send an `.apworld` file. It isn't used
  before an admin approves it. An `.apworld` is a program, so only approve one from a
  source that you trust. Even then, it only runs in a container without a network. A
  file with the same name replaces the older version. Players can download the approved
  files there, as they need them to play. Python packages that an `.apworld` asks for
  aren't installed, and Archipelago's own games can't be replaced.
- **ROMs**: some games need their original file. Only admins can add one, under any
  name, and nobody can download it again. The website finds out which game it belongs
  to. It doesn't come with any ROM.

### How it works

Each room is a container of its own, with Archipelago's server from `room/`. It has no
access to the internet, the database or the other parts, and can only write to its own
progress. Settings are checked and games are made in such
containers too, without any network. Two more servers, both from `backend/`, take care of them:

- The **runner** starts and stops the containers. It is the only part that controls
  Docker, which amounts to full control of the machine, so nothing but the API can reach it.
- The **gateway** takes the connections of games, one port for each room, and has the
  room woken up when it sleeps.

Rooms go on while the website is updated, but players then have to reconnect.
`docker compose down` leaves the rooms that are running. Stop them on the website first.

## Run with Docker

```bash
npm run setup
docker compose up --build
```

`npm run setup` makes a `.env` file with random passwords, including the first admin's.
Without npm, copy `.env.example` to `.env` and fill it in.

Open http://localhost:3000. Rooms are on ports 28000 to 28049. Set `WEB_PORT` to use a different host port.

## Run in production

Make the `.env` file as above, set `SITE_URL` in it, then:

```bash
docker compose -f docker-compose.prod.yml up --build --detach --wait
```

`npm run docker:prod` does the same. Run it again after pulling changes to update.
Everything restarts by itself. Only the website and the ports of the rooms are reachable
from outside.

By default only the server itself can open it, at http://localhost:3000, so put a
reverse proxy with HTTPS in front. It has to pass on the `Host` header and add the
visitor's address to `X-Forwarded-For`, which limits how often someone can try
passwords. Traefik and Caddy do both by themselves. These can be set in the `.env` file:

| Setting                                      | Default       | Use                                                                    |
| -------------------------------------------- | ------------- | ---------------------------------------------------------------------- |
| `SITE_URL`                                   |               | Required. The address people open, such as `https://hints.example.com` |
| `AUTH_SECRET`                                |               | Required. Random text, at least 32 characters                          |
| `POSTGRES_PASSWORD`                          |               | Required. Letters and digits, set when the database is first made      |
| `INTERNAL_SECRET`                            |               | Required. Other random text, at least 32 characters                    |
| `ROOM_DOMAIN`                                | As `SITE_URL` | Where games connect. It must lead straight to this server              |
| `ROOM_PORTS`                                 | `28000-28049` | One port for each room, so also how many there can be                  |
| `ROOM_SLEEP_MINUTES`                         | `120`         | When unused rooms go to sleep. `0` is never                            |
| `ROOM_MEMORY_MB`                             | `512`         | The most memory for one room                                           |
| `GENERATOR_MEMORY_MB`                        | `2048`        | The most memory for making a game, one at a time                       |
| `ADMIN_USERNAME`                             |               | The first admin                                                        |
| `ADMIN_PASSWORD`                             |               | The first admin's password, at least 10 characters                     |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`   |               | Sign in with Google, see [Accounts](#accounts)                         |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` |               | Sign in with Discord                                                   |
| `WEB_PORT`                                   | `3000`        | Port on the server                                                     |
| `WEB_BIND`                                   | `127.0.0.1`   | Set to `0.0.0.0` to allow access from other computers                  |

Open the ports of the rooms in the firewall. They don't go through the reverse proxy, so
with a service such as Cloudflare in front of the website, set `ROOM_DOMAIN` to a name
that leads to the server itself. Games connect without encryption there, as to
self-hosted servers. To also offer it, mount a certificate in the `gateway` service and
set `ROOM_CERT` and `ROOM_CERT_KEY` to its files. The website's own pages reach the
rooms through the website, so they need neither.

Changing the domain or ports doesn't change files that players already have.

The accounts are in the `db` volume, and the games and their progress in `rooms`. To back
up the accounts:

```bash
docker compose -f docker-compose.prod.yml exec db pg_dump -U archipelago archipelago > backup.sql
```

### Published images

GitHub Actions tests the API, builds the images on every push to `main` and publishes them as
`ghcr.io/alsdrouf/archipelago-hint:latest` (the website),
`ghcr.io/alsdrouf/archipelago-hint-api:latest` (the API, runner and gateway) and
`ghcr.io/alsdrouf/archipelago-hint-room:latest` (a room). Pushing a tag such as `v1.2.0` also
publishes `1.2.0` and `1.2`. The website's image also runs alone, without accounts.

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

This runs without accounts, unless `API_URL` points to a running API.
