# Contributing to mitten

Thanks for helping. This page gets you from a fresh clone to a green pull request. How the system
fits together is in [docs/architecture.html](docs/architecture.html), and the words the code uses are
in [docs/concepts.md](docs/concepts.md).

## Prerequisites

- **Node.js 24.22.2** and **pnpm 11.1.3**, the exact versions in `package.json`'s `engines` and
  `.node-version`. With Corepack, `corepack enable` picks up the pinned pnpm.
- **Docker**, for Postgres and Redis.
- Use pnpm only. npm and yarn ignore the workspace settings in `pnpm-workspace.yaml`.

## First run

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Generate the Prisma client and build the shared packages. The bot reads `@mitten/db` and
   `@mitten/wire`, and the console `@mitten/wire`, from their compiled `dist/`, so typecheck and
   tests fail with `Cannot find module '@mitten/db'` until this has run:

   ```bash
   pnpm build:packages
   ```

3. Configure. The defaults in `.env.example` already match the local Postgres and Redis; fill in
   Slack and at least one provider ([Slack](docs/slack-app-setup.md),
   [GitHub](docs/github-app-setup.md), [GitLab](docs/gitlab-setup.md)):

   ```bash
   cp .env.example .env
   ```

4. Start Postgres and Redis, apply migrations, and run the bot with reload on save:

   ```bash
   pnpm dev
   ```

   ```bash
   pnpm --filter @mitten/bot db:migrate
   ```

   The bot listens on <http://localhost:7060>. Slack and the git hosts need to reach it over HTTPS,
   so for end-to-end testing put a tunnel in front of port 7060 and use the tunnel's URL as
   `YOUR_HOST` in a Slack app of your own, and as `BASE_URL`. A tunnel with a fixed domain saves
   re-registering the URLs on every restart; see the
   [GitHub setup notes](docs/github-app-setup.md#setup-notes). Use a separate test workspace; never
   point a development bot at a production Slack app.

The admin console runs with `pnpm dev:console` on <http://localhost:7061>; signing in to it
locally may need a second tunnel, see [docs/console.md](docs/console.md#run-it-locally). The landing page runs with `pnpm dev:site` on
<http://localhost:7062>; `pnpm --filter @mitten/site build` writes it as static HTML to
`apps/site/out/`, and the live site is hosted on Vercel.

## Useful commands

| Command | Does |
| --- | --- |
| `pnpm dev` | Postgres and Redis in Docker (`docker-compose.dev.yml`), then the bot with `tsx watch` |
| `pnpm dev:console` | The console's Next dev server |
| `pnpm dev:site` | The landing page's Next dev server on :7062 |
| `pnpm --filter @mitten/bot db:migrate` | Apply pending migrations |
| `pnpm --filter @mitten/bot db:migrate:dev` | Create a migration from a schema change, and apply it |
| `pnpm --filter @mitten/bot db:reset` | Drop and recreate the local database |
| `pnpm --filter @mitten/db db:generate` | Regenerate the Prisma client, after any change to `schema.prisma` |
| `pnpm --filter @mitten/bot db:studio` | Browse the database |

To check that the bot token can post to a channel, outside the bot:

```bash
CHANNEL=C0123456789 pnpm --filter @mitten/bot exec tsx scripts/test-slack.ts
```

## Checks

CI runs these on every pull request and every push to `main`, and a release runs them again before
publishing. Run them
before you push:

```bash
pnpm check:fix
```

```bash
pnpm verify
```

```bash
pnpm build
```

`pnpm verify` builds the shared packages, then runs format, lint, typecheck (the operator scripts
in `apps/bot/scripts/` too) and the tests: everything CI does except the final build.

`pnpm check:fix` runs oxlint with fixes and oxfmt; CI runs the same tools without fixing
(`pnpm check`). oxfmt leaves Markdown alone, so keep `.md` files tidy by hand.

VS Code users can copy `.vscode.example/` to `.vscode/` (gitignored) for format-on-save with oxfmt:

```bash
cp -R .vscode.example .vscode
```

## Conventions

The rules that keep the codebase consistent are in [CLAUDE.md](CLAUDE.md) and, by area, in
[`.claude/rules/`](.claude/rules/). They are written for both people and coding agents. The ones you
will meet first:

- Never read `process.env` outside `apps/bot/src/config/index.ts`; read `config.*`.
- Code outside `apps/bot/src/providers/` never imports a provider SDK or an adapter's internals; it
  talks to `ProviderAdapter`. `providers/__tests__/import-fence.test.ts` enforces it.
- Log with `logger` from `@/utils/logger`, passing the `Error` itself and flat context keys;
  `utils/__tests__/logging-convention.test.ts` enforces it.
- Every file name is kebab-case; oxlint enforces it.
- New behavior comes with tests in a `__tests__/` folder beside the code (`*.test.ts`).

`docs/solutions/` holds write-ups of problems already solved. Search it before changing an area it
covers.

## Adding a provider

Bitbucket, Gitea or another host goes behind the same `ProviderAdapter` as GitHub and GitLab. The
checklist, from the enum to the shared contract suite, is in
[`.claude/rules/providers.md`](.claude/rules/providers.md#add-a-provider). Webhook fixtures must
be copied from the provider's documentation, never written from memory.

## Commits and pull requests

- Commit messages follow `type(scope): description`, with `type` one of `feat`, `fix`, `docs`,
  `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. For example:
  `fix(gitlab): ignore system notes on merge requests`.
- Keep a pull request to one change, and say in its description what it changes and how you tested
  it.
- Changes to setup, env vars or commands update the matching doc in `docs/` and the env table in
  `README.md` in the same pull request.
- A new or changed user-facing feature adds or updates its rows in
  [docs/regression-checklist.md](docs/regression-checklist.md).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
