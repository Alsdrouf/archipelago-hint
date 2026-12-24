# Development

The website is a [Next.js](https://nextjs.org) app with [Mantine](https://mantine.dev). The API
in `backend/` uses [NestJS](https://nestjs.com), [Better Auth](https://better-auth.com) and
PostgreSQL. Everything is in TypeScript, but for the Archipelago side in `room/`.

## With Docker

```bash
npm run docker:dev
```

Open http://localhost:3000. Saved changes appear right away, and the API restarts by itself.
It makes the `.env` file if there is none.

## Without Docker

```bash
npm install
npm run dev
```

This is the [website only](installation.md#website-only-or-full-stack), unless `API_URL` points to an API that runs.

## Check your changes

For the website:

```bash
npx tsc --noEmit
npm run lint
```

For the API, with a database only for the tests:

```bash
docker run --rm --detach --publish 127.0.0.1:55432:5432 --env POSTGRES_PASSWORD=test postgres:18-alpine
cd backend
npm install
npm run lint
npm run build
npm test
```

## How it works

| Part      | Where                  | What it does                                                    |
| --------- | ---------------------- | --------------------------------------------------------------- |
| Website   | `src/`                 | The pages. Passes `/api` on to the address in `API_URL`         |
| API       | `backend/src/`         | Rooms, lobbies, games and the admin                             |
| Runner    | `backend/src/runner/`  | Starts and stops containers. The only part that controls Docker |
| Gateway   | `backend/src/gateway/` | Takes the connections of games, and wakes up the room           |
| Room      | `room/serve.py`        | Archipelago's server, with what this website adds               |
| Generator | `room/generator.py`    | Checks settings and makes games                                 |

- `backend/src/contract.ts` has the types that the website and the API share.
- Without `API_URL`, the website hides everything about hosting.
- A room is a container without access to the internet, the database or the other parts. It
  can only write to its own progress. Settings are checked and games are made in such
  containers too, without any network.
- Controlling Docker amounts to full control of the machine, so only the API can reach the
  runner.

## Add things

- **Rules of a game**, for what blocks a hint: `src/lib/hint-rules.ts`.
- **Search filters:** `src/lib/hint-query.ts`. Raise `QUERY_VERSION` there when old searches
  no longer work, which deletes the saved ones.
- **Archipelago in the browser**, for the tracker: `public/python/archipelago.zip` holds the
  part of [Archipelago](https://github.com/ArchipelagoMW/Archipelago) (MIT) that the rules
  need and a few Python libraries, with their licenses. To update it, change the version in
  `scripts/build-archipelago.mts` and run `npm run python:archipelago`.

PopTracker packs run with [wasmoon](https://github.com/ceifa/wasmoon) and worlds with
[Pyodide](https://pyodide.org), both in web workers.
