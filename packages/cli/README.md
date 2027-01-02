# @shp/cli

`pnpm shp <command>` (Node 26+, runs the TypeScript directly). All Cloudflare work is `wrangler` calls through the `Runner` interface in `src/runner.ts`; `src/fake-cloud.ts` is an in-memory account for the tests and `--dry-run`.

| Command | Does |
|---|---|
| `shp setup --domain apps.example.com [--zone example.com] [--rotate-key] [--new-token]` | D1 `shp-gateway`, migrations, `IDENTITY_PRIVATE_KEY` (kept unless `--rotate-key`), `BETTER_AUTH_SECRET`, `SETUP_TOKEN`, deploy |
| `shp setup --workers-dev [--subdomain <name>]` | the same without a domain (see "workers.dev mode"); cannot be combined with `--domain` |
| `shp install <release URL \| app dir \| shp-app.tar.gz> [--use-d1 B=name] [--use-r2 B=name] [--use-kv B=title]` | resources, migrations, app Worker `shp-<id>`, registry rows, gateway redeploy (workers.dev mode: then the entry Worker `<id>`) |
| `shp deploy [dir]` | `install` from a built app directory. `apps/stagekit` works as is after `pnpm --filter @stagekit/web build` (`build/server` becomes `worker/`, `build/client` becomes `worker/client/`) |
| `shp delete <id> [--purge]` | (workers.dev: delete the entry Worker,) unregister, redeploy gateway, delete the Worker; `--purge` also deletes D1/R2/KV named `shp-<id>--<binding>`, never adopted ones |
| `shp signup enable <app-id> --terms-url <URL> --privacy-url <URL> --terms-version <version>` | let anyone with a Google account sign up for a space of their own in the app. Refuses an app whose manifest lacks `spaces: true`, `access: "members"` or `admin`, and a gateway without the secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` ([how to set them](../../docs/deploy.md#google-で会員登録を受け付ける)). Run it again to change the URLs or the version |
| `shp signup disable` | nobody new can sign up; those who did still sign in with Google |
| `shp reset-password <email>` | new one-time password for an operator (printed once); ends their sessions |
| `shp domain add <app-id \| gateway> <hostname>` | Custom Domain for an app or the gateway, which then stops answering on workers.dev: validates the hostname, refuses one owned by another app, refuses one that already has a DNS record or belongs to another Worker (see "Routing and DNS"), deploys the gateway with route `{ pattern, custom_domain: true }`, then inserts the `app_hosts` row (kind `custom`), or for the gateway saves `gatewayHost` in the setting `placement`. Repeating converges |
| `shp domain add <app-id> <hostname> --public` | the same for a public-only host: the app's public pages and nothing else, no admin or sign-in (`app_hosts.public_only`). Protected paths there redirect to the app's main host, and the app gets the name in `x-shp-public-host`. It does not take the app off workers.dev. Repeating the command with or without `--public` sets the mark |
| `shp domain remove <hostname>` / `shp domain list [app-id \| gateway]` | drop the row and route, redeploy; removing an app's last domain that is not public-only brings workers.dev back / list custom hosts, marking public-only ones `public` |
| `shp release [dir] [--version v] [--out file]` | write `shp-app.tar.gz` |

`--home <dir>` moves the directory for generated files (default `<repo>/.shp`, gitignored). `--dry-run` prints every wrangler command and runs it against an in-memory fake account. That account starts from the real settings and adopted resources, which are only read; if they cannot be read (not logged in, offline) it says so and starts empty. Nothing is carried from one dry run to the next.

## workers.dev mode

For an account with no domain, or with one that is given to each app by `shp domain add`. `workers.dev` hostnames cannot be routed to another Worker, so:

- the gateway deploys as `shp-gateway` with `workers_dev: true`, no routes, and `GATEWAY_HOST = gateway.<subdomain>.workers.dev`. That URL is an entry Worker named `gateway`, like the ones for apps below. `shp-gateway.<subdomain>.workers.dev` redirects to it (`GATEWAY_OLD_HOST`). If the account already has a Worker `gateway` that shp did not create, the command stops before it deploys the gateway. The `settings` row `gateway_entry` records that the Worker is ours;
- each app `<id>` gets, besides its app Worker `shp-<id>` (`workers_dev: false`), an entry Worker named `<id>` (`workers_dev: true`) whose whole code is `env.GATEWAY.fetch(request)` (`src/entry-worker.ts`; `GATEWAY` is a service binding to `shp-gateway`). The request goes through unchanged, so the gateway sees the Host `<id>.<subdomain>.workers.dev` and finds the app in `app_hosts` (kind `subdomain`). Checked with a local multi-config `wrangler dev` (entry -> gateway -> app all saw the same Host);
- install order: app Worker, registry rows and gateway (service bindings), then the entry Worker. `shp delete` removes the entry Worker first;
- the subdomain is read from the URL `wrangler deploy` prints (wrangler has no command that shows it): the first `setup --workers-dev` deploys the gateway once to learn it, then deploys again with `GATEWAY_HOST`. `--subdomain` skips the first deploy. The account must already have a workers.dev subdomain registered;
- app ids starting with `shp-` are refused (the entry Worker `<id>` would collide with `shp-gateway` or an app Worker);
- `shp domain add` works here too (custom domains need a zone on the account), but not for `*.workers.dev` hosts;
- an app with a custom domain that is not public-only has no entry Worker and no `subdomain` row, and the gateway with one deploys with `workers_dev: false` and no entry Worker. The row (for the gateway, `gateway_entry`) marks the entry Worker as ours, so a Worker with that name is deleted only while the row exists. An app that got its domain from an older version loses its entry Worker on the next `shp install` or `shp deploy`.

## Adopting existing resources

`shp install ... --use-d1 DB=stagekit --use-r2 MEDIA=stagekit-media` makes the app's bindings use those resources instead of `shp-<id>--<binding>`. The resources must exist and the app must declare the binding. The choice is saved in the gateway D1 (table `adoptions`) and used by later installs, from any machine, without the flags. Adopted resources are never created, and `delete --purge` prints that it kept them.

## State

Everything the CLI remembers is in the gateway's own D1 `shp-gateway`, so another machine or CI needs only access to the Cloudflare account:

- table `settings`: `placement` (`domain` + zone, or `workers-dev` + subdomain and the gateway's custom domain) and `public_keys` (identity public keys, newest first), and `signup` while sign-ups are open;
- table `adoptions`: one row per adopted binding.

`shp setup` creates the database and writes the settings; every other command reads them and fails with "run `shp setup` first" when they are not there. The D1 id is not stored: it is looked up by name on each run.

`shp setup --rotate-key` redeploys every installed app from its package on this machine, so it refuses to run unless each installed version is there (`shp install` it first).

## Generated files (all under `.shp/`)

- `gateway/db.json`: a config with only the gateway D1, for migrations and SQL.
- `gateway/wrangler.json`: the tracked `apps/gateway/wrangler.jsonc` with the real D1 id, `services` rebuilt from the registry, and the route.
- `apps/<id>/`: the staged package, `worker/wrangler.shp.json` (the config that is deployed) and, in workers.dev mode, `entry/` (the entry Worker).

## Routing and DNS

The gateway is attached with the route `*.<domain>/*` (zone `--zone`, default the last two labels of the domain). Custom Domains do not accept wildcards, and wrangler cannot create DNS records, so the zone needs a proxied wildcard record (for example `AAAA *.apps 100::`). 
Custom domains (`shp domain add`) are routes `{ pattern: "<hostname>", custom_domain: true }` rebuilt from `app_hosts` (kind `custom`) on every gateway deploy, so `install`, `delete` and `domain remove` keep them in step. Without a terminal, `wrangler deploy` replaces an existing DNS record, or takes the hostname from another Worker, without asking. So `domain add` first calls the preview endpoint that wrangler reads before its own prompt (`POST .../workers/scripts/shp-gateway/domains/changeset`) with the credentials from `wrangler auth token`, and stops when it reports a conflict or fails, for example because the zone is not on the account. With several accounts, set `CLOUDFLARE_ACCOUNT_ID`. The deploy runs before the row is inserted, so a failed deploy leaves no row. The hostname must be lowercase, bare, and outside the apps domain.

## Deploying on push (GitHub Actions)

`.github/workflows/ci.yml` has a `deploy` job that runs `pnpm shp deploy apps/stagekit` after the tests pass on a push to `main`. It is off until you turn it on, so a fork never tries to deploy with secrets it does not have.

1. Run `pnpm shp setup ...` and `pnpm shp install ...` (or `deploy`) once from your machine.
2. In your repository, add the secrets `CLOUDFLARE_API_TOKEN` (template "Edit Cloudflare Workers", plus D1 Edit and R2 Edit) and `CLOUDFLARE_ACCOUNT_ID`.
3. Add the repository variable `SHP_AUTO_DEPLOY` = `true`.

`shp setup` and `shp domain` stay manual.
