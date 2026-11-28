# Local backend (US-004, part 1)

WSL2 with Docker Engine/Compose v2, OpenSSL, Node 22.21.1 and pnpm 12.16.1.
Use synthetic data only. This implements the local slice of US-004 under
ADR-0012, ADR-0014, ADR-0016, ADR-0019, ADR-0022 and ADR-0023. Staging,
production and signing integration come later. Business tables and server-side
staff sessions are now implemented by US-006 and US-010/012/015.

## First start

From the repository root, choose a private directory outside **every checkout**
(no spaces or shell characters in the path). Never copy `.env.example` into a
usable configuration: its values are intentionally fake. Never print `local.env`
or run Compose `config` without `--quiet` on a secret-bearing configuration.

```sh
export LOCAL_SECRETS_DIR="$HOME/.local/state/mcr-local"
bash scripts/local-secrets.sh
export LOCAL_ENV_FILE="$LOCAL_SECRETS_DIR/local.env"
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml config --quiet
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml up -d --build --wait
curl --fail http://localhost:3001/api/health
```

The first command creates mode-600 local configuration and a one-year,
passphrase-protected, synthetic self-signed `.p12`. The parent directory is 700.
The certificate alone retains mode 644 for local container use; its private
parent prevents other host users from reaching it. Its passphrase stays in the
mode-600 external `signing-passphrase` file, not in `local.env`. The certificate
is not mounted into any service yet; the API will use it to seal PDFs in US-043.
Generation refuses to overwrite existing material. To check it independently:

```sh
bash scripts/local-signing-certificate.sh --check
```

The check opens the `.p12` with its external passphrase. A local self-signed
certificate is for development, never an assertion of trusted identity. To
renew, move the old external certificate and passphrase to protected backup,
then run `bash scripts/local-signing-certificate.sh` and repeat `--check`.

| Service        | Local URL / port                 |
| -------------- | -------------------------------- |
| API health     | http://localhost:3001/api/health |
| Mailpit web UI | http://localhost:8025            |
| Mailpit SMTP   | localhost:1025                   |
| PostgreSQL     | localhost:5432                   |
| Garage S3      | http://localhost:3900            |

Published ports bind only to loopback. Keep these ports free. PostgreSQL
17.11 provisions one application database, `mcr`, owned by `mcr`, with PUBLIC
connection privileges revoked. The API connects as restricted `mcr_runtime`,
which inherits only `mcr_api`; migrations use the owner connection. Garage 2.1.0
initializes a single-node layout, imports one externally generated API key and
creates six private app buckets repeatably. The API key has read/write access
to all six. Garage also permits object deletion through its write grant. The
initializer installs curl from the Alpine package repository at startup to
sign the S3 lifecycle request, so it needs access to that repository.

The initializer applies one enabled, bucket-wide expiration rule to
`incoming` with `Days=1`. Garage rounds object timestamps up to the next
UTC midnight and evaluates the rule in a daily scan. The one-day setting
therefore does not promise physical deletion exactly 24 hours after upload.
[Garage 2.1.0 lifecycle worker](https://git.deuxfleurs.fr/Deuxfleurs/garage/src/tag/v2.1.0/src/model/s3/lifecycle_worker.rs)

## Scaleway storage (US-006, ADR-0014 and ADR-0019)

Provision a separate private bucket set and API identity for staging and
production in Paris, for example `mcr-staging-incoming` and
`mcr-prod-incoming`. Scope each environment's API permissions to its own
buckets. Keep bucket administration with a separate identity.

| Bucket suffix       | API read | API write | API delete | Lifecycle and versioning                                |
| ------------------- | -------- | --------- | ---------- | ------------------------------------------------------- |
| `condition-photos`  | Yes      | Yes       | No         | Enable versioning                                       |
| `client-documents`  | Yes      | Yes       | Yes        |                                                         |
| `vehicle-documents` | Yes      | Yes       | Yes        |                                                         |
| `signatures`        | Yes      | Yes       | No         | Enable versioning                                       |
| `contract-pdfs`     | Yes      | Yes       | No         | Enable versioning                                       |
| `incoming`          | Yes      | Yes       | Yes        | Expire all objects after one day. Leave versioning off. |

Ensure the evidence bucket policies deny the API both object deletion
and deletion of a specific version (`s3:DeleteObject` and
`s3:DeleteObjectVersion`). The API must use a fresh key for every evidence
write and issue app upload links only for `incoming`. Versioning preserves
older bytes if a key is reused accidentally. A read without a version ID
still returns the latest version. The upload flow enforces the 24-hour
limit on using a temporary upload independently of the asynchronous
lifecycle cleanup. [Scaleway versioning](https://www.scaleway.com/en/docs/object-storage/how-to/use-bucket-versioning/)
and [lifecycle rules](https://www.scaleway.com/en/docs/object-storage/api-cli/lifecycle-rules-api/).

Garage lacks Scaleway-style bucket policies and object versioning. Verify
on staging with synthetic objects that anonymous access is denied, the API
can read and write all six buckets, evidence object and version deletes
are denied, deletion works in the other three buckets, evidence versioning
is enabled, and the `incoming` rule expires objects. Provisioning and
verification of these hosted policies belong to ticket #44.
[Garage S3 compatibility](https://garagehq.deuxfleurs.fr/documentation/reference-manual/s3-compatibility/)

## Staff authentication configuration

The external generator now creates `AUTH_SECRET`, `AUTH_BASE_URL` and
`AUTH_TRUSTED_ORIGINS`; Compose passes them only to the API. Existing external
configurations need a fresh random auth secret (at least 32 characters) and exact
trusted HTTPS origins added in the protected file. Never print their values.
Keep the secret stable across restarts and instances. `.env.example` is inert
and deliberately fails auth validation.

Secure cookies are required locally too. Health and native injected tests can
use HTTP, but a browser needs a trusted local HTTPS reverse proxy serving the
web app and `/api/` under the same origin. Set the two URL settings to that
origin; the API's internal Compose listener remains HTTP behind the proxy.
There is no development switch to weaken cookie security. The future frontend
slice supplies browser screens and HTTPS development integration.

For Caddy, set optional `TRUSTED_PROXY_IP` to the single literal address of its
connection as seen by the API (for example `192.0.2.10` in a synthetic test).
Keep that address stable or update the protected environment when it changes.
Compose passes it to the API only. Unset/empty is direct mode and trusts no
forwarding. The setting accepts neither hostnames nor CIDR ranges nor `true`.
Fastify trusts only that immediate peer, never earlier hops. Caddy reverse_proxy
supplies X-Forwarded-For from its connection client by default and ignores
untrusted supplied forwarding values; do not enable arbitrary upstream proxy
trust in Caddy. Restrict deployed API ingress to Caddy. Verify with two client
IPs and a forged multi-hop chain before staging/production sign-in is enabled
(US-004 prerequisite). [Caddy forwarding defaults](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#defaults)
and [Fastify proxy trust](https://fastify.dev/docs/latest/Reference/Server/#trustproxy).

Without the correct proxy address, every proxied client shares one 3-request/
10-second password budget: an anonymous request every ~3 seconds can keep all
staff locked out of sign-in. The API additionally limits failed passwords per
normalized account across native/web and changing IPs. Three failures cause a
lockout until that 10-second window expires; blocked attempts do not extend the
account window. Recovery within 10 seconds assumes the attacker stops. One
anonymous client sending three wrong passwords every 10 seconds can keep a named
staff account locked out indefinitely by restarting each window, even with the
correct proxy configuration. A distributed guesser still gets about 25,920
password guesses per account per day; a guessed password still requires TOTP.
The developer should review these residual risks when tuning the window.
Correct passwords consume only the IP request budget.
See [the API contract](../api/README.md) for enrollment and factor limits.

Create/revoke/reset staff with [the account runbook](../docs/runbook.md). Only
the developer process loads the owner URL; do not add it to the API container.

Image pins: PostgreSQL 17.11-bookworm, Garage v2.1.0, Mailpit v1.33.0;
Garage's one-shot initializer adds a shell from Alpine 3.22.2, leaving the
service image unchanged. Update pins deliberately and repeat runtime checks.

## Migrations and host development

```sh
set -a
source "$LOCAL_ENV_FILE"
set +a
pnpm db:migrate
pnpm db:generate
pnpm db:check
pnpm --filter @mccarriviera/api test:integration
```

The initial foundation migration stays empty; US-006 adds the 18 business tables,
constraints, runtime grants and number-reservation helpers. `db:check` compares
freshly generated, formatted Kysely types with the committed file. Run migrations
before starting features that need them. To run the API on the host, stop its
Compose service first, then `pnpm --filter @mccarriviera/api start`; external
configuration contains loopback endpoints for this use.

## Reproduce CI on disposable local data

Choose a new project name and a fresh external secrets directory. Keep the
loopback ports above free. Run `pnpm install --frozen-lockfile` and `pnpm check`
first, then reproduce the service checks:

```sh
set -eu
export COMPOSE_PROJECT_NAME=mcr-ci-check
export LOCAL_SECRETS_DIR="$(mktemp -d /tmp/mcr-ci-check.XXXXXX)"
bash scripts/local-secrets.sh
export LOCAL_ENV_FILE="$LOCAL_SECRETS_DIR/local.env"
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml config --quiet
# Always clean up this project's volumes, including if a later command fails.
trap 'docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml down -v' EXIT
timeout 300 docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml up -d --build --wait postgres garage
timeout 120 docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml run --build --rm --no-deps garage-init
set -a
source "$LOCAL_ENV_FILE"
set +a
pnpm db:migrate
pnpm db:migrate
export DB_DISPOSABLE=1
pnpm db:seed
pnpm db:seed
pnpm test --filter db
pnpm db:check
pnpm --filter @mccarriviera/api test:integration
timeout 300 docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml build api
```

The initializer must finish successfully before tests start. Do not select it
alone in `up --wait`: it is a one-shot job. To smoke-test the complete stack,
run `up -d --build --wait`, check API health, repeat startup to confirm
idempotence, and perform the dependency-failure checks below before leaving
this disposable shell. The trap removes only this project's data volumes;
external secrets and the certificate remain in their protected directory.

## Stop, restart, reset

```sh
# Stop without deleting local data.
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml stop
# Restart/reconcile services; initialization preserves the existing layout/key/buckets.
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml up -d --build --wait
# Remove containers/network, retain volumes.
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml down
# DESTRUCTIVE local reset: deletes the application database and ALL Garage objects.
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml down -v --remove-orphans
```

Reset keeps external secrets/certificate. Start again and reapply migrations.
Initialization runs on empty volumes only; existing volumes retain their old
resources until explicitly reset. Use the destructive reset only for disposable
local data; `--remove-orphans` also removes containers left by older versions of
this project's Compose file. Existing PostgreSQL passwords are not changed
by editing the env file: retain the generated file for existing volumes. Never
rotate Garage keys by simply replacing the file; its old grants persist. Reset
disposable volumes before generating a new local identity.

For dependency-failure checks, stop `postgres` or `garage` separately and request
health: expect HTTP 503 and only `ok`/`error` statuses. Restart and expect HTTP
200 with both `ok`. The API's generated OpenAPI file is `api/openapi.json`;
there are no public documentation routes. See [testing](../docs/testing.md).

## Database role separation (US-006 part 1)

Generate new local configuration with `scripts/local-secrets.sh` into a new
external directory. It now contains `MIGRATION_DATABASE_URL` for the database
owner, `DATABASE_URL` for `mcr_runtime`, and a separate `MCR_API_DB_PASSWORD`.
The API container uses the runtime password; migration, seed and code generation
require the owner URL. Never give the owner connection to the API.

On a new volume, `postgres/init.sh` provisions `mcr_api` (NOLOGIN privileges) and
`mcr_runtime` (LOGIN, inherits only `mcr_api`) and grants database CONNECT. The
owner applies schema grants through migrations.

Existing PostgreSQL volumes do not rerun initialization. Preserve the volume,
regenerate external configuration in a new directory (carry over existing owner,
administrator and service credentials privately), and recreate the postgres/API
containers with that configuration. Before migrating, provision the runtime
roles once as the PostgreSQL administrator. In an interactive `psql` session in
the recreated postgres container (`docker compose ... exec postgres psql -U
postgres -d postgres`), use its externally supplied environment variable:

```sql
\getenv api_password MCR_API_DB_PASSWORD
CREATE ROLE mcr_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE mcr_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT PASSWORD :'api_password';
GRANT mcr_api TO mcr_runtime;
GRANT CONNECT ON DATABASE mcr TO mcr_api;
```

If these roles already exist, inspect their attributes and memberships instead
of recreating them; ensure neither inherits `mcr` or administrator privileges.
Load the external configuration, run `pnpm db:migrate` and restart the API.
`DB_DISPOSABLE=1 pnpm db:seed` and `DB_DISPOSABLE=1 pnpm test --filter db` are
only for isolated synthetic local databases. CI runs both with PostgreSQL 17.

## Browser file links

`S3_ENDPOINT` stays internal to the API; `S3_PUBLIC_ENDPOINT` is used when
signing links and must be reachable by the browser. Compose defaults the latter
to `http://localhost:3900`; deployed links use HTTPS. Never replace the host in
an already signed link. The API's `S3_*_BUCKET` settings map logical bucket names
to the private staging/production names above; local names are defaults.

The initializer temporarily grants its local API key Garage owner permission
only to configure CORS, then revokes it (including on failure). It configures
CORS for exact `AUTH_TRUSTED_ORIGINS`: PUT
and the Content-Type header in incoming, and GET/HEAD in final buckets. CORS
adds no public access or write link; signatures and authorization still apply.
Repeat initialization after changing local origins. On Scaleway, configure the
same exact-origin rules during #44 provisioning; do not use wildcard origins
or grant browser PUTs to final buckets. The frontend's HTTPS development proxy
must also make local storage reachable over HTTPS when the browser blocks mixed
content. Browser/device upload screens and hosted resource changes remain with
their feature/deployment tickets.
