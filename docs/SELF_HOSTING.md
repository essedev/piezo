# Self-hosting piezo

piezo runs on your own computer with Docker and Chrome, nothing else to run: the page, the backend with its MCP server, and a Postgres database, in one Compose file, [`compose.selfhost.yml`](../compose.selfhost.yml).

## Start

You need Git, [Docker](https://docs.docker.com/get-docker/) (Docker Desktop, OrbStack, or Docker Engine with the Compose plugin) and Chrome: piezo uses Web MIDI and low-latency audio as Chrome offers them, and other browsers are not supported.

```bash
git clone https://github.com/essedev/piezo.git
cd piezo
docker compose -f compose.selfhost.yml up -d --wait
```

Then open http://localhost:4696.

The images are downloaded from the releases. When there is no published image for the version you ask for, Compose prints an error from the registry (`denied` or `not found`) and goes on to build it from the checkout, compiling the audio engine and its compiler: expect several minutes and about 7 GB of free disk the first time.

The stack comes back by itself after a restart of the computer, as long as Docker starts. `docker compose -f compose.selfhost.yml down` stops it and keeps your data; the same `up` starts it again.

If port 4696 is taken, pick another one in a file named `.env` next to `compose.selfhost.yml`:

```bash
PIEZO_PORT=8080
```

The address becomes http://localhost:8080. Every setting below goes in the same file, and `up -d --wait` applies it.

| Setting | Default | What it is |
|---------|---------|------------|
| `PIEZO_PORT` | `4696` | The port on this computer |
| `PIEZO_URL` | `http://localhost:<port>` | The address people open, when it is another one ([HTTPS on a domain](#https-on-a-domain)) |
| `PIEZO_VERSION` | `latest` | A release to stay on, like `1.2.0` |
| `PIEZO_BACKEND` | `slim` | `clap` adds the [search by description](#search-by-description-clap) |

## The first account

A new piezo has no accounts, and the page offers to create the first one: name, email, a password of at least 12 characters. The email is only the name you log in with, nothing is ever sent to it.

This happens once. As soon as an account exists the page shows the login, and registration stays closed even if that account is deactivated. Other accounts, and forgotten passwords, go through a command:

```bash
docker compose -f compose.selfhost.yml exec backend python -m app.users.cli create --email bob@example.com --name Bob
docker compose -f compose.selfhost.yml exec backend python -m app.users.cli set-password --email ada@example.com
```

Each account has its own patches, moments and songs.

## Connect an MCP client

piezo is also an MCP server: an agent can read and change the patch you have open, compose songs and propose drafts. With Claude Code:

```bash
claude mcp add --scope user --transport http piezo http://localhost:4696/mcp
```

`--scope user` makes it available in every project of yours, not only in the folder you run the command from.

Then run `/mcp` inside Claude Code and choose piezo: the browser opens, you log in and approve what the client may do. Connected clients are listed in the page, where you can revoke them.

Any other client works if it speaks MCP over Streamable HTTP and supports OAuth: give it the same address, `http://localhost:4696/mcp`. It must run on this computer: a client that lives in the cloud cannot reach `localhost`, and needs [a domain](#https-on-a-domain).

Use exactly the address the page has. `127.0.0.1` in place of `localhost` is refused by the MCP server, which answers only to its own name.

## Update

[Back up](#back-up-and-restore) first: an update may change the database, and there is no way back to an older version without a backup.

With the published images:

```bash
git pull
docker compose -f compose.selfhost.yml pull
docker compose -f compose.selfhost.yml up -d --wait
```

With images built on your computer:

```bash
git pull
docker compose -f compose.selfhost.yml up -d --wait --build
```

Database changes are applied during `up`, before the new backend starts.

## Back up and restore

Everything you make lives in the database: accounts, patches, moments with their audio, songs. A backup is one file:

```bash
docker compose -f compose.selfhost.yml exec db pg_dump -U piezo -Fc -f /tmp/piezo.dump piezo
docker compose -f compose.selfhost.yml cp db:/tmp/piezo.dump piezo.dump
```

Keep it private: it holds your account, with the password hashed.

To restore it, on this computer or on another one, start piezo at the same version or a newer one, then replace its database. **This erases what that piezo contains**:

```bash
docker compose -f compose.selfhost.yml up -d --wait
docker compose -f compose.selfhost.yml stop proxy backend
docker compose -f compose.selfhost.yml cp piezo.dump db:/tmp/piezo.dump
docker compose -f compose.selfhost.yml exec db dropdb -U piezo --force piezo
docker compose -f compose.selfhost.yml exec db createdb -U piezo piezo
docker compose -f compose.selfhost.yml exec db pg_restore -U piezo -d piezo --exit-on-error /tmp/piezo.dump
docker compose -f compose.selfhost.yml up -d --wait
```

The database password is not part of the backup and does not need to be: each installation generates its own on the first start, in a Docker volume, and only its containers read it.

## Search by description (CLAP)

An agent can search your moments and songs by what they sound like ("a dark drone with slow movement") and by likeness, and measure how close a sound is to an intention. That takes [CLAP](https://huggingface.co/laion/clap-htsat-unfused), a model of about 620 MB that also holds about 700 MB of memory while it is in use. The default image does not have it: everything else works, the page says that the search is off, and the MCP tools that need it say so too.

To add it, put this in `.env`:

```bash
PIEZO_BACKEND=clap
```

then start again and compute what is missing for the sounds you already have:

```bash
docker compose -f compose.selfhost.yml up -d --wait
docker compose -f compose.selfhost.yml exec backend python -m app.render.cli embed-missing
```

Without a published image this build also exports the model, which downloads a few gigabytes. To go back, remove the line and start again: nothing is lost.

## HTTPS on a domain

By default piezo answers only on this computer. To use it from elsewhere, or from an MCP client in the cloud, it needs a domain with HTTPS: over plain HTTP a browser refuses the audio threads to any address other than `localhost`.

1. Create the first account before you expose anything: until it exists, whoever arrives first can create it.
2. Put the public address in `.env`, without a path, and run `up -d --wait`:

   ```bash
   PIEZO_URL=https://piezo.example.com
   ```

   It is the address the login accepts, the one MCP clients are sent to, and what makes the session cookie travel only over HTTPS.
3. Point an HTTPS proxy on the same machine to the local port. With [Caddy](https://caddyserver.com), which also gets the certificate:

   ```
   piezo.example.com {
       reverse_proxy 127.0.0.1:4696
   }
   ```

Another proxy has to do what Caddy does by itself: pass the `Host` header unchanged, let WebSockets through (`/ws`), not buffer responses (`/mcp`), and add the visitor's address to `X-Forwarded-For`, which the limit on failed logins counts by.

From then on use only the public address, on that computer too. MCP clients connected to the old address must be added again with the new one, `https://piezo.example.com/mcp`.

## Uninstall

This removes piezo **with everything you made in it**; take a [backup](#back-up-and-restore) if you may want it back:

```bash
docker compose -f compose.selfhost.yml down --volumes
docker image rm $(docker image ls -q ghcr.io/essedev/piezo-selfhost)
```

Without `--volumes` the data stays, and a later `up` finds it again. If the images were built on your computer, `docker builder prune` frees the build cache too, that of your other projects included.
