# Testing

US-002 establishes the check pipeline for [ADR-0016](adr/0016-repository-environments-ci.md).
US-004 adds API/shared contract tests, a registered-route session audit, and
real PostgreSQL 17/Garage integration checks. US-006 adds database constraints,
privileges, immutable evidence and concurrent numbering checks. US-010/012/015
add real native/web auth, second-factor and account-command tests. US-003 adds app catalogue/UI guards, typed-client/session tests, browser-adapter
cleanup tests and production-bundle browser tests. Remaining placeholders keep
smoke tests; full PDF and iPhone suites arrive with their stories.

Use synthetic data throughout, including fixtures, PDFs, screenshots and logs.
Never copy scanned customer documents into tests. Keep credentials out of test
output and artifacts.

## Running checks

Use the Node and pnpm versions in the root guidance. Run `pnpm install` and
`pnpm check` from the root. The latter runs strict typechecking, ESLint,
Prettier and every workspace's tests, and fails if any check fails. Run
`pnpm --filter @mccarriviera/shared test` to target one package.
CI runs the same checks after `pnpm install --frozen-lockfile` on every pull
request and push to main, with the pnpm store cached. Unit checks need no services.
Then CI generates disposable external credentials, starts pinned PostgreSQL
17.11 and Garage 2.1.0, applies migrations twice, loads the synthetic seed twice, runs database tests, checks generated types and runs
the API integration suite. It builds the API container and removes volumes even
on failure. No deployment credentials or customer data are used.

## Unit tests

Use Vitest for small, isolated tests of shared schemas, validation and pure
logic as they arrive. Test boundary values and rejected inputs as well as happy
paths. The app checks every referenced French UI key and includes negative missing-key
and UI-convention fixtures. The colour/font guard checks style properties and
JSX attributes with colour/colours names, including platform suffixes such as
`underlineColorAndroid`, arrays and object maps. SDK-derived tests cover native
props and style fields typed as colours. The guard also rejects named literals inside conditional, nullish and logical
fallback expressions. Positive fixtures preserve theme-token references, token
keys and strings used only in selection conditions. Its platform tests cover camera permissions, stable streams across callback changes and
cleanup, file selection/cancellation, PDF URL disposal, sharing fallbacks and
normalized signature capture/resize/clear. Contract FR/EN parity remains with
the PDF stories.

DOM adapter tests use jsdom **29.1.1**, pinned for Node **22.21.1**. jsdom 30+
raises the Node minimum ([upstream releases](https://github.com/jsdom/jsdom/releases)).
A fresh-process bootstrap regression removes the optional Zstd API before
importing jsdom and creating a document, catching the worker-startup failure
without disabling the camera/signature tests or adding a runtime shim.

## Database tests

Load the external configuration from [deploy](../deploy/README.md), apply
migrations to disposable PostgreSQL 17 (ADR-0022), and run:

```sh
pnpm db:migrate
export DB_DISPOSABLE=1
pnpm db:seed
pnpm db:seed
pnpm test --filter db
pnpm db:check
```

The integration suite requires separate owner (`MIGRATION_DATABASE_URL`) and
restricted runtime (`DATABASE_URL`) connections and fails when configuration
is absent. It verifies the 19-table catalog, types, limits, status sets, unique
vehicle holds across `awaiting_signature` and `active` on INSERT and UPDATE,
unrestricted `draft`/`closed`/`void` contracts, evidence ownership, owner-level
immutability guards and runtime column grants. Vehicle-hold migration checks
exercise down/up, stale helper grant revocation, and clear failure on existing
conflicts with row, index and grant rollback. Eight independent owner connections exercise the private numbering helpers
for concurrent reservations and same-contract retries; runtime calls are denied. Tests also cover confirmation, rollback,
year separation, missing reservations and counter exhaustion. Fixtures use unique
synthetic identifiers and remain in the throwaway database. CI runs this suite
after fresh migrations and two seed runs. Never target staging or production.

US-007 adds exact INSERT/UPDATE/DELETE snapshots, current-actor attribution,
missing/invalid actor rejection, transactional rollback, server audit/signature
times, file-reference-only evidence, runtime audit-forgery denial and migration
reversal checks. Catalog coverage discovers business tables and fails for missing
or disabled triggers, including future tables; only seven enumerated auth tables,
audit self-recursion and migration bookkeeping are excluded. The four actual
runbook queries are exercised on synthetic related records. Transition-function
tests arrive with their feature stories. No iPhone or PDF feature check applies to this database-only
slice. Class-diagram SVGs and the architecture PDF are rebuilt from PlantUML
when physical columns change.

## API tests

`pnpm --filter @mccarriviera/api test` exercises Fastify injection: health
success/failures, aborted timeouts, strict input validation, sanitized logs,
OpenAPI artifact parity and actual route hook coverage (including generated
HEAD routes and a negative test with misleading metadata). The global guard
resolves current database sessions and active profiles, failing closed on storage
errors. Unit checks also cover auth schemas, sanitized dependency errors and
address normalization. Health and OpenAPI generation remain service-free.
The staff-command boundary mocks filesystem EACCES on open/read, so a root
test runner cannot hide unreadable-password failures. It asserts the fixed
`password_file_unreadable` output, no path/secret leakage or account write,
closed handles, and the unchanged bounded regular-file/mode checks.

`pnpm --filter @mccarriviera/api test:integration` requires the external local
environment and migrated services from [deploy/README.md](../deploy/README.md).
It queries the real PostgreSQL version and business schema with the restricted role, checks authenticated
access to exactly the six local app buckets and rejects anonymous/invalid
storage credentials for each. Missing prerequisites fail the suite.
`pnpm db:check` regenerates types into a temporary directory and detects drift.

The same integration suite creates unique synthetic staff accounts using the
owner connection and calls real Fastify HTTP wrappers through the restricted
runtime connection. It checks native sign-in across app instances, generic
credential errors, persisted password/factor IP limits and spoofed forwarding
headers, first web enrollment, mandatory TOTP, one-use backup codes, strict
cookie flags, token non-disclosure, origin/CSRF checks and transport separation.
Database timestamps exercise native idle renewal, web idle/hard expiry and
pending-flow expiry without long sleeps. Missing/inactive profiles and revoked
sessions fail immediately. Developer tests exercise deactivation, reactivation,
factor/password reset, protected file input, transactional rollback and exactly
one audit-hook invocation per completed command. US-007 additionally verifies
all five persistent semantic events, self-attributed bootstrap, ID-only payloads
without credentials/factors, and rollback on default-writer failure for every
command. A pinned pooled connection proves identity clears after commit and
rollback, and a later actorless auth-only transaction still succeeds.

Run with `DB_DISPOSABLE=1`, both database URLs and the external auth settings.
Files run serially because they deliberately expire/reset the shared persisted
limiter window; individual fixtures use unique accounts and synthetic connection
addresses. Cookie tests use injection so Secure remains enabled. Browser/Keychain
and real-iPhone sign-in checks belong to the frontend stories.

For the local-stack smoke check, follow the disposable CI commands in
[deploy/README.md](../deploy/README.md), start the whole stack and check API
health. Verify the external certificate independently with
`bash scripts/local-signing-certificate.sh --check`. On fresh volumes, inspect
PostgreSQL's database/role inventory and Garage's administrative bucket/key
inventory: one app database, its owner and restricted runtime roles, six private
app buckets and one API key. Repeat initialization and startup on existing
volumes, stop each API dependency and confirm HTTP 503, then restart and confirm
recovery. Container checks require Docker access; record unavailable checks
explicitly. No iPhone check applies to this infrastructure-only US-004 slice.

The auth integration inventory exercises every nonpublic registered route
without a session, including generated HEAD and prefixed plugin routes. Future
business routes extend success/refusal cases with real active, expired, revoked
and enrollment-only sessions. Cover validation, transaction failures, signing
and private storage access without real credentials or customer data.

## Contract PDF tests with Chromium

With the PDF story, render synthetic FR/EN contract cases using the server's
Chromium renderer and pinned fonts/version. Check explicit A4 pages, overflow,
long fields, accents, photo annexes and signature placement. Compare snapshots
for the departure and final PDFs, with and without a stored Retour signature;
review intentional visual changes. Render page 1 with every field at its
maximum length.
Verify the repeated departure signature never appears beside values it does not
cover. Keep the existing documentation template assets intact until their
implementation story. See [ADR-0010](adr/0010-contract-pdf-generation.md).

US-009 part 2 (ticket #31) adds the disposable
[sealing harness](../spikes/sealing/README.md). Root `pnpm check` includes its
service-free Vitest checks; actual Chromium/Python/OpenSSL/TSA integration is
explicitly run through the harness commands. `render` exports hash-bound PDF
geometry and fails on overflow; `verify:stamp` compares every contract page at
72 dpi; `verify` independently checks both libraries with OpenSSL; `tamper`
changes exactly one signed byte. `benchmark` records the 10/30-photo cases and
sampled aggregate Chromium RSS. No spike dependencies enter the API image.

The original maximum-field reference layout failed on page 1. The spike-local
static print style now passes in FR/EN with all contract fields and pricing on
that page, fixed 7.3 pt values, unchanged field limits and unchanged legal text.
`pnpm --filter @mccarriviera/sealing-spike render:test` runs the explicit Python /
Chromium regression: complete maximum values/pricing/legal text, all 30 photos,
ten new damages, one contract page and FR/EN box parity. A deliberately enlarged
text case proves overflow detection still rejects bad layouts. Actual child
bounds give remaining page-1 space in CSS pixels and millimetres; a moved-child
case proves negative headroom is rejected. The four tests require nonnegative
headroom, not a production safety margin: EN currently has only 0.51 mm left.
They need the spike's Python/browser/font setup; it is separate from service-free unit checks.
The eight service-free spike tests include Ł/Đ/Cyrillic certificate extraction,
measured-width wrapping and explicit unsupported-glyph rejection with a bundled,
licensed Inter TTF. `verify:stamp` also rasterizes that font with MuPDF and rejects
warnings, so text extraction cannot mask a broken font or fallback.
The [Part 2 findings](spikes/US-009-findings.md#part-2--stamping-sealing-and-browser-pad-ticket-31)
record the rework and manual readability/reader/device checks for #32. Production
porting remains US-040; story checkboxes stay pending.

## End-to-end tests in a headless browser

With the web app, build its production bundle and test main flows against a
throwaway stack in a headless browser. Cover sign-in and second factor, idle
sign-out, departure, signing, active rentals, return and PDF download. Assert
French UI and both contract languages, session enforcement and browser data
cleanup. Use isolated synthetic accounts and reset services between runs.
Add this build and suite to PR CI when implemented; see
[ADR-0021](adr/0021-web-app.md).

The same spike's explicit `browser:test` command starts its own loopback
endpoint and tests the standalone canvas at 1440/390 px, DPR 2, mouse and
emulated touch, clearing, resize and duplicate-confirm suppression. PNGs and
normalized points must match the stored capture. This is Chromium automation;
physical finger/trackpad and supported-browser usability belong to #32.

### US-003 / US-010 / US-015 browser suite

```sh
pnpm --filter @mccarriviera/app build:ios
pnpm --filter @mccarriviera/app exec playwright install --with-deps chromium
sudo apt-get install libnss3-tools
timeout --signal=TERM --kill-after=60 900 pnpm --filter @mccarriviera/deploy test:stack
```

The harness builds the production web image and starts a disposable HTTPS
Caddy/API/Postgres/Garage stack. It trusts only the stack's exported public CA
in a temporary browser HOME/NSS database and deletes its own configuration,
containers and volumes on success/failure/termination. No TLS or CSP bypass is
used. Both projects exercise navigation, responsive layout, local fonts,
storage checks and isolated API error mocks through Caddy at 390/1440 px.
New real-API checks cover the synthetic password step and restricted secure
flow cookie, pending-session refusal, foreign/missing Origin and cross-site
POST refusal. Traces/videos/screenshots are disabled for the suite so passwords
and cookies cannot enter artifacts. The harness verifies strict headers on
`/`, a deep link and `/api/health`, API no-store on success/error/refusal,
and two real network clients' rate budgets with forged forwarding chains.
Browser probes show inline/third-party scripts and frames are blocked; app
scripts, navigation and fonts work without CSP violations. Only the empty
RN Web/Expo style bootstrap has a hash allowance, enabling CSSOM insertion;
the exported CSS reset is an external stylesheet. Unit checks reject
`unsafe-eval` or `unsafe-inline` in the static/reusable policy and imports.

Live development uses the exact start/stop/edit/revert recipe in
[deploy/README.md](../deploy/README.md#live-development-with-metro): use both
Compose files, bound startup with `timeout 300`, wait for Metro, open a deep
link, check `wss://localhost` in DevTools, edit one synthetic catalogue label,
observe Fast Refresh, undo only that edit and observe restoration. The
loopback-only `Caddyfile.dev` allows eval and same-origin ws/wss solely for
Metro; exact CSS hashes cover only its pinned HTML reset and LogBox styles.
Static mode, CI and this browser suite retain `script-src 'self'`,
without inline scripts or eval exceptions. Rebuild/reconcile the base Compose
file with `--remove-orphans` to return to static mode.

Ticket #41 adds isolated synthetic accounts for each layout and serializes
browser execution. Auth actions are paced against the unchanged shared IP
limits. The suite covers first enrollment/QR/key copy/first TOTP/backup saved
confirmation, reload with cookies, later TOTP and backup sign-in, one-use backup
refusal, wrong/unknown passwords, wrong codes, sign-out and revoked sessions
while open. First visits and new tabs after sign-out have no session-ended
notice. Refused passwords retain e-mail; wrong first codes retry successfully
with the original key/QR and one enrollment request. Later wrong codes retain
the challenge and factor mode. A separate account per layout exercises expired
pending enrollment, material cleanup, retained e-mail, old-authenticator-entry
deletion guidance and successful replacement setup. Disposable PostgreSQL
timestamp fixtures verify idle/absolute API refusal and pending-flow expiry;
no API test routes or relaxed limits are introduced. A mock-clock
browser test covers activity throttling, warning and automatic screen cleanup;
unit clocks exercise the full 12-hour cap, network loss and suspended timers.
Storage-write instrumentation and inspection cover localStorage, sessionStorage,
IndexedDB, Cache Storage and service workers throughout auth journeys. QR tests
decode synthetic local matrices, and browser request checks reject external QR
services. Form tests verify duplicate suppression, autofill, mode-switch clearing
and backup confirmation. Session tests cover direct/query/mutation 401s, resource
disposal, stale replies and failed sign-out retry. Pending-flow clocks verify
the ten-minute boundary, suspended-tab resume and no renewal by refused codes,
rate limits or network errors; late enrollment/verification replies cannot
restore expired material. No auth screenshots, traces,
videos or factor material are retained.

The generic route-error regression runs after accepted startup and exercises
the real QueryErrorBoundary/ErrorScreen at the screen level at both widths. It checks generic
French text, hides a synthetic private response/stack and verifies that retry
removes the failed query and makes a fresh request. The fixture in
`app/e2e/fixtures/route-error.tsx` receives a route wrapper only in the harness's
temporary Caddy build context. Ordinary exports exclude that route. Startup
connection-error recovery is tested separately.

The harness exports only test-runner fixture paths and the name of its disposable
PostgreSQL container. `STACK_POSTGRES_CONTAINER` plus `DB_DISPOSABLE=1` gates
revocation/backdating helpers. Never point those helpers at developer or hosted
databases. Human checks still include same-phone key copying into an authenticator,
physical touch/keyboard usability, current Safari/Chrome/Edge/Firefox and the
staging demonstrations required by the story DoD. iOS export proves import
compatibility; native session/clipboard/activity support remains P7.

Manual browser checks still cover keyboard focus, 44 px targets, wrapping,
text enlargement and current supported desktop/phone browsers. Hosted staging
is #43; no physical iPhone acceptance applies to this local hosting slice.

## Browser checklist (web phase)

The web app is the first release ([ADR-0025](adr/0025-web-app-first.md)). For
each story with a user-facing part, check it on staging in a desktop browser
and in a phone's browser (Safari on iOS or Chrome on Android), at both layouts.
Record the story ID, the commit, the browser and device, the date, the tester
and each result. Attach synthetic evidence only.

As the features become available, verify:

- Sign-in with the authenticator code, sign-out, the idle sign-out and
  revocation.
- The tab bar on a narrow screen and the sidebar on a wide one; keyboard,
  scrolling and French text.
- The in-page camera view on a phone, with the permission granted and refused;
  photo capture, file selection and uploads.
- The signature pad with a finger on a phone, and with a mouse or a trackpad on
  a computer.
- The PDF in the browser's viewer, its download, and sharing where the browser
  offers it.
- Nothing left in the browser's storage after signing out
  ([US-016](stories/US-016-client-data-in-the-browser.md)).

## Real-iPhone checklist

From the iPhone phase ([ADR-0025](adr/0025-web-app-first.md),
[US-095](stories/US-095-iphone-release.md)), for each screen and flow accepted on
the web, use a registered physical test iPhone
and staging build, as required by [ADR-0018](adr/0018-development-and-test-devices.md).
Record story ID, commit/build, device model, iOS version, date, tester and each
result (pass, fail or not applicable with reason). Attach synthetic evidence
and issues; never customer data. A headless browser cannot replace this check.

As the features become available, verify:

- Installation and launch, sign-in/out, Face ID, background lock and revocation.
- Navigation, touch targets, keyboard, scrolling and French text on the device.
- Camera, photo capture, document selection and uploads with permissions both
  granted and denied; no unnecessary local copies remain.
- PDF preview in FR/EN, zoom, page layout and photo annexes on the small screen.
- The signature pad works in portrait and landscape, one drawing fills every
  page, mandatory departure/return signing completes, and cancellation resumes
  safely. A change before signing produces a new preview, and only it can be signed.
- Sealed PDF retrieval and the native share sheet, including cancel and retry.
- Network loss, recovery and duplicate taps without duplicate state changes;
  the app explains its online-only requirement.
- Main departure/return flows match the browser version, and no customer data
  remains in app storage or visible after sign-out.

Device execution is not applicable to US-002, which introduces no user-facing
behaviour. Later PRs record both automated results and relevant device/browser
evidence in their testing notes.

CI first waits for PostgreSQL TCP readiness and Garage, then runs the Garage
initializer synchronously with `run --build --rm --no-deps garage-init`. Its exit status
must succeed before migration and integration checks begin. The initializer is
not selected in `up --wait`: it is a one-shot job, not a long-running service.
The API image normalizes copied file permissions before switching to `USER node`,
so pnpm-written mode-600 manifests do not prevent startup.

Historical signing-service spike results: [US-009 part 1 findings](spikes/US-009-findings.md).

## Staff authentication revision (ticket #7 / PR #25)

The disposable API suite exercises native and web MFA enrollment/challenge,
one-use backup codes, mode-bound/expired/replaced flows, mandatory factors even
without browser headers, immediate deactivation/reset/revocation, and sanitized
logs. Native sessions renew for 30 days idle with a 90-day absolute deadline;
web cookies keep the 30-minute/12-hour policy. Timestamp fixtures check the caps
without long sleeps. IP limit tests inject trusted/untrusted Caddy peers,
forged multi-hop chains, case variants and concurrent failures, and recreate an
app instance to check persistence. Ticket #38 removes password account budgets:
50 wrong passwords across fresh addresses, case variants and native/web modes
still allow correct passwords to reach the factor step in both modes. Concurrent
failures and wrong enrollment passwords cannot lock out an account. IP budgets
still count successes, share native/web requests and recover on window expiry.

Real enrolled-account HTTP checks prove Better Auth 1.7.20's retained factor
protection: 10 consecutive wrong TOTP/backup checks across fresh challenges,
transports and app instances lock factor verification for 900 seconds. Valid
codes are refused during the lock, while correct passwords still start a
challenge. Backdating only the factor lock timestamp proves recovery with fresh
flows and clears the counter; a separate case proves the five-failure challenge
cap and successful-verification reset. Initial enrollment retains its existing
IP protection. Repeated, interleaved credential cases compare response content,
headers/cookies and timing for wrong, unknown and inactive accounts in both
modes. Instrumentation observes exactly one real library password verification
or dummy hash on every request without replacing the costly work. Failed
password/enrollment transactions leave no usable credentials or partial writes.

`db` integration checks include owner-only profile activation and auth flow mode
storage. Upgrade verification applies the additive MFA migration over synthetic
legacy sessions; those password-only sessions must be removed. US-007 verifies persistent command audit generation alongside hook tests.
Native/web MFA and failed-password/unknown-account limiter cases also assert
that auth-only operations create no business audit rows or system profiles.
They intentionally carry no staff actor, as confirmed on 2026-11-18; business
writes and every staff command still require one.

## Private file integration (US-006 part 2, ticket #8)

The API suite uses real authenticated sessions, PostgreSQL and Garage for
presigned PUT → confirmation → filing → row-ID GET, both download row types and
all three filing buckets. Synthetic JPEG, PNG and PDF prefixes exercise type
recognition; no customer files are used. Shared schemas check every kind/type
combination and exact byte boundaries. Garage cases cover wrong types, magic
mismatch, actual/declarative size violations, Content-Type binding, backdated
expired links, wrong owner, unconfirmed/rejected/used/old uploads, concurrent
use and rollback. A replacement during copying is simulated at the storage
boundary while actual reads/copies still use Garage; the final SHA check must
refuse it. Replaying the original PUT after filing leaves final bytes unchanged.

Cleanup tests check pre-commit refusal, rollback/orphan retention, failed-delete
retry accounting and no key reuse. File methods, including generated HEADs,
are checked with active, anonymous, enrollment-only, expired, revoked and
inactive-profile sessions. Logs are checked for absence of signed URLs, query
strings, file names and tokens. The dependency test reads back exactly six
private buckets and the one-day incoming lifecycle rule. Run API integration
and database integration sequentially because migration reversal checks change
shared schema. Scaleway no-delete/versioning controls and physical lifecycle
expiry require staging verification in #44; Garage cannot enforce those policies.
No browser/iPhone feature acceptance applies to this backend slice.

## Staging delivery (US-004 part 2b, ticket #43)

Run `timeout --signal=TERM --kill-after=60 600 pnpm --filter @mccarriviera/deploy test:staging`
after the other schema-mutating integration suites. Requires Docker/Compose and
`systemd-analyze`; it publishes no host ports, uses a unique project, synthetic
external mode-600 configuration and test-owned volumes, and cleans up on exit.
The bootstrap job runs as the host test process's numeric UID/GID, preserving
mode 0600 on its single password-file bind mount even on GitHub's uid-1001
runner. A separate default-node-user check reads the same synthetic file with
numeric owner 1000:1000 and executes a later account command with protected
operator env files, matching the VM account commands. Run this suite under
uid 1001 when checking that regression locally; do not make passwords world-readable.
CI runs it before publishing main images; PR images are built without pushing.
It validates the actual staging Compose file, built-image Caddy configuration
and systemd service/timer (isolating the installed executable path), with invalid
variants proving the validators reject errors. It builds runtime, web, migration
and complete-release targets. The test substitutes Garage for Scaleway and a
socket-aware HTTP tunnel fixture for cloudflared, never a real tunnel token.

Real Caddy/API requests check that only cloudflared's fixed peer can supply
CF-Connecting-IP, that Caddy replaces forged forwarding chains, and that only
Caddy can supply API client IPs. Two synthetic peers keep independent password
budgets; missing/malformed edge headers fall back to the tunnel peer. Shared CSP,
HSTS and no-store/error headers and secure __Host- auth cookies remain enabled
with the public HTTPS origin despite the internal HTTP transport. Empty startup
creates no accounts/business fixtures; the guarded seed is tested explicitly.
A compatible migration followed by a failing migration proves committed DDL
remains and the existing API stays usable, including after recreation.
Three release configurations retain one PostgreSQL container and a stable
absolute mode-0644 initializer installed by the real deployer. After pruning
the first bundle, PostgreSQL restarts with the same container ID, preserved
synthetic rows/schema and healthy API. No automatic PostgreSQL recreation is
used. Process tests also verify installation before Compose, custom state
directories, ignored caller/env overrides, retained inode/content and fail-closed
installation or invalid-file errors.

`pnpm check` also runs process-boundary deployment tests for locking, no-change,
incomplete/pull/validation/migration/restart/health failures, signal interruption,
durable recovery before registry lookup and explicit compatible commit rollback.
They also check that a failed bundle is skipped on subsequent polls until a
different release or explicit `--retry`, and that PR jobs are read-only while
only marker promotion uses concurrency. The commit-matched seed is exercised
through an explicit operator container with an external owner env file.
They assert no automatic schema reversal or volume removal, retained successful
migration state, restored previous image/configuration and sanitized output.
The real stack complements these isolated transaction tests.

The first-start failure/retry case runs the deployment CLI three times, including
all failed health probes. It uses a bounded 10-second test deadline, like the
other longer process cases, to allow subprocess startup alongside the app's DOM
tests in `pnpm check`. Each CLI invocation retains its own 10-second timeout;
deployment health/retry behaviour and assertions are unchanged.

A person must complete #44 and follow the [staging deployment guide](../deploy/README.md#staging-pull-deployment-us-004-part-2b-ticket-43)
for real private GHCR access, Cloudflare's edge header handling and HTTPS,
Scaleway policy enforcement, first start, merge/redeploy and compatible rollback.
CI cannot prove those external account settings. Production is out of scope.

## Vehicle API (ticket #34, US-020–025)

Shared tests cover required/strict fields, uppercase preservation, length and
integer boundaries, nonempty patches and bounded query defaults. Injected API
requests check all six endpoints plus generated HEADs, actual session hooks,
validation, actor forwarding, no-store responses, typed failures, sanitized logs
and OpenAPI regeneration without a database.

On the disposable PostgreSQL 17/Garage stack, run these **sequentially** after
loading the external local configuration and applying migrations:

```sh
export DB_DISPOSABLE=1
pnpm test --filter db
pnpm --filter @mccarriviera/api test:integration
pnpm db:check
pnpm check
```

Database tests cover restricted status functions, legal/illegal transitions,
missing actors/rows, attributed audit snapshots and reversal/reapplication of
the fuel NOT NULL migration, including refusal of legacy nulls without a
backfill. API integration uses synthetic vehicles and real staff sessions for
creation/duplicate races, accent/separator/literal search, every filter/sort,
pagination/ties, nullable projections, existing reference/damage/history data,
last-write-wins audits, unchanged signed snapshots, atomic rented km/fuel
refusal and a concurrent rental transition blocked by the row lock. Archive and
restore retain history and respect default visibility. Every method and HEAD
rejects anonymous, pending-factor, expired/revoked and inactive-profile sessions;
valid browser access and trusted-Origin write protections are also checked.
Schema-mutating database suites must finish before API integration starts.
This ticket has no screens; browser/device acceptance follows in the web ticket.

## Vehicle web (ticket #59, US-020–025)

Run `pnpm check`, `pnpm --filter @mccarriviera/app build:ios` and the existing
disposable-stack suite:

```sh
timeout --signal=TERM --kill-after=60 900 pnpm --filter @mccarriviera/deploy test:stack
```

CI runs this same browser suite. `deploy/e2e/vehicle-fixtures.sql` is loaded only
by the disposable harness, with synthetic available/rented/maintenance/archived
vehicles, a reference metadata fixture and enough rows for pagination. Dedicated
synthetic staff accounts exercise real cookie authentication and vehicle writes.
No production seed, API route, database rule or accepted ADR is changed.

At 390 and 1440 px, `vehicles.spec.ts` covers Home, the + menu, normalized and
accented search, every filter/sort/direction, paging/reset, responsive selection,
creation, duplicate plate errors, editing, confirmed archive/restore and empty
feature sections. Reference metadata presence is distinct from image rendering:
both presence cases show the fixed 72 × 52 placeholder; only absent sets show
« Photos de référence manquantes ». No photo downloads occur until #36 and its
web follow-up supply the photo IDs. Targeted mock responses cover rented edits,
transition conflicts, refresh events, offline writes and a mutation 401. Storage
instrumentation checks local/session storage, IndexedDB, Cache Storage and
service workers through the journey and after sign-out/session loss. Client and
form tests cover shared validation boundaries, original plate spelling, typed
errors, malformed responses, cancellation and late-response rejection.

`vehicles-rework.spec.ts` keeps unsaved add/edit fields and their DOM nodes
across 390/900/799/800 px, and checks that Home pagination and expanded repaired
damages survive resizing. Delayed responses verify that search/filter/sort/page
requests keep the previous rows visible, show loading feedback and wait before
paging again. Browser assertions cover pressed filter/sort/fuel states and the
catalogue name Ajouter for the + menu; new vehicles require explicit fuel entry.

Ticket #62 extends the same specs at phone (390 × 844) and laptop (1440 × 1000)
widths. Geometry assertions check the compact 44 px Home actions beside Votre
flotte, the unchanged full-width card/form actions, and the first default phone
row inside the unobscured scroll viewport with scrollTop zero. Tests cover folded
criteria, the non-default status/sort/direction count, resizing and retained
selections. A browser clock verifies that rapid AB-123 typing sends one request
after 300 ms, keeps previous rows while loading, preserves immediate filter/sort
changes and cancels typing on unmount. Mocked totals 0/1/25 hide paging; 26 rows
exercise Page suivante and Page précédente. Form checks assert the revised
mileage message and reject spaces, decimals and the integer overflow before any
POST. Archive/restore checks cover the visible page beneath the translucent
scrim, opaque panel, named confirmation, modal focus, Escape/cancel, offline
feedback and storage instrumentation. Existing real-API/conflict journeys use
the new labels and expand phone criteria before choosing them.

A person must still check `https://localhost` and staging
(`https://stg.renotech.work`) in current Chrome, Edge, Firefox and Safari at both
widths, and real touch pull-to-refresh in iOS Safari and Android Chrome. Confirm
keyboard/modal focus, French labels, control targets, wrapping and no horizontal
overflow. These checks do not require or authorize a production deployment.

## Client API (ticket #35, US-030–032)

Shared tests exercise every field limit, strict/nonempty patches, optional/null
values, real calendar dates, server-time future-birth rejection (including today
with a fixed clock), query bounds, UUIDs and concrete future collection items.
The pure completeness tests remove each R-03 field and check null/blank handling
and optional model fields. Injected routes cover the six methods including
HEADs, actual session hooks, validation/actor forwarding, duplicate confirmation,
maximum Unicode bodies, no-store responses and privacy across warnings/errors.
The OpenAPI test compares the committed artifact with offline generation.

Run `pnpm check` and, on the migrated disposable PostgreSQL 17/Garage stack,
`pnpm --filter @mccarriviera/api test:integration`. Database suites must finish
before API integration, since they temporarily reverse migrations. The client
integration cases use real restricted-role HTTP writes and native/web staff
sessions to check each search key (case, accents and decomposed accents), literal
wildcards, empty-query ordering, ties/pagination, minimal/all-field creation,
each duplicate rule and explicit confirmed insertion, no audit on warnings,
full/nullable reads, every editable field, last-write-wins audits, failed-write
rollback and unchanged signed client snapshots. They compare full stored rows
with audit before/after values, and exercise anonymous/pending-factor/expired/
revoked/inactive sessions plus browser Origin protection. Captured logs exclude
synthetic client values. Run the focused client integration file with
`TZ=Pacific/Auckland` as well to check calendar-date round trips independently
of the server timezone. This API slice introduces no screens; browser/device
acceptance belongs to the web ticket.

Ticket #64 adds every name-order example for Jean Dupont, partial words,
extra whitespace, absent words, null first names and mixed/decomposed accents.
Both phone fields exercise all combinations of spaced, dotted, compact,
hyphenated and slashed storage/search, plus partial matches and exclusions.
Licence/ID search and duplicate comparisons cover both formatting directions,
case and all four separators, including numbers empty after separator removal.
Tests keep `%`, `_`, quotes and SQL-looking text literal in names and number
fields. Duplicate warnings leave row/audit counts unchanged; explicit
confirmation creates a distinct attributed record. Detail and database reads
verify the exact entered strings, and captured logs exclude the new values.

## Client web (ticket #65, US-030–032)

Run `pnpm check` for the workspace checks and
`timeout --signal=TERM --kill-after=60 900 pnpm --filter @mccarriviera/deploy test:stack`
for the disposable browser stack. The expanded serial suite has a 600-second
browser limit within the 900-second stack limit, including image builds and cleanup.
Unit tests cover typed API responses (including duplicate warnings),
calendar dates, shared validation, changed fields and explicit nulls, draft
retention, session cleanup and late replies.

At 390 and 1440 px, `app/e2e/clients.spec.ts` drives the real local API and
database using `deploy/e2e/client-fixtures.sql`: invented clients, including
namesakes, incomplete records and enough rows for pagination.
`app/e2e/clients-acceptance.spec.ts` mocks the session and client API for
refresh timing, offline state, session loss, modal behavior, attention colour
and title-button geometry. Both use synthetic data only.

To check the real client journey for navigation races, run:

```sh
timeout --signal=TERM --kill-after=60 900 pnpm --filter @mccarriviera/deploy test:stack clients.spec.ts --project=laptop --repeat-each=5
```

The harness forwards Playwright arguments and provisions a separate first-time
enrollment account for each client repeat and layout. Newly created clients use
repeat-specific names and document numbers, keeping the fixed search fixtures
and intended duplicate warnings stable. Other real-auth journeys still use
single-run accounts; repeating the vehicle or auth suites needs separate isolation.
After returning from a record, the client and vehicle tests wait for the list
route and its content before typing or changing list criteria: the outgoing
wide record also contains those controls.

- Search names in either order and without accents, spaced phone numbers,
  licence and ID numbers. Distinguish namesakes by birth date and city.
  Check paging, responsive record selection and « Nouveau client » with no matches.
- Start from Home’s + menu and Clients. Save with only Nom and with every field.
  Type date digits sequentially to check automatic JJ/MM/AAAA separators and
  ISO request values; prefilled dates remain editable and can be cleared.
  Reject a future birth date. Exercise all three duplicate choices, including
  cancelling and confirming draft loss before opening a candidate, and visible
  confirmation errors inside the duplicate window.
- Edit and clear a field. Complete the missing Départ fields and check that
  the notice disappears. Check refresh, the offline banner and disabled writes.
  Inspect the page URL for search text and local storage, session storage and
  IndexedDB for client data after the journey and session loss.
- Check compact client and vehicle add buttons on the title row at both widths
  and compact back and refresh controls on wide vehicle records. Keep the
  full-width checks for Départ, Retour and « Enregistrer » in the vehicle suite.

Manual verification remains pending on `https://localhost` and
`https://stg.renotech.work` in a laptop browser and a real phone browser.
Repeat the journeys with synthetic records, checking keyboard types, autofill,
draft preservation on resize, foreground refresh and sign-out. The installed
iPhone check follows in the native phase (ADR-0025).
