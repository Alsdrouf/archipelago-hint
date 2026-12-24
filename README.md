# Archipelago Web UI

A website to follow, play and host [Archipelago](https://archipelago.gg) multiworld games.

![The hints of a room, with its players and a live server feed](docs/images/hints.webp)

## What it does

- **[Follow a room](docs/features/room.md):** players, progress, and a live feed with chat
  and commands. Works with any Archipelago server.
- **[Work through the hints](docs/features/hints.md):** search them, mark priorities, and see
  what blocks what.
- **[See the map](docs/features/tracker.md):** a tracker for PopTracker packs and `.apworld`
  files.
- **[Host a game](docs/features/hosting.md):** players choose their settings in the browser,
  and the admin makes and runs the game.

|                                                                                                                     |                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| ![A map with arrows between hints that depend on each other](docs/images/map.webp)<br>**What each hint unlocks**    | ![A list of checks, with those that can be reached now](docs/images/checks.webp)<br>**Checks, and which can be reached now** |
| ![A graph of the progress of four players over time](docs/images/results.webp)<br>**Everyone's progress over time** | ![The room page with its players and the server's console](docs/images/room.webp)<br>**Running a room, with its console**    |
| ![A lobby in which two of four players are ready](docs/images/lobby.webp)<br>**The lobby, before a game is made**   | ![A form with the settings of a game](docs/images/settings.webp)<br>**Game settings as a form, or as YAML**                  |

The names and the room in these pictures are made up.

## Try it

You need [Docker](https://docs.docker.com/get-docker/) and [Node.js](https://nodejs.org) 24.

```bash
git clone https://github.com/Alsdrouf/archipelago-web-ui.git
cd archipelago-web-ui
npm run setup
docker compose up --build
```

Then open http://localhost:3000. To host games, sign in with "Admin" and the
`ADMIN_PASSWORD` from the `.env` file that `npm run setup` made.

For a real server, see [Installation](docs/installation.md), or
[let an AI assistant do it with you](docs/installation-with-ai.md).

## Documentation

| Page                                                         | About                                                   |
| ------------------------------------------------------------ | ------------------------------------------------------- |
| [Installation](docs/installation.md)                         | Servers, settings, Traefik, updates and backups         |
| [Install with an AI assistant](docs/installation-with-ai.md) | Instructions that you can give to Claude or another one |
| [Follow a room](docs/features/room.md)                       | Connecting, players, the feed and items                 |
| [Hints and checks](docs/features/hints.md)                   | Searching, priorities, and what blocks what             |
| [Tracker](docs/features/tracker.md)                          | Maps, and what their colors mean                        |
| [Host a game](docs/features/hosting.md)                      | Lobbies, passwords, managing a room, and adding games   |
| [The admin](docs/features/admin.md)                          | Signing in safely, and the logs                         |
| [Development](docs/development.md)                           | Running it with hot reload, tests, and how it works     |
