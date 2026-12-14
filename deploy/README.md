# Local HTTPS stack (US-004 part 2a, US-016)

WSL2 with Docker Engine/Compose v2, OpenSSL, Node 22.21.1 and pnpm 12.16.1.
Use synthetic data only. This implements the local slice of US-004 under
ADR-0012, ADR-0014, ADR-0016, ADR-0019, ADR-0021, ADR-0022 and ADR-0023. Staging,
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
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml cp caddy:/data/caddy/pki/authorities/local/root.crt "$LOCAL_SECRETS_DIR/caddy-root.crt"
curl --fail --cacert "$LOCAL_SECRETS_DIR/caddy-root.crt" https://localhost/api/health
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

| Service        | Local URL / port                                 |
| -------------- | ------------------------------------------------ |
| Web app / API  | https://localhost / https://localhost/api/health |
| API diagnostic | http://localhost:3001/api/health                 |
| Mailpit web UI | http://localhost:8025                            |
| Mailpit SMTP   | localhost:1025                                   |
| PostgreSQL     | localhost:5432                                   |
| Garage S3      | http://localhost:3900                            |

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

The external generator creates `AUTH_SECRET`, which Compose passes to the API.
If the protected configuration file predates staff authentication, add a
random auth secret of at least 32 characters. Keep the secret stable across
restarts and instances. `.env.example` contains placeholders for the required
settings.

The supported browser address is **https://localhost**, for both static and
live development. Caddy uses its local CA and proxies `/api/` unchanged to the
internal HTTP API. `/api` is an explicit 404, never an SPA success. All other
navigation paths fall back to `index.html`; existing files keep their MIME type.
The static image builds the Expo export with Node 22.21.1 / pnpm 12.16.1 and
externalizes its CSS reset. The style policy hashes only the empty style
bootstrap used by React Native Web/Expo, after which their trusted scripts
insert CSS through CSSOM. Nonempty inline styles, inline scripts and eval stay
blocked. `security-headers.caddy` defines CSP, HSTS, nosniff, no-referrer and DENY
once, including API/error responses and API `Cache-Control: no-store`; future
staging/production sites import this same file. Hosted rollout remains #43.

Compose fixes Caddy at `172.30.40.10` on `172.30.40.0/24` and sets the API's
`TRUSTED_PROXY_IP` to exactly that peer. The network must not overlap another
local/Docker/VPN network; if it does, change the subnet, Caddy IP and trusted
peer together. Caddy replaces supplied X-Forwarded-For with its connection
client and removes Forwarded. Do not enable upstream proxy trust locally.
The API URL/origins in Compose are fixed to `https://localhost`; the generator
uses the same settings for host-side commands. Existing external files: edit
only `AUTH_BASE_URL`, `AUTH_TRUSTED_ORIGINS` and `TRUSTED_PROXY_IP` to these
nonsecret values; retain every existing secret and database/storage credential.
Recreate API/Caddy and rerun `garage-init`, which reads `AUTH_TRUSTED_ORIGINS`
from the external configuration for local storage CORS.

Port 3001 remains HTTP on loopback **for diagnostics only**. Secure cookies
stay enabled. A host-run API can use empty `TRUSTED_PROXY_IP` for direct
injected tests; browser sign-in always goes through Caddy. The sign-in screens
remain #41. All exposed ports (including 80/443) bind to 127.0.0.1. Keep them
free; stop a conflicting local server instead of widening the bind address.

## Trust the local HTTPS CA (WSL2 and Windows)

Caddy keeps its CA and TLS private keys in the `caddy-data` volume. Export only
`/data/caddy/pki/authorities/local/root.crt` using the `cp` command above; never
copy the CA key. The PDF sealing `.p12` is unrelated. Verify the public root's
fingerprint before trusting it:

```sh
openssl x509 -in "$LOCAL_SECRETS_DIR/caddy-root.crt" -noout -subject -fingerprint -sha256
# Ubuntu/WSL2 command-line trust (requires sudo).
sudo cp "$LOCAL_SECRETS_DIR/caddy-root.crt" /usr/local/share/ca-certificates/mcr-local.crt
sudo update-ca-certificates
curl --fail https://localhost/api/health
```

For Chrome/Edge on Windows, copy that **public certificate only** to a Windows
folder using Explorer's `\\wsl.localhost\<distro>` share or `/mnt/c/...`. In a
PowerShell prompt as the Windows user who runs the browser:

```powershell
certutil -user -addstore Root C:\path\to\caddy-root.crt
```

Restart the browser and open `https://localhost/vehicles/demo`. WSL2 localhost
forwarding (or Windows 11 mirrored networking) must be enabled. Check it from
Windows with `curl.exe https://localhost/api/health`; do not open a LAN port.
Firefox may use its own trust store: import the same public root under
Settings → Privacy & Security → Certificates → Authorities, trusting it for
websites. Linux Chromium may likewise need an import into its user NSS store.
A certificate warning means trust/forwarding needs fixing; do not bypass it.
[Caddy local HTTPS](https://caddyserver.com/docs/automatic-https#local-https)

To remove trust, delete `/usr/local/share/ca-certificates/mcr-local.crt` and run
`sudo update-ca-certificates --fresh` in WSL2; in Windows use
`certutil -user -delstore Root <certificate-SHA1-thumbprint>` (identify the
exported root's thumbprint first), and remove it from any separate browser
store. Remove old trust before rotating the Caddy data volume, then export and
trust its new public root. Normal `stop`/`down` preserve the CA; `down -v`
**deletes it**, together with all disposable business/storage data.

## Live development with Metro

Use the same external env file, CA and origin as static mode. Metro runs only
inside the Compose network; it has no published port. Caddy proxies `/` and
WebSockets, with `EXPO_PACKAGER_PROXY_URL=https://localhost`. Its source mounts
cover `app/src` and `packages/shared/src`; rebuild for config/dependency changes.

```sh
timeout 300 docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml -f deploy/compose.local.dev.yml up -d --build --wait
# Readiness and deep link, with the trusted public root.
curl --fail --cacert "$LOCAL_SECRETS_DIR/caddy-root.crt" https://localhost/vehicles/demo
# View Metro readiness/build messages if the first bundle is still compiling.
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml -f deploy/compose.local.dev.yml logs --tail 30 metro
```

`Caddyfile.dev` alone replaces the shared CSP's `script-src 'self'` with
`script-src 'self' 'unsafe-eval'` for Metro's development runtime, and permits
only `ws://localhost` / `wss://localhost` in `connect-src`. The development HTML
reset and bundled LogBox styles have exact CSS hashes; static export serves
its reset externally and contains no LogBox. Recheck these hashes when
upgrading Expo. This developer-approved exception is loopback-only. It never
allows inline scripts. The reusable file, static mode, CI and browser
acceptance tests retain `script-src 'self'` with neither `unsafe-eval` nor
`unsafe-inline`. Guards fail if either token reaches the static policy or its
imports.

To check Fast Refresh, open `/vehicles/demo`, inspect DevTools → Network → WS
for `wss://localhost/...`, edit a synthetic French label in
`app/src/i18n/fr.ts`, save and observe the text change without reloading. Undo
that exact edit in your editor and observe the original label return (do not
reset other work). Keep the console free of CSP errors. To stop or return to
the static build:

```sh
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml -f deploy/compose.local.dev.yml stop
# Reconcile the original config; remove the now-unused Metro container.
timeout 300 docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml up -d --build --wait --remove-orphans
```

Without the correct proxy address, every proxied client shares one 3-request/
10-second password budget: an anonymous request every ~3 seconds can keep all
staff locked out of sign-in. Password attempts have no per-account budget
(#38, F-33): within the client IP's budget, a correct password always starts the
factor step, regardless of wrong passwords from other addresses. Distributed
password guessing therefore scales with source addresses; a guessed password
still requires TOTP or a backup code. Correct passwords also consume the IP
request budget, and users sharing an IP can exhaust that budget for each other.
The developer should review these residual risks when tuning the window and
verifying proxy configuration. The password-gated authenticator retains Better
Auth's 10-consecutive-failure account limit with a 15-minute factor lock and a
five-failure limit per sign-in challenge. See [the API contract](../api/README.md)
for enrollment and factor details.

Create/revoke/reset staff with [the account runbook](../docs/runbook.md). Only
the developer process loads the owner URL; do not add it to the API container.

Image pins: Caddy 2.11.9-alpine, PostgreSQL 17.11-bookworm, Garage v2.1.0, Mailpit v1.33.0;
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

The HTTPS acceptance harness owns a fresh external configuration, synthetic
password account, Compose project and volumes. It builds the served image,
exports its public root, verifies TLS (no insecure bypass), checks headers on
`/`, a deep link and API successes/refusals, tests independent client IP limits
with forged forwarding chains, and runs Chromium at 390/1440 px. Chromium uses
a private disposable NSS trust database; the developer's trust stores are
unchanged. Passwords and cookies are never printed; auth tests disable traces,
videos and screenshots. Cleanup runs on success, failure and termination.
Requires `certutil` (`sudo apt-get install libnss3-tools` on Ubuntu) and Chromium's
system libraries. Keep the local stack ports free.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm --filter @mccarriviera/app exec playwright install --with-deps chromium
timeout --signal=TERM --kill-after=60 600 pnpm --filter @mccarriviera/deploy test:stack
```

CI first runs database drift/constraint/API integration tests on another
throwaway stack, releases its ports, then runs this same static acceptance
harness. Those schema-mutating suites run sequentially. Both stacks clean up
unconditionally. iOS export remains a CI bundle check.

## Stop, restart, reset

```sh
# Stop without deleting local data.
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml stop
# Restart/reconcile services; initialization preserves the existing layout/key/buckets.
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml up -d --build --wait
# Remove containers/network, retain volumes.
docker compose --env-file "$LOCAL_ENV_FILE" -f deploy/compose.local.yml down
# DESTRUCTIVE local reset: deletes the database, ALL Garage objects and the local HTTPS CA.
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

### Browser authentication fixtures (ticket #41)

`pnpm --filter @mccarriviera/deploy test:stack` provisions five disposable
synthetic staff accounts: the existing HTTP-contract account and two per browser
layout (the main journey and an independent expired-enrollment journey). The runner receives a protected password-file path, the disposable
PostgreSQL container name and `DB_DISPOSABLE=1`. Only runner-side helpers can
revoke/backdate those synthetic sessions and pending flows; the API has no test-only routes.
Browser tests run serially and pace auth requests to preserve the production IP
limits. Traces, videos and screenshots are off, and no authenticator/backup
material is printed or retained. The harness cleans its private credentials,
browser CA store, containers and volumes after verification.

The harness copies only the Caddy build inputs to a temporary directory and
adds a wrapper for `app/e2e/fixtures/route-error.tsx` to that copy's shell routes.
This exercises the actual route error boundary, safe French feedback and fresh
query retry after an accepted session. The source route tree and ordinary
production exports remain free of the throwing fixture. Startup connection
errors and plain signed-out startup are separate regressions at both widths.

When another checkout retains the default test subnet, set
`STACK_TEST_NETWORK_PREFIX=172.30.41` (or another free `172.30.x` prefix) for the
harness only. Its temporary Compose override keeps the trusted proxy and real
network probes on that subnet without altering the local deployment files.
