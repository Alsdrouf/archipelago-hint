# The admin

> This needs the full stack. See
> [Website only, or full stack?](../installation.md#website-only-or-full-stack)

There is one admin, who manages the room and the games. Players don't sign in.

## Sign in

Use the round button at the top right, then "Admin sign-in".
The password comes from `ADMIN_PASSWORD` in `.env` when the website
first starts. Changing it there later changes nothing.

"Password and passkeys" in the admin's menu has:

- **Password**, to change it.
- **Two-step sign-in**, which also asks for a code from an authenticator app. It comes with
  backup codes.
- **Passkeys**, which use a fingerprint, a face or a PIN instead. They need HTTPS and a name,
  or `localhost`, and stop working when the name in `SITE_URL` changes. Adding or removing one
  needs a sign-in from the last 24 hours.

If you lost the password or the phone, see
[Get back in as the admin](../installation.md#get-back-in-as-the-admin).

## Logs

"Logs" in the admin's menu has everything important that happened:

- rooms, games, files and the settings and passwords of players
- sign-ins and wrong passwords, with the visitor's address and browser
- problems, such as a room that crashed or a game that couldn't be made

Click a name for its details. What was deleted since is crossed out. The logs never have
passwords, and forget everything after 180 days.

The search works like [the one of the hints](hints.md#search):

```
who: admin and not about: security
```

It knows `who`, `what`, `about`, `isProblem`, `name` and `detail`.

**Each room has its own logs too**, in its "Logs" tab, and in the window of a kept game. They
have the settings that players added, changed and removed, what the admin did, and the last
2,000 commands that players typed with `!`. They are deleted with the room.
