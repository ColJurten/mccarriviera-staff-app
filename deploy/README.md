# Local HTTPS stack (US-004 part 2a, US-016)

WSL2 with Docker Engine/Compose v2, OpenSSL, Node 22.21.1 and pnpm 12.16.1.
Use synthetic data only. This implements the local slice of US-004 under
ADR-0012, ADR-0014, ADR-0016, ADR-0019, ADR-0021, ADR-0022 and ADR-0023. Staging
is documented below; production and signing integration come later. Business tables and server-side
staff sessions are now implemented by US-006 and US-010/012/015.

## First start

From the repository root, choose a private directory outside **every checkout**
(no spaces or shell characters in the path). Never copy `.env.example` into a
usable configuration: its secret assignments are intentionally empty. Never print `local.env`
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
once, including API/error responses and API `Cache-Control: no-store`; staging imports the same file. Production rollout remains separate.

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

## Staging pull deployment (US-004 part 2b, ticket #43)

Staging uses `deploy/compose.staging.yml`, Cloudflare Tunnel and private GHCR
images. It publishes **no VM ports**. Ticket #44 provisions the VM, tunnel,
buckets and secrets; this ticket supplies the deployable configuration. Production,
backups and Sentry remain separate work. Follow ADR-0016, ADR-0019, ADR-0021 and
ADR-0022. Never install a GitHub Actions runner on this VM (F-35).

### VM and registry requirements

Use a dedicated **Linux amd64** VM with systemd, Docker Engine and Compose v2
(2.24 or newer), Bash, GNU coreutils (`timeout`, `stat`, `realpath`), util-linux
(`flock`) and outbound access to GHCR, Docker Hub, Cloudflare Tunnel and Scaleway
Object Storage. Start with 4 GB RAM and enough disk for PostgreSQL and at least
two complete image releases. No Node, pnpm, compiler, Git checkout or dbmate
installation is needed on the VM. Leave the staging Docker subnets
`172.30.43.0/24` and `172.30.44.0/24` free; these are container-only fixture
addresses, not addresses of the home network. A subnet change must update the
Compose addresses, Caddy trust, API trust and their tests together.

CI builds `api`, `web`, `migrations` and `release` under
`ghcr.io/coljurten/mccarriviera-staff-app/`, tagged with the full commit SHA.
PR builds run in a separate read-only job and never log in or push. Every main
commit builds and pushes without a concurrency group; only the later promotion
job is serialized, so a newer queued promotion cannot discard rollback images.
After all checks and builds pass on main, CI
publishes a complete-release bundle containing digest-pinned image references,
Compose, the database initializer and the release's apply/recovery scripts.
Only then does it move `release:staging`. Promotion is serialized and rechecks
main to avoid an older queued build replacing a newer release. Package visibility
must be **private**, even though the source repository is public; CI refuses
promotion if any package is public. In #44, verify all four packages and grant
this repository's Actions write access if packages existed before this workflow.
See [GitHub's container registry guide](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry).

As the VM's root deploy user, log in once with a classic PAT restricted to
`read:packages` and access to those packages. Use `docker login ghcr.io --username
YOUR_GITHUB_LOGIN --password-stdin`, reading the PAT from the password manager
through stdin. Do not put it in a command argument, shell history, checkout or
staging.env. Protect `/root/.docker/config.json` (or its credential helper) as a
secret. The timer only pulls; it cannot push. Retain the current/previous image
digests and release bundles; do not prune them during a deploy. Monitor disk use
and retire older unreferenced bundles/images deliberately. Keep the stable
`/var/lib/mcr-staging/postgres-init.sh` independently of release pruning. Before
pruning an existing installation, complete the mount check below: an older
PostgreSQL container may still reference its first release bundle.

### Protected environment file

Create `/etc/mcr/staging.env` outside every checkout, owned by root, mode `600`,
inside a root-only directory. `.env.example` is an inventory: all secret
assignments are empty. Do not use the local Garage generator for staging. Supply:

| Setting                                    | Staging value or source                                               |
| ------------------------------------------ | --------------------------------------------------------------------- |
| `STAGING_REGISTRY`                         | `ghcr.io/coljurten/mccarriviera-staff-app` (no tag or trailing slash) |
| `POSTGRES_PASSWORD`                        | Unique administrator password                                         |
| `MCR_DB_PASSWORD`                          | Separate migration-owner password                                     |
| `MCR_API_DB_PASSWORD`                      | Separate restricted runtime password                                  |
| `AUTH_SECRET`                              | Stable, random server-only secret, at least 32 characters             |
| `CLOUDFLARE_TUNNEL_TOKEN`                  | Token for the remotely managed staging tunnel                         |
| `S3_ENDPOINT`                              | `https://s3.fr-par.scw.cloud`                                         |
| `S3_REGION`                                | `fr-par`                                                              |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Dedicated staging API identity                                        |
| `S3_CONDITION_PHOTOS_BUCKET`               | `mcr-staging-condition-photos`                                        |
| `S3_CLIENT_DOCUMENTS_BUCKET`               | `mcr-staging-client-documents`                                        |
| `S3_VEHICLE_DOCUMENTS_BUCKET`              | `mcr-staging-vehicle-documents`                                       |
| `S3_SIGNATURES_BUCKET`                     | `mcr-staging-signatures`                                              |
| `S3_CONTRACT_PDFS_BUCKET`                  | `mcr-staging-contract-pdfs`                                           |
| `S3_INCOMING_BUCKET`                       | `mcr-staging-incoming`                                                |

Use single-line Compose env-file assignments; generate database passwords as
random hex so they are safe inside connection URLs. Never source staging.env in
a shell. The deployer reads only `STAGING_REGISTRY`; Compose reads the remaining
values without printing them. Do not set `API_IMAGE`, `WEB_IMAGE` or
`MIGRATION_IMAGE` here: the release supplies these by digest.
`STAGING_POSTGRES_INIT_FILE` is derived from the deployer's `--state-dir`
(default `/var/lib/mcr-staging/postgres-init.sh`); it overrides both caller and
env-file values. Set that absolute path explicitly when running Compose by hand. Compose fixes
`AUTH_BASE_URL` and `AUTH_TRUSTED_ORIGINS` to `https://stg.renotech.work`,
`TRUSTED_PROXY_IP` to Caddy's `172.30.43.10` peer and health storage to the
condition-photo bucket. The owner URL is present only in an explicitly run
migration, staff or seed operator job; the running API receives only `mcr_runtime`. Database initialization
creates roles and a database, never users or business fixtures. Editing passwords
in the env file does not rotate existing PostgreSQL credentials: perform an
explicit role-password rotation and coordinated service recreation instead.

The six buckets must be private and in Paris. The permissions/versioning table
in **Scaleway storage** above applies to these exact staging names: API read/write
throughout; delete only in `client-documents`, `vehicle-documents`, `incoming`.
Deny both `DeleteObject` and `DeleteObjectVersion` on evidence, enable evidence
versioning, and keep administrator credentials off the VM. `incoming` must have
one enabled whole-bucket expiration rule with `Days=1`, versioning off. Deletion
is asynchronous, while the API independently refuses to file an upload older
than 24 hours. CORS allows only `https://stg.renotech.work`: PUT plus Content-Type
in incoming, GET/HEAD in final buckets; never wildcard origins or browser PUT
on evidence. #44 verifies these policies with synthetic objects; local Garage
cannot establish Scaleway policy enforcement.

### Cloudflare dashboard and client-address trust

Create a **remotely managed Cloudflare Tunnel**. Its published application
hostname is exactly `stg.renotech.work`, with service type HTTP and service URL
**`http://caddy:80`**. The Compose `cloudflared` container opens the outbound
connection using `TUNNEL_TOKEN` from the external file. Enable edge HTTPS and
Always Use HTTPS for this hostname, and bypass edge caching for the staging
hostname (especially `/api/*`). Keep Pseudo IPv4 overwriting and request-header
transforms/Workers that rewrite `CF-Connecting-IP` disabled for this route.
Do not expose another origin port or an alternate dashboard route to the API.

Developer decision, 2026-12-12: Cloudflare terminates HTTPS; the internal hop
from cloudflared to Caddy uses plain HTTP. Staging Caddy listens on `:80` with
`auto_https off`. It needs no certificate, DNS-01 module or Cloudflare DNS API
token. ADR-0019's automatic Let's Encrypt provision remains for production.
The shared strict CSP, HSTS and secure `__Host-` cookies remain enabled; Caddy
normalizes upstream host/scheme to the public HTTPS origin.

Caddy accepts `CF-Connecting-IP` only from cloudflared's immediate tunnel-network
peer `172.30.44.11/32`. Other peers use their socket address. Caddy replaces
X-Forwarded-For with that one resolved address and removes Forwarded,
X-Real-IP and CF-Connecting-IP before proxying. The API trusts only Caddy's
immediate API-network peer `172.30.43.10`; it never trusts an earlier forwarding
chain. The database network is internal; cloudflared shares only the tunnel
network with Caddy, and cannot directly reach API or Postgres. Do not broaden
these trust ranges. Missing/malformed edge headers fall back to the tunnel
peer's shared rate limit, rather than a caller-controlled address.
See [Caddy client-IP configuration](https://caddyserver.com/docs/caddyfile/options#client-ip-headers)
and [Cloudflare visitor IP guidance](https://developers.cloudflare.com/support/troubleshooting/restoring-visitor-ips/restoring-original-visitor-ips/).

### First start and timer installation

No checkout is needed on the VM. After a successful main build, choose its
reviewed full commit SHA. On the VM, open a root shell (`sudo -i`) and log in to
GHCR as described above, then extract the bootstrap and unit files from that
commit's release image. The container is created for copying only, never started.
This installs no runner, opens no port and starts no seed:

```sh
bootstrap_commit=FULL_40_CHARACTER_COMMIT_SHA
bootstrap_image="ghcr.io/coljurten/mccarriviera-staff-app/release:$bootstrap_commit"
timeout 120 docker pull "$bootstrap_image"
bootstrap_dir=$(mktemp -d /var/tmp/mcr-staging-bootstrap-XXXXXX)
bootstrap_container=$(docker create "$bootstrap_image")
docker cp "$bootstrap_container:/release/deploy/staging/." "$bootstrap_dir/"
docker rm "$bootstrap_container"
install -d -m 700 /etc/mcr /var/lib/mcr-staging
install -d -m 755 /opt/mcr-staging
install -m 755 "$bootstrap_dir/deploy.sh" /opt/mcr-staging/deploy.sh
install -m 644 "$bootstrap_dir/mcr-staging.service" "$bootstrap_dir/mcr-staging.timer" /etc/systemd/system/
rm -r "$bootstrap_dir"
# Securely populate /etc/mcr/staging.env, then validate/start once.
sudo systemd-analyze verify /etc/systemd/system/mcr-staging.service /etc/systemd/system/mcr-staging.timer
sudo /opt/mcr-staging/deploy.sh
curl --fail --max-time 15 https://stg.renotech.work/api/health
sudo systemctl daemon-reload
sudo systemctl enable --now mcr-staging.timer
sudo systemctl list-timers mcr-staging.timer
```

The script locks `/var/lib/mcr-staging/deploy.lock`, pulls the complete-release
marker, extracts its matching configuration and installs the bundled
`deploy/postgres/init.sh` once as the regular mode-0644
`/var/lib/mcr-staging/postgres-init.sh`. It pulls the three immutable image
digests, validates Compose/Caddy, starts or reuses PostgreSQL, runs dbmate `up`,
then reconciles API, Caddy and cloudflared. It probes `/api/health` **through Caddy**
before committing `current` atomically. `previous` keeps the preceding healthy
release/configuration. Commands and health retries are bounded. The timer polls
three minutes after each run, with up to 30 seconds jitter; boot starts after
two minutes. Bootstrap/unit changes require a reviewed reinstall; application
apply/recovery logic and Compose always come from the selected release bundle.
The stable init file retains its contents and inode across releases; keep it
when pruning bundles. With `--state-dir`, it lives in that directory. Never
replace it with a directory or symlink. Reinstall bootstrap/unit files from a
reviewed release using the extraction commands above when upgrading an existing
VM, then run `systemctl daemon-reload`; the timer does not update `/opt` itself.
PostgreSQL is never automatically recreated, upgraded or removed; apply reviewed
minor image upgrades separately during a maintenance window, retaining the volume.

Use synthetic accounts/data only. Staging starts empty. For a deliberate staging
seed, the bundle contains `deploy/staging/seed.mjs`, copied from the **same commit**
as the deployed images. It is never invoked by installation, startup, migrations
or the timer. The existing seed refuses to run unless `DB_DISPOSABLE=1`; use that
flag only after confirming this is the synthetic staging database, never production.

As root, create a separate `/etc/mcr/seed.env`, mode `600`, containing only
`MIGRATION_DATABASE_URL` with the staging owner connection (role `mcr`, the
external `MCR_DB_PASSWORD`, host `postgres`, port `5432`, database `mcr`,
`sslmode=disable`). Enter it privately from the password manager; do not put the
URL in shell history or print either env file. Run the operator job explicitly:

```sh
release=$(readlink /var/lib/mcr-staging/current)
api_image=$(sed -n 's/^API_IMAGE=//p' "$release/images.env")
timeout 120 docker run --rm --network mcr-staging_backend \
  --env-file /etc/mcr/seed.env -e DB_DISPOSABLE=1 \
  --mount "type=bind,src=$release/deploy/staging/seed.mjs,target=/app/api/seed.mjs,readonly" \
  "$api_image" node /app/api/seed.mjs
```

This seeds only invented clients, vehicles and a synthetic attribution profile;
it creates no usable sign-in account. The seed is idempotent and uses the
owner connection only inside this temporary job. Remove the temporary owner
file after use. The VM still needs no Node installation or checkout. Local
fixtures can instead use `DB_DISPOSABLE=1 pnpm db:seed` with their own external
owner URL. Create the first synthetic sign-in account with the explicit
operator job below.

### First staging staff account (no checkout)

After the empty stack is healthy, use a root **Bash** shell (`sudo -i`, then
`bash`) on the VM. The following commands run the current API digest as its
default `node` user, numeric **1000:1000**. Verify that identity before creating
the password file. Docker reads the root-owned env files; bind-mount only the
single password file, owned by 1000:1000 and mode 0600. A mode-0600 root-owned
password file cannot be opened by node and returns `password_file_unreadable`.

This temporary owner env supplies both database URL settings for the operator
process; its database operations use `MIGRATION_DATABASE_URL`. The API service
continues to use its restricted runtime role. Enter the staging owner password
from the password manager (the hex `MCR_DB_PASSWORD` from staging.env). These
commands use hidden input and never source or print the staging file. Replace
the synthetic identity for the intended synthetic staging user.

```sh
set -euo pipefail
set +x
umask 077
release=$(readlink /var/lib/mcr-staging/current)
api_image=$(sed -n 's/^API_IMAGE=//p' "$release/images.env")
test "$(timeout 30 docker run --rm --network none "$api_image" id -u)" = 1000
test "$(timeout 30 docker run --rm --network none "$api_image" id -g)" = 1000
owner_env=$(mktemp /etc/mcr/staff-owner-XXXXXX)
password_file=$(mktemp /var/lib/mcr-staging/staff-password-XXXXXX)
trap 'rm -f -- "$password_file" "$owner_env"; unset owner_password staff_password' EXIT
read -r -s -p 'Staging database owner password: ' owner_password
printf '\n'
printf 'MIGRATION_DATABASE_URL=postgresql://mcr:%s@postgres:5432/mcr?sslmode=disable\nDATABASE_URL=postgresql://mcr:%s@postgres:5432/mcr?sslmode=disable\n' "$owner_password" "$owner_password" > "$owner_env"
unset owner_password
read -r -s -p 'New synthetic staff password (12–128 characters): ' staff_password
printf '\n'
printf '%s\n' "$staff_password" > "$password_file"
unset staff_password
chown 1000:1000 "$password_file"
chmod 600 "$password_file" "$owner_env"
timeout 120 docker run --rm --network mcr-staging_backend \
  --env-file /etc/mcr/staging.env --env-file "$owner_env" \
  -e AUTH_BASE_URL=https://stg.renotech.work \
  -e AUTH_TRUSTED_ORIGINS=https://stg.renotech.work \
  -e "S3_HEALTH_BUCKET=$(sed -n 's/^S3_CONDITION_PHOTOS_BUCKET=//p' /etc/mcr/staging.env)" \
  --mount "type=bind,src=$password_file,target=/run/staff-password,readonly" \
  "$api_image" pnpm --filter @mccarriviera/api staff create --bootstrap \
  --email staff@example.invalid --name 'Synthetic Staff' \
  --password-file /run/staff-password
rm -f -- "$password_file" "$owner_env"
trap - EXIT
```

Record the printed profile UUID privately. `--bootstrap` works only for the
first auth account; later creates use `--actor PROFILE_UUID` instead. Other
staff commands use `--actor` and `--staff` as shown in [the account runbook](../docs/runbook.md).
Recreate and remove temporary inputs for each operation. Share initial passwords
through a protected channel, and perform first sign-in/TOTP enrollment together
with the staff member at `https://stg.renotech.work`. Password authentication
alone grants no business access. Repeat paired enrollment after a factor reset;
staff keep their backup codes privately.

### Existing PostgreSQL mount maintenance

Updating Compose does not change the mounts of an existing container. Before
pruning an old installation, stop the timer and service and inspect only the
initializer mount (no credentials):

```sh
systemctl stop mcr-staging.timer mcr-staging.service
docker inspect mcr-staging-postgres-1 --format '{{range .Mounts}}{{if eq .Destination "/docker-entrypoint-initdb.d/01-databases.sh"}}{{println .Source}}{{end}}{{end}}'
```

For new installations the result is `/var/lib/mcr-staging/postgres-init.sh`
(or the selected state directory). If it still names `releases/...`, retain
that entire bundle until this deliberate maintenance procedure is complete.
Choose a reviewed current release with the stable-mount Compose change, install
the updated bootstrap as above, and ensure the stable regular file exists with
mode 0644. If it has not been installed, copy the existing initializer once:

```sh
release=$(readlink /var/lib/mcr-staging/current)
export STAGING_POSTGRES_INIT_FILE=/var/lib/mcr-staging/postgres-init.sh
if test ! -e "$STAGING_POSTGRES_INIT_FILE" && test ! -L "$STAGING_POSTGRES_INIT_FILE"; then
  install -m 644 "$release/deploy/postgres/init.sh" "$STAGING_POSTGRES_INIT_FILE"
fi
test -f "$STAGING_POSTGRES_INIT_FILE" && test ! -L "$STAGING_POSTGRES_INIT_FILE"
test "$(stat -c %a "$STAGING_POSTGRES_INIT_FILE")" = 644
staging_compose() { docker compose -p mcr-staging --env-file /etc/mcr/staging.env --env-file "$release/images.env" -f "$release/deploy/compose.staging.yml" "$@"; }
staging_compose config --quiet
staging_compose stop cloudflared caddy api
staging_compose stop postgres
# Recreate only the container; keep the existing mcr-staging_postgres volume.
staging_compose up -d --no-deps --force-recreate --wait --wait-timeout 90 postgres
docker inspect mcr-staging-postgres-1 --format '{{range .Mounts}}{{if eq .Destination "/docker-entrypoint-initdb.d/01-databases.sh"}}{{println .Source}}{{end}}{{end}}'
staging_compose up -d --no-deps --wait api caddy cloudflared
curl --fail --max-time 15 https://stg.renotech.work/api/health
systemctl start mcr-staging.timer
```

Confirm the inspected source is the stable file before retiring the old bundle.
Keep the Compose project name and database volume unchanged throughout; never
use `down -v` or delete/reinitialize the database for this mount change. It
requires a short maintenance window and does not apply or reverse migrations.

### Logs, failure and image rollback

```sh
sudo journalctl -u mcr-staging.service --since today --no-pager
sudo systemctl status mcr-staging.timer mcr-staging.service
sudo readlink /var/lib/mcr-staging/current
sudo readlink /var/lib/mcr-staging/previous
```

The journal records commit IDs, phases and outcomes, with raw Docker/dbmate
output suppressed to avoid leaking URLs, SQL, tokens or secrets. Do not publish
expanded Compose configuration, inspect output, env files or raw tunnel logs.
For diagnosis use protected operator access and the API's sanitized structured
logs; never attach private output to an issue. An exit error leaves systemd's
service failed in the journal. Registry/image-pull availability failures retry
on the next timer run. A migration, restart or health failure atomically records
that complete bundle in `/var/lib/mcr-staging/failed`: subsequent polls log
`failed previously; waiting for a new release or --retry` and leave the restored
services untouched. With a healthy current release, a different complete bundle
clears the marker and may deploy. After investigating a transient failure, run
`sudo /opt/mcr-staging/deploy.sh --retry` to authorize another attempt of the same
bundle; a successful deployment clears its failure marker.

Migration policy approved 2026-12-12: **forward-only, expand/contract**. Each
migration must remain compatible with the release already running, which stays
up while dbmate runs. Successfully committed migrations remain applied if a
later migration fails. A failed migration leaves previous application images
running and exits nonzero. A failed application restart or health probe restores
previous image digests and Compose configuration, probes them and exits nonzero.
No automatic `dbmate down`, database restore or volume deletion occurs. Interrupted
restarts retain a durable `pending` marker; the next invocation recovers the
last healthy release **before contacting the registry**. A migration job left
behind by a killed CLI is stopped before the next attempt under the same lock.
If recovery itself fails, pending remains and an operator must investigate.
A failed first deployment has no previous applications: candidate services are
stopped, database/migrations retained, and a deliberate `sudo /opt/mcr-staging/deploy.sh --retry` is required.

For an intentional rollback, first disable the timer so it cannot redeploy the
main marker. Review schema compatibility with the chosen **full 40-character
commit SHA** (available only for releases built by this pipeline):

```sh
sudo systemctl stop mcr-staging.timer
sudo /opt/mcr-staging/deploy.sh --rollback FULL_40_CHARACTER_COMMIT_SHA
curl --fail --max-time 15 https://stg.renotech.work/api/health
# Re-enable only after main contains the desired fix; next poll follows main again.
sudo systemctl start mcr-staging.timer
```

Explicit rollback pulls that commit's complete bundle and restores its matching
images/configuration **without running historical migrations**. Retain the
database volume and all previously applied migrations. A health check cannot
prove schema compatibility; the operator must review it beforehand. No-change
polls do not recreate services. Stop an in-progress service before manual
maintenance and wait for its bounded recovery; do not bypass the lock.

A schema-breaking deployment or a rollback to an incompatible old commit is a
**separate manual procedure**: stop the timer and service, stop cloudflared and
API/Caddy using the current bundle (preserve Postgres and its volume), record
the current image digests/schema versions privately, review the breaking SQL
and recovery plan, and take/verify a protected snapshot using the operator's
existing manual tooling. Either supply a compatible forward migration or
explicitly approve a coordinated database restore with matching application
images in a maintenance window. Review the synthetic data loss before a
restore; never run an old binary against an incompatible schema. Validate the
chosen combination in an isolated database, deploy while traffic is stopped,
probe database/storage/auth and the public hostname, then restore traffic and
the timer deliberately. Automated backups/restores remain US-008; the deployer
never performs them.

When invoking Compose manually, use the selected bundle and both env files,
keep `-p mcr-staging`, and use `config --quiet` only. For example, stopping
traffic for that manual procedure (as root):

```sh
release=$(readlink /var/lib/mcr-staging/current)
export STAGING_POSTGRES_INIT_FILE=/var/lib/mcr-staging/postgres-init.sh
docker compose -p mcr-staging --env-file /etc/mcr/staging.env --env-file "$release/images.env" -f "$release/deploy/compose.staging.yml" stop cloudflared api caddy
```

### Staging verification

`pnpm --filter @mccarriviera/deploy test:staging` validates Compose, Caddy and
systemd (including deliberately invalid variants), builds all image targets and
uses a disposable Postgres/Garage stack without host ports. A test tunnel peer
replaces caller headers with its actual socket address before reaching Caddy.
Real HTTP tests exercise trusted/untrusted peers, forged forwarding chains,
missing/malformed edge headers, independent sign-in budgets, shared strict
headers and secure cookies. Migration tests retain a committed compatible DDL
change when the next migration fails, then verify the previous API still works.
Unit tests exercise deploy locking, no-change polls, incomplete releases, pull,
migration/restart/health failures, interruption, recovery and explicit rollback.
The test tunnel does not contact Cloudflare.

After #44 setup, check that the **first main run** completes both `staging-images`
and `staging-promote`, and that `release:staging` moves to that commit (or the
newer main commit if another merge overtook it). The private-visibility gates
call the package metadata API with `GITHUB_TOKEN`. If visibility cannot be
verified, promotion fails closed and the old marker stays in place. Inspect the
failed Actions step and package/repository Actions access as the package owner,
correct metadata access, then rerun the jobs. Do not bypass the privacy gate,
make packages public, or substitute the VM's read-only PAT into CI. This hosted
first-run check is required; local tests cannot confirm the token's account access.

The person also verifies: private GHCR pulls; first empty startup;
actual edge HTTPS and forged CF-Connecting-IP handling; Scaleway policies above;
one merge/redeploy; sanitized journal entries; and a compatible commit rollback
with the timer stopped. Record synthetic evidence only. No live infrastructure
verification is claimed by CI.
