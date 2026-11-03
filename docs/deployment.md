# Deployment

mitten ships as a Docker image, `ghcr.io/hungdoansy/mitten`, and runs next to Postgres and Redis.
The optional admin console is a second image, `ghcr.io/hungdoansy/mitten-console`.
[`docker-compose.yml`](../docker-compose.yml) is the whole deployment; anything that runs containers
can run the same pieces.

## With Docker Compose

1. Set up Slack and at least one provider: [Slack](slack-app-setup.md), [GitHub](github-app-setup.md),
   [GitLab](gitlab-setup.md).
2. Copy the example env and fill it in. Every variable is described in place.

   ```bash
   cp .env.example .env
   ```

3. Start it:

   ```bash
   docker compose up -d
   ```

   To build from this checkout instead of pulling from GHCR, uncomment the `build:` blocks in
   `docker-compose.yml` (one for the bot, one for the console) and run
   `docker compose up -d --build`.

Compose starts four services:

| Service | Does |
| --- | --- |
| `postgres` | Postgres 15, data in the `postgres_data` volume |
| `redis` | Redis 7 with append-only persistence, data in `redis_data` |
| `migration` | Runs `pnpm run db:migrate` once against Postgres, then exits |
| `app` | The bot on port 7060; starts only after `migration` exits 0 |

`app` and `migration` share the image and `.env`. Compose sets `DATABASE_URL`, `REDIS_URL` and
`NODE_ENV=production` itself, so the localhost URLs in `.env` (used by the `db:*` scripts on your
machine) do not leak into the containers.

The optional [admin console](console.md) is a fifth service, started with
`docker compose --profile console up -d`.

Check it is up:

```bash
curl -fsS localhost:7060/health
```

## Who sees what

mitten reads every PR with its own GitHub App or GitLab token. Once a PR is tracked, its title,
pushes, comments and reviews are posted to the channel, and **everyone who can read the channel
sees them, whether or not they can open the repository.** Install the App only on repositories the
workspace's members may read, or accept that tracking a private PR shares it with the channel.

So mitten limits where it works and who can track. These defaults apply with or without the
[admin console](console.md); without it, they are fixed:

| | Starts |
| --- | --- |
| A channel mitten is invited to | on |
| A channel shared with another organization (Slack Connect) | off, until an admin turns it on |
| Full members | can track |
| Guests (single- and multi-channel) | cannot track, until an admin turns them on |
| People from other organizations | cannot track, until an admin turns them on |

With the console, each default is a setting on its **Settings** page, and an admin can switch any one
channel (**Channels**) or person (**Users**); a switch beats the default. When mitten is off in a
channel, nothing is tracked there and its posts are dropped. When someone may not track, they are
told once, privately. Either way, people can still stop the PRs they started.

- **A channel that becomes shared** with another organization is turned off at once, whatever an
  admin set: its audience changed. Its trackings stay; turn the channel back on to resume them, or
  stop them from **Pull requests**.
- **Approvals.** With **DM admins when something needs approval** on (the default), every console
  admin who has signed in gets one Slack DM when a channel starts off and when a guest or someone
  from another organization is refused. Set `CONSOLE_URL` on the bot so the DM links to the page
  that acts on it.
- Channels mitten was already in when this shipped started on.

## TLS

Slack, GitHub and GitLab only call HTTPS URLs, so mitten sits behind a reverse proxy that
terminates TLS. Any proxy works. With [Caddy](https://caddyserver.com), which fetches certificates
on its own, the whole config is:

```
mitten.example.com {
	reverse_proxy localhost:7060
}

console.example.com {
	reverse_proxy localhost:7061
}
```

Cap request bodies at the proxy too, so an unsigned request is turned away before it reaches the
bot. mitten itself refuses Slack bodies over 1 MB and webhook bodies over 5 MB; in Caddy, add
`request_body { max_size 5MB }` inside the `mitten.example.com` block (nginx: `client_max_body_size 5m;`).
The proxy must pass Slack's `Content-Length` through: mitten answers 411 to a body forwarded chunked
on `/slack` (nginx with `proxy_request_buffering off` does that), which breaks every Slack request.

The public URL is what goes into `YOUR_HOST` in the Slack manifest, the webhook URLs and `BASE_URL`.

## Migrations

The image never migrates on its own. Compose runs the `migration` service before `app` on every
`up`. A failed migration leaves `app` stopped; read the reason with `docker compose logs migration`.

Without Compose, run the same image with the command `pnpm run db:migrate`, as a one-shot job or init
container, before the new version starts. It needs only `DATABASE_URL`.

## Image tags

Each release tag `vX.Y.Z` publishes both images, for `linux/amd64` and `linux/arm64`:

| Tag | Moves |
| --- | --- |
| `X.Y.Z` | never |
| `X.Y` | to each patch release |
| `latest` | to every release |

Compose uses `latest` unless `MITTEN_VERSION` is set, which pins both images. Pin a version in
production:

```bash
MITTEN_VERSION=1.0.0 docker compose up -d
```

## Upgrading

```bash
docker compose pull
```

```bash
docker compose up -d
```

`migration` applies any new migrations, then `app` restarts on the new image. Read the release notes
for env changes first; a new required variable stops boot with a message naming it.

## Backups

**Postgres holds everything durable**: trackings, linked accounts (tokens encrypted with
`ENCRYPTION_KEY`) and the delivery log. Back it up:

```bash
docker compose exec -T postgres pg_dump -U mitten mitten > mitten.sql
```

Restore into an empty database:

```bash
docker compose exec -T postgres psql -U mitten mitten < mitten.sql
```

Keep `ENCRYPTION_KEY` with the backup. Without it, restored linked accounts cannot be decrypted and
people must link again.

**Redis holds queues and short-lived state**: pending deliveries, the markers that stop a redelivered
webhook from posting twice, OAuth states, cached GitHub tokens and rate-limit slots. Losing it drops
updates that were still queued and may repeat a "link your account" hint; nothing permanent is lost.

## Running more than one replica

Safe. Webhook jobs dedupe by delivery body, each post checks a delivered marker in Redis before
sending, and the per-channel rate limit lives in Redis, so replicas share one budget. There is no
leader and no in-process schedule that would run twice.

With Compose, `--scale app=2` collides on the fixed host port. Remove `ports` from `app` and point the
proxy at the service through Docker's network instead.

## Health, logs, shutdown

| Endpoint | Answers |
| --- | --- |
| `GET /health` | 200 when Postgres and Redis both answer, else 503, with each one's up or down. Use this as the probe |

It is public, so it says nothing more. Queue counts, failed jobs and when each host last called are
on the console's Health page, behind its sign-in.

Logs go to stdout, as JSON when `NODE_ENV=production` (the image's default). `LOG_LEVEL=debug` adds
every Prisma query, without parameters.

On `SIGTERM`, mitten stops taking requests, gives in-flight ones up to 5 seconds, closes its queues,
then exits. The image runs `node` as PID 1 so the signal arrives; Compose's default 10-second stop
timeout is enough.
