# Installation

- [Website only, or full stack?](#website-only-or-full-stack)
- [Install only the website](#install-only-the-website)
- [Try it on your computer](#try-it-on-your-computer)
- [Run it on a server](#run-it-on-a-server)
- [Settings](#settings)
- [Behind Traefik](#behind-traefik)
- [Update](#update)
- [Back up](#back-up)
- [Stop](#stop)
- [Get back in as the admin](#get-back-in-as-the-admin)
- [Published images](#published-images)

> You can also let an AI assistant do it with you. See
> [Install with an AI assistant](installation-with-ai.md).

## Website only, or full stack?

There are two ways to run it:

- **Website only** (the standalone frontend): one small container with the pages. It connects
  to rooms that run somewhere else, such as on archipelago.gg.
- **Full stack**: the website and everything behind it, to also make and host games yourself.

|                                                  | Website only                      | Full stack                          |
| ------------------------------------------------ | --------------------------------- | ----------------------------------- |
| Connect to any Archipelago room                  | Yes                               | Yes                                 |
| Hints, their map, checks, items and tracker      | Yes                               | Yes                                 |
| Live feed, chat and commands                     | Yes                               | Yes                                 |
| Make and host games, with lobbies                | No                                | Yes                                 |
| Goals, history, results, what can be reached now | No                                | In rooms that it hosts              |
| Passwords for players                            | No                                | In rooms that it hosts              |
| Admin, logs, added games and Discord messages    | No                                | Yes                                 |
| What runs                                        | 1 container                       | 5 containers, and one for the room  |
| Memory                                           | About 100 MB                      | Up to 2 GB more while making a game |
| Settings and passwords                           | None                              | A `.env` file                       |
| Data to back up                                  | None, it is in everyone's browser | The database and the games          |
| Ports                                            | The website                       | The website and the room            |
| Access to Docker                                 | No                                | Yes, to start rooms                 |

**Take the website only** if your games are always hosted elsewhere, and you want the hint
tools. **Take the full stack** if you want to host games for your friends.

You can change later. Browsers keep what they remember as long as the website's address stays
the same. Without the full stack, the "Room" and "Games" buttons and the admin sign-in aren't
there.

Only the next part is about the website alone. The rest of this page is about the full stack.

## Install only the website

You need [Docker](https://docs.docker.com/get-docker/), but not the code or a `.env` file:

```bash
docker run --detach --name archipelago-web-ui --restart unless-stopped --publish 127.0.0.1:3000:3000 ghcr.io/alsdrouf/archipelago-web-ui:latest
```

Or as a `compose.yaml`, started with `docker compose up --detach`:

```yaml
services:
  web:
    image: ghcr.io/alsdrouf/archipelago-web-ui:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:3000:3000"
```

Open http://localhost:3000, and enter the server, port and slot name of a room.

- **For others to open it,** put a reverse proxy with HTTPS in front of it. Leave out
  `127.0.0.1:` to open it directly in a network that you trust.
- **With HTTPS,** browsers only let it connect to rooms that use encryption (`wss://`), as
  those on archipelago.gg do. A server that someone hosts at home often doesn't.
- **To update** with Compose, run `docker compose pull` and `docker compose up --detach`.

## Try it on your computer

This is the full stack. You need [Docker](https://docs.docker.com/get-docker/) with Compose, and
[Node.js](https://nodejs.org) 24 for the first command.

```bash
git clone https://github.com/Alsdrouf/archipelago-web-ui.git
cd archipelago-web-ui
npm run setup
docker compose up --build
```

Open http://localhost:3000. Games connect to port 28000.

`npm run setup` makes a `.env` file with random passwords. The admin's is there too, as
`ADMIN_PASSWORD`. Without Node.js, copy `.env.example` to `.env` and fill it in.

## Run it on a server

1. Get the code and make the `.env` file, as above.
2. Set `SITE_URL` in `.env` to the address that people will open, such as
   `https://hints.example.com`.
3. Start it:

   ```bash
   docker compose -f docker-compose.prod.yml up --build --detach --wait
   ```

4. Put a reverse proxy with HTTPS in front of it. By default, only the server itself can
   open the website, at http://localhost:3000.
5. Open the port of the room, 28000, in the firewall. Games connect to it directly.

If Traefik already runs on the server, follow [Behind Traefik](#behind-traefik) instead of
steps 3 to 5.

**The reverse proxy** has to pass on the `Host` header, and add the visitor's address to
`X-Forwarded-For`. That address limits how often someone can try passwords. Caddy and
Traefik do both by themselves. With `X-Forwarded-Proto` too, which they also add, the cards
that Discord shows under links get their picture over HTTPS. Without a proxy, visitors can make up an address, so only
open the website directly in a network that you trust.

**With Cloudflare** or a similar service in front of the website, set `ROOM_DOMAIN` to a
name that leads to the server itself, as games don't go through it.

**HTTPS:** once `SITE_URL` starts with `https://`, browsers remember for half a year to only
open this name with HTTPS, on any port. Other names under it aren't affected.

## Settings

They go in the `.env` file. Start the website again after changing them.

### Required

| Setting             | Use                                                                 |
| ------------------- | ------------------------------------------------------------------- |
| `SITE_URL`          | The address that people open, such as `https://hints.example.com`   |
| `AUTH_SECRET`       | Random text, at least 32 characters. Changing it signs everyone out |
| `INTERNAL_SECRET`   | Other random text, at least 32 characters                           |
| `POSTGRES_PASSWORD` | Letters and digits. Only used when the database is first made       |
| `ADMIN_PASSWORD`    | At least 10 characters. Only used when the database is first made   |

`npm run setup` fills in all of them but `SITE_URL`.

### Optional

| Setting               | Default       | Use                                                       |
| --------------------- | ------------- | --------------------------------------------------------- |
| `ROOM_DOMAIN`         | As `SITE_URL` | Where games connect. It must lead straight to this server |
| `ROOM_PORT`           | `28000`       | The port where games connect                              |
| `ROOM_SLEEP_MINUTES`  | `120`         | When an unused room goes to sleep. `0` is never           |
| `ROOM_MEMORY_MB`      | `512`         | The most memory for the room                              |
| `GENERATOR_MEMORY_MB` | `2048`        | The most memory for making a game, one at a time          |
| `WEB_PORT`            | `3000`        | The port of the website on the server                     |
| `WEB_BIND`            | `127.0.0.1`   | `0.0.0.0` lets other computers open the website directly  |

Changing the domain or port of the room doesn't change files that players already have.

**Encryption for games:** without Traefik, games connect without it, as to most servers that
people host themselves. To offer it, mount a certificate in the `gateway` service and set
`ROOM_CERT` and `ROOM_CERT_KEY` to its files. The website's own pages reach the room through
the website, so they don't need this.

## Behind Traefik

`docker-compose.traefik.yml` puts the website and the room behind a Traefik that already
runs on the server. Games then connect encrypted, on the same port as websites, so no other
port has to be open. Traefik gets the certificates and renews them.

1. Make two names lead to the server, one for the website and one for the room.
2. Set them in `.env`:

   ```ini
   SITE_URL=https://hints.example.com
   SITE_DOMAIN=hints.example.com
   ROOM_DOMAIN=room.example.com
   ```

3. Set these too, if they are called otherwise in your Traefik:

   ```ini
   TRAEFIK_NETWORK=traefik
   TRAEFIK_ENTRYPOINT=websecure
   TRAEFIK_CERT_RESOLVER=myresolver
   ```

4. Start it with both files:

   ```bash
   docker compose -f docker-compose.prod.yml -f docker-compose.traefik.yml up --build --detach --wait
   ```

Players connect to `room.example.com:443`. Set `ROOM_PUBLIC_PORT` if Traefik uses another
port. A game that can't use encryption can't connect this way. Each address can have 50
connections to the room at once.

**With another reverse proxy**, send the room's name to the `gateway` service with
WebSockets allowed, and set `ROOM_PUBLIC_PORT` and `ROOM_BEHIND_PROXY=true` yourself.

## Update

```bash
git pull
docker compose -f docker-compose.prod.yml up --build --detach --wait
```

With Traefik, use both files as above. A room that runs goes on during the update, but
players have to reconnect. New features of the room itself start once the admin restarts it.

## Back up

The database has the admin's password, the players' settings and the logs. To save it:

```bash
docker compose -f docker-compose.prod.yml exec db pg_dump -U archipelago archipelago > backup.sql
```

The games and their progress are in the `rooms` volume. The website also makes its own
backups of a room's progress there. See [Host a game](features/hosting.md#backups).

## Stop

```bash
docker compose -f docker-compose.prod.yml down
```

This leaves a room that runs as it is, so stop the room on the website first. Adding
`--volumes` deletes every game and all settings.

## Get back in as the admin

If the password or the phone for two-step sign-in is lost, this makes the password
`ADMIN_PASSWORD` from `.env` again, and removes two-step sign-in and the passkeys:

```bash
docker compose -f docker-compose.prod.yml exec api node dist/src/reset-admin.js
```

Leave out `-f docker-compose.prod.yml` if you started it without.

## Published images

GitHub Actions tests the API and publishes the images on every push to `main`:

| Image                                           | What it is                      |
| ----------------------------------------------- | ------------------------------- |
| `ghcr.io/alsdrouf/archipelago-web-ui`           | The website                     |
| `ghcr.io/alsdrouf/archipelago-web-ui-api`       | The API, the runner and gateway |
| `ghcr.io/alsdrouf/archipelago-web-ui-room`      | A room                          |
| `ghcr.io/alsdrouf/archipelago-web-ui-generator` | What makes games                |

They are tagged `latest`. A Git tag such as `v1.2.0` also publishes `1.2.0` and `1.2`. The
website's image also runs alone. See [Install only the website](#install-only-the-website).
