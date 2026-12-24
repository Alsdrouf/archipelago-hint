# Install with an AI assistant

An assistant that can run commands, such as [Claude Code](https://claude.com/claude-code),
can set up the server with you. Open it on the server, or on a computer that can reach the
server with SSH, and send it this:

> Install Archipelago Web UI on this server with me. Follow
> https://github.com/Alsdrouf/archipelago-web-ui/blob/main/docs/installation-with-ai.md

It asks you a few questions first. You fill in passwords yourself, and it doesn't need to
see them.

---

# Instructions for the assistant

The rest of this page is for you, the assistant. The user asked you to install Archipelago
Web UI. Do it step by step, and check each step before the next one.

## Rules

- **Secrets stay with the user.** Never print `.env`, `docker compose config` or the
  variables of a container, as they show passwords. Never ask for a password in the chat. To
  see which settings are there, only list their names:

  ```bash
  grep -oE '^[A-Z_]+=.' .env | cut -d= -f1
  ```

- **Ask before you change anything outside of the project's folder**: installing Docker or
  Node.js, the firewall, DNS, an existing reverse proxy, or stopping something that uses a
  port. Say what you will change and why.
- **Never delete data.** Don't use `down --volumes`, `docker volume rm` or
  `docker system prune`. The volumes hold every game.
- **Don't replace an existing `.env`.** Changing `POSTGRES_PASSWORD` once the database
  exists locks the website out of it.
- **Don't expose more than needed.** The runner controls Docker. Never publish the ports of
  `api`, `runner` or `db`, and leave `WEB_BIND` alone unless the user wants the website in
  a trusted network without a proxy.

## 1. Look at the server

```bash
uname -a; docker --version; docker compose version; node --version; git --version
free -m; df -h .
docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}'
ss -ltn
```

You need:

- Linux containers in Docker, with Compose 2.24 or newer for `docker-compose.traefik.yml`.
- Memory for making a game, up to 2 GB by default. `GENERATOR_MEMORY_MB` lowers it.
- Ports 3000 and 28000 free on the server, or others for `WEB_PORT` and `ROOM_PORT`.
- Node.js 24 only for `npm run setup`. Step 3 shows how to do without.

Look for a reverse proxy among the containers and services, such as Traefik, Caddy or nginx.

## 2. Ask the user

**Website only, or full stack?** Ask this first. Do they want to host games here, or only use
the hint tools with rooms that run elsewhere, such as on archipelago.gg? See
[the comparison](installation.md#website-only-or-full-stack).

- **Website only:** follow [Install only the website](installation.md#install-only-the-website)
  instead of steps 3 and 4. It has no `.env`, no room port and no admin. Then do step 5 if
  others should open it, without the parts about the room. To check it, `/login` must answer
  200, and `/api/account` 404 with "This website doesn't host games."
- **Full stack:** go on here.

Then ask only what you couldn't find out, all at once:

1. Which address will people open? It needs a name that leads to this server.
2. If Traefik runs here: use it for the room too? That needs a second name.
3. Is a service such as Cloudflare in front of the name? Then games need another name that
   leads straight to the server.
4. Is it only for their own computer or network? Then no name and no proxy are needed.

| Situation                       | Files for `docker compose`                                 |
| ------------------------------- | ---------------------------------------------------------- |
| Only to try it on this computer | none, so `docker-compose.yml`                              |
| Server with another proxy       | `-f docker-compose.prod.yml`                               |
| Server with Traefik             | `-f docker-compose.prod.yml -f docker-compose.traefik.yml` |

Use the same files in every later command. Below, `$FILES` stands for them.

## 3. Get the code and make the settings

```bash
git clone https://github.com/Alsdrouf/archipelago-web-ui.git
cd archipelago-web-ui
npm run setup
```

`npm run setup` adds random values for what is missing in `.env`, prints none of them, and
keeps what is there. Without Node.js, this does the same for a new `.env`:

```bash
test -e .env || (
  umask 077
  for name in AUTH_SECRET INTERNAL_SECRET POSTGRES_PASSWORD ADMIN_PASSWORD; do
    echo "$name=$(openssl rand -hex 32)"
  done > .env
)
```

Then add the settings that aren't secret. [Settings](installation.md#settings) lists all of
them. For a server without Traefik:

```ini
SITE_URL=https://hints.example.com
```

With Traefik, also `SITE_DOMAIN`, `ROOM_DOMAIN`, and the names in the user's Traefik. Read
those from its own configuration, don't guess: `TRAEFIK_NETWORK` is the name of the Docker
network that it is in, `TRAEFIK_ENTRYPOINT` the entry point for HTTPS, and
`TRAEFIK_CERT_RESOLVER` its certificate resolver.

Tell the user that their password for signing in is `ADMIN_PASSWORD` in `.env`. If they want
to choose it, they change it there themselves, **before the first start**.

## 4. Start it

```bash
docker compose $FILES config --quiet
docker compose $FILES up --build --detach --wait
```

The first command only checks the settings. The second takes a while the first time, as it
builds four images. `room` and `generator` end right away with code 0. That is
normal: they only provide images.

If `--wait` still reports a failure, look at `docker compose $FILES ps --all`. It is fine
when only those two have ended.

## 5. Connect it to the outside

Skip this if it is only for this computer.

- **DNS:** each name must lead to the server. Check with `getent hosts hints.example.com`.
- **Traefik:** nothing more to do. The labels are in the file.
- **Another proxy:** send the website's name to `127.0.0.1:3000`. It must pass on `Host`, set
  `X-Forwarded-For` to the visitor's address, allow WebSockets, and let through uploads of
  65 MB. For Caddy this is enough:

  ```
  hints.example.com {
    reverse_proxy 127.0.0.1:3000
  }
  ```

  A proxy in a container can't reach `127.0.0.1` of the server. Then connect it to the
  `site` network of the project, and send the name to `web:3000`.

- **Firewall:** without Traefik, open TCP port 28000 (`ROOM_PORT`), also at the hosting
  company if it has a firewall of its own. Don't open 3000.

## 6. Check that it works

```bash
curl -fsS http://127.0.0.1:3000/api/health       # {"ok":true}. Not with Traefik
curl -fsS https://hints.example.com/api/health   # {"ok":true}, through the proxy
curl -fsS https://hints.example.com/api/account  # "room" is where games will connect
```

Without Traefik, also check from another computer that the port of the room is open:

```bash
nc -vz hints.example.com 28000
```

Then ask the user to open the website and sign in with the round button at the
top right. They can change the password
and add two-step sign-in or a passkey under "Password and passkeys".

Finish by telling them: the address, where the admin's password is, where games connect, and
how to [update](installation.md#update) and [back up](installation.md#back-up).

## When something is wrong

Start with `docker compose $FILES ps --all` and
`docker compose $FILES logs --tail 100 SERVICE`.

| What you see                                    | Likely reason                                                                                              |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `Set it in .env` when starting                  | That setting is missing or empty                                                                           |
| `port is already allocated`                     | Something else uses it. Set `WEB_PORT` or `ROOM_PORT`                                                      |
| The page opens, but has no "Room" or "Games"    | The website can't reach the API. Look at the logs of `api`                                                 |
| `password authentication failed` in `api`       | `POSTGRES_PASSWORD` was changed after the first start. Put the old one back                                |
| Signing in fails although the password is right | `SITE_URL` isn't exactly the address in the browser, or `ADMIN_PASSWORD` was changed after the first start |
| Traefik answers 404                             | `TRAEFIK_NETWORK`, `TRAEFIK_ENTRYPOINT` or `SITE_DOMAIN` doesn't match                                     |
| Games can't connect, the website works          | The port of the room is closed, or its name goes through Cloudflare. Set `ROOM_DOMAIN`                     |
| Making a game runs out of memory                | Raise `GENERATOR_MEMORY_MB`                                                                                |

If the user can't sign in anymore, see
[Get back in as the admin](installation.md#get-back-in-as-the-admin). It removes their
two-step sign-in and passkeys, so ask first.
