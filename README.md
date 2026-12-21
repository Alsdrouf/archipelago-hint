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

The open tab, the searches and the views are kept in the page's address, so they
survive a refresh and can be bookmarked. Room details are never put in it.

The browser connects straight to the Archipelago server, trying `wss://` first
and then `ws://`. If you serve this app over HTTPS, browsers only allow `wss://`.

## Run with Docker

```bash
docker compose up --build
```

Open http://localhost:3000. Set `WEB_PORT` to use a different host port.

## Run in production

```bash
docker compose -f docker-compose.prod.yml up --build --detach --wait
```

`npm run docker:prod` does the same. Run it again after pulling changes to update.
The app restarts by itself, is checked for health, and runs without write access or
extra privileges. It has no login of its own: anyone who can open the page can use it.

By default only the server itself can open it, at http://localhost:3000, so put a
reverse proxy with HTTPS in front. These can be set in a `.env` file:

| Setting    | Default     | Use                                                   |
| ---------- | ----------- | ----------------------------------------------------- |
| `WEB_PORT` | `3000`      | Port on the server                                    |
| `WEB_BIND` | `127.0.0.1` | Set to `0.0.0.0` to allow access from other computers |

### Published image

GitHub Actions builds the image on every push to `main` and publishes it as
`ghcr.io/alsdrouf/archipelago-hint:latest`. Pushing a tag such as `v1.2.0` also
publishes `1.2.0` and `1.2`.

## Develop with hot reload

```bash
npm run docker:dev
```

This runs the Next.js development server in Docker on the same address. Saved
changes appear in the browser straight away, and stay connected to the room.
Changing the dependencies rebuilds the container.

## Develop without Docker

```bash
npm install
npm run dev
```
