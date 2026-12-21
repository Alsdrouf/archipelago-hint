# Archipelago Hint

A [Next.js](https://nextjs.org) app that connects to an [Archipelago](https://archipelago.gg)
room. It runs with Docker Compose and uses [Mantine](https://mantine.dev) components.

## Connect to a room

Enter the server, port, slot name and, if the room has one, the password. The
server defaults to `archipelago.gg`. Rooms there each get their own port, which
is shown on the room page; 38281 is the default for self-hosted servers.

Once connected, the page shows the room, its players and a live server feed that
can be filtered by items, hints and chat. The box under the feed sends chat and
server commands such as `!hint`, and completes commands, items and locations.

### Hints

The page lists every hint in the room. The search bar takes names, or filters
joined with `and`, `or`, `not` and brackets, and suggests them as you type:

```
(status: open and inTheWorldOf: me) or (status: blocked and itemFor: me)
```

The filters are `status`, `itemFor`, `inTheWorldOf`, `priority`, `item`,
`location`, `type` and `game`. Put names with spaces in quotes.
 Archipelago servers don't
share game logic. For Balatro the app knows the rules, so a location such as
"Nebula Deck Ante 2 Orange Stake" is blocked until "Nebula Deck Orange Stake" is
found. For other games, mark which hints have to be found before another one can
be reached (or add the game's rules to `src/lib/hint-rules.ts`). The links are kept in
the room's data storage, so everyone using this app there sees them. The map
draws them, and can also guess at possible links in games without rules.

Anyone can star a hint as a priority, which everyone using the app sees too.

The browser connects straight to the Archipelago server, trying `wss://` first
and then `ws://`. If you serve this app over HTTPS, browsers only allow `wss://`.

## Run with Docker

```bash
docker compose up --build
```

Open http://localhost:3000. Set `WEB_PORT` to use a different host port.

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
