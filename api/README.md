# API

US-004 skeleton and US-010/012/015 server-side authentication;
ADR-0012/0013/0016/0019/0021/0022. Fastify with shared zod request
and response schemas, Kysely/pg and an authenticated S3 HeadBucket probe.
`GET /api/health` (and generated HEAD) returns `{ database, storage }`, each
`ok` or `error`: 200 only when both succeed, otherwise 503. Each parallel probe
has a bounded timeout; database connection/query/statement timeouts and S3
abort prevent dependency failures from holding requests open.

Run the [local stack](../deploy/README.md), or load its external environment and
run `pnpm --filter @mccarriviera/api start`. The host port defaults to 3001.
Shutdown closes database connections and the S3 client.

`pnpm --filter @mccarriviera/api openapi` regenerates `openapi.json` from the
shared schemas. A unit test compares the artifact with runtime generation.
Run `pnpm format` after generation, then `pnpm check`, so the committed JSON
also satisfies the repository's formatting checks.
There is no Swagger UI route. `test` runs injected unit requests;
`test:integration` requires the migrated disposable Postgres 17 and initialized
Garage described in the deployment guide, and fails on missing configuration.

Pino logs contain a generated timestamp, event, normalized method and HTTP status
only for requests. Request bodies, headers, URLs, query strings, IPs, caller
request IDs and raw errors are excluded. Configuration errors are sanitized.
The registered-route audit enumerates GET and automatically generated HEAD
routes. Health and the six exact sign-in/continuation POST routes below are
public. Every other route attaches the actual `requireSession` preHandler.
A global guard resolves the session and active profile from Postgres on every
request; a metadata flag cannot satisfy the audit. It fails closed on database
errors with a sanitized `auth_storage_unavailable` event and 503 (so clients can
retain their credentials during an outage). `request.staff` supplies the staff/user/session IDs to later routes.

## Authentication contract

Better Auth is pinned to 1.7.20. Its password hashing, database adapter, sessions
and two-factor plugin run internally; its wildcard handler, signup, e-mail
reset, factor disabling, trusted-device bypass and administration endpoints
are never mounted. Account commands are in [the runbook](../docs/runbook.md).

| Method/path                     | Input                                             | Result                                                                 |
| ------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------- |
| POST `/api/auth/native/sign-in` | `{ email, password }`                             | `{ next: "enrollment" \| "challenge", flowToken }`; no active session  |
| POST `/api/auth/native/enroll`  | `{ flowToken, password }`                         | `{ totpURI, backupCodes }`; first enrollment only                      |
| POST `/api/auth/native/verify`  | `{ flowToken, kind: "totp" \| "backup", code }`   | `{ token, session }`; native bearer (see integration open point below) |
| POST `/api/auth/web/sign-in`    | `{ email, password }`                             | `{ next: "enrollment" \| "challenge" }` and a restricted flow cookie   |
| POST `/api/auth/web/enroll`     | `{ password }`, flow cookie                       | `{ totpURI, backupCodes }`; first enrollment only                      |
| POST `/api/auth/web/verify`     | `{ kind: "totp" \| "backup", code }`, flow cookie | Public session shape and the complete web-session cookie               |
| GET `/api/auth/session`         | Active native bearer or web cookie                | `{ staffId, displayName, mode, expiresAt }`                            |
| POST `/api/auth/sign-out`       | `{}`, active session                              | Revokes current session; clears web cookies                            |

Enrollment must verify a TOTP before any business access. Backup codes are
delivered during enrollment and each is consumable once after enrollment.
Render the URI/QR locally; it contains a secret. Every new native or web sign-in
needs a factor. Native body flow tokens and web flow cookies authorize only enrollment/
verification and expire after 10 minutes. A new sign-in replaces that identity's
pending flow in the same mode. Completing first enrollment invalidates all other
pending enrollment contexts in both modes.
All auth responses use `Cache-Control: no-store`. No web token is returned in
JSON or a bearer response header. Only successful native factor verification
returns an active token.

Native requests use `Authorization: Bearer <token>`, without cookies, Origin or
browser fetch headers. Native sessions renew to 30 days from each use, capped at
90 days from immutable
`authenticated_at` (the original password authentication). Factor completion does
not reset that time. An expired session requires password and factor again. Web uses
`__Host-mcr-session`: HttpOnly, Secure, SameSite=Strict, Path=/, no Domain.
Every request renews its 30-minute idle limit, capped at 12 hours from password
authentication. The web and native contexts share credentials but sessions
cannot be substituted between transports. Mixed credentials are refused.

Serve browser and API under the same HTTPS origin. Set `AUTH_BASE_URL` and
comma-separated `AUTH_TRUSTED_ORIGINS` to exact HTTPS origins, and a random,
server-only `AUTH_SECRET` of at least 32 characters. Browser POSTs must carry a
trusted Origin; GET/HEAD may omit it. Cross-site fetches are refused. CORS is
not enabled, and native token responses are not exposed to browser origins.
Missing browser headers do not attest an iPhone or replace a second factor.
Every native sign-in also requires MFA. Face ID only unlocks the local app. The
explicit API routes do not serve Better Auth's Expo plugin protocol. This is an
open point: ADR-0012 and US-010 AC3 still require that integration. The developer
must reconcile the mismatch before the front-end ticket. Direct bearer storage
with expo-secure-store is an option for that decision, not an approved mechanism.
Screens and device integration remain their own stories.

Passwords need 12–128 characters when provisioned/reset. Unknown e-mail,
inactive accounts (even with their correct password) and wrong passwords return
the same `401 { error: "invalid_credentials" }`, without cookies. Every request
still performs Better Auth's real password verification or dummy password hash;
inactive accounts have no fast rejection path. Factor failures return
`invalid_factor`. Password entry points share a persisted
3-per-10-second limit per client IP; enrollment/TOTP/backup entry points share a
separate 3-per-10-second IP limit, returning `429 { error: "rate_limited" }`.
Both groups are shared across native/web, count all requests including successes,
and survive app restarts and authentication rollback. IPv4-mapped addresses
share their IPv4 bucket; IPv6 addresses share their /64. Keys are HMACs rather
than stored IPs. IPs/user agents are not stored on sessions.

There is no password account budget, including enrollment password checks
(ticket #38, US-010/US-015, ADR-0012, F-33). Wrong passwords from other addresses
cannot block a correct password: within its IP budget, it always starts the
enrollment or authenticator step. Failed password/enrollment work rolls back;
it creates no usable session or flow.

After enrollment, Better Auth 1.7.20 enforces **10 consecutive failed sign-in
code verifications per account**, shared across TOTP/backup codes, native/web,
IP addresses and replacement challenges. The tenth failure starts a **900-second
(15-minute) factor lock**. While locked, even a valid TOTP or unused backup code
returns `429 { error: "rate_limited" }`; correct passwords still start challenges.
A successful factor verification or expiry of the lock clears the count. This
is a consecutive-failure policy, not a rolling 15-minute attempt window.
Each sign-in challenge additionally permits **five failed code checks**; the
next check invalidates it and returns generic `401 invalid_factor`, requiring
another password sign-in. Factor errors commit the library's counters and
challenge invalidations before being returned. Initial enrollment confirmation
uses the pending library session and the shared factor IP limit; these library
account/challenge counters apply to enrolled sign-in challenges.

Residual risks: distributed password guessing scales with the number of source
addresses, because there is no account-wide password cap. A guessed password
still requires the authenticator or a backup code; someone who knows the password
can exhaust the account's factor limit. A shared IP can also exhaust either IP
group and temporarily prevent legitimate requests from that address. Review
these risks when tuning limits and verifying proxy configuration.

No schema migration is required for #38: `auth_rate_limits` and all its columns
remain in use for IP limits, and the factor count/lock columns remain in use by
Better Auth. Obsolete HMAC password-account rows expire through the existing
10-second limiter cleanup; deployed IP counters are preserved.

`TRUSTED_PROXY_IP` is optional: unset/empty means Fastify trusts no forwarding.
Behind Caddy set it to the single literal address the API sees as its immediate
peer. Only that peer at hop zero is trusted; earlier entries in a forged
X-Forwarded-For chain cannot replace the rightmost client supplied by Caddy.
Caddy's default reverse_proxy forwarding appends the connection client address
and ignores untrusted incoming X-Forwarded-* values. Restrict API ingress to the
proxy in deployed environments and update the setting if its address changes.
Do not set a subnet, hostname, hop count or `true`. Direct local mode remains
usable without this variable. Leaving it unset behind a shared proxy combines
all clients into one IP bucket: an anonymous request every ~3 seconds can deny
staff sign-in continuously. Configuring/verifying the Caddy peer is a staging
and production prerequisite (US-004).
Better Auth's server API bypasses its HTTP limiter, so wrappers apply these
limits explicitly, including in development/tests. See its
[rate-limit documentation](https://better-auth.com/docs/concepts/rate-limit).

Cookie caching and library refresh are disabled. The session resolver performs
a conditional database UPDATE to check and renew the current session, preserving
the hard cap. Account/factor operations share a per-identity advisory transaction lock,
serializing challenge completion with deactivation/reset. Library runtime schema
introspection is disabled for transaction-bound Kysely instances (its connection
helper does not support transactions); migrations, `db:check` and integration
tests validate the mapped storage. Health and offline OpenAPI generation do not
connect to authentication storage.

Better Auth 1.7.20 stores raw session tokens; it has no supported session hashing
option across creation, lookup and MFA. A database reader could replay a complete
session token until expiry/revocation. Keep database access restricted, tokens out
of logs, session caches disabled and expiry/revocation enforced; see the explicit
trade-off in [ADR-0012](../docs/adr/0012-authentication-and-authorisation.md).

## Attributed business transactions (US-007, ticket #9)

Use `withActor(db, request.staff.staffId, async (trx) => ...)` from `src/db.ts` for
business writes, with the profile UUID resolved by the session guard (the
session's profile field is `staffId`). Pass the transaction to every query and
audit hook. `setTransactionActor` is available for transactions that need to
allocate the first bootstrap profile UUID before inserting it. The setting is
transaction-local and clears on commit/rollback; business triggers reject
missing/invalid actors instead of falling back to a row's original creator.
The runtime role cannot forge audit rows or call private number helpers.

Authentication entry points in `auth.ts` intentionally remain actorless: they
write only `auth_users`, `auth_accounts`, `auth_sessions`, `auth_verifications`,
`auth_two_factors`, `auth_flows` and `auth_rate_limits`. Those credential/ephemeral
tables are excluded from audit. Unknown accounts, wrong passwords, factors and
rate limits must not invent a system actor or be attributed to the target.
`staff_profiles` is business data and is not excluded.

Developer staff commands always establish an active profile actor (bootstrap
self-attributes). `pendingAuthAudit` now invokes the owner-only SQL audit writer
in the command's transaction for all five `staff_*` actions. Payloads contain
only action and target profile ID; credentials and factor material never enter
audit JSON. Profile triggers also record INSERT/UPDATE snapshots. Writer failure
rolls back credentials, activation and session/flow revocation together. See
[the runbook](../docs/runbook.md) for commands and history queries.

## Private file storage (ticket #8, US-006; ADR-0007/0014/0019)

All file routes require an active staff session, with the same native/web
transport and Origin checks as other business routes. Staff have the single
full-access role of ADR-0012. No request accepts a bucket, storage key, file name
or a caller-selected expiry. Link responses have `Cache-Control: private,
no-store, no-cache, max-age=0, must-revalidate`; signed GETs also override the
object's cache policy and expiry so the browser does not retain the file.

| Method/path                              | Input                         | Result                                                                                                    |
| ---------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| POST `/api/uploads`                      | `{ kind, contentType, size }` | 201 `{ id, url, contentType, expiresIn: 300 }`; PUT to `incoming/{id}` with the exact Content-Type header |
| POST `/api/uploads/:id/confirm`          | UUID; no body or query        | `{ id, size, contentType, sha256 }`; only the uploader                                                    |
| GET `/api/photos/:id/download`           | Photo UUID; no query          | `{ url, expiresIn: 300 }` for the row's condition-photo key                                               |
| GET `/api/client-documents/:id/download` | Document UUID; no query       | `{ url, expiresIn: 300 }` for the row's client-document key                                               |

Photo kinds are `reference_photo`, `damage_photo` and `dashboard_photo`, all
JPEG only. `client_document` and `vehicle_document` accept PDF, JPEG or PNG.
The **recommended** photo cap is 5 MiB (5,242,880 bytes): the app should resize
to about 300 KB, 1600 px on the long edge and JPEG quality about 0.7. Documents
have a 10 MiB (10,485,760 byte) cap. Sizes must be positive integers. Signatures
and PDFs have no upload-link route; signing writes them on the API.

A signed PUT binds Content-Type but cannot enforce size or real type. On
confirmation the API streams the object with a byte/time bound, recognizes its
first bytes and computes SHA-256. Both real size and type must match the
declaration. A mismatch commits a rejected marker, then deletes the temporary
object and returns `400 upload_rejected`; deletion failure leaves it for
lifecycle cleanup. Verification is single use. Missing/wrong-owner IDs return
404; missing objects return `409 upload_missing`; already verified, rejected,
used or 24-hour-old uploads return `409 upload_unavailable`. Dependency failures
are sanitized as `500 internal_error`, with no raw storage error, URL, query
string or name in logs. An absent file service returns `503 files_unavailable`.
Unknown photo/document IDs return 404.

`createUploadFiler(db, storage)` in `src/file-uploads.ts` is an internal module
for #36/#37 and handover features. Call its returned function with the caller's
`withActor` transaction, current staff ID, and an array of
`{ uploadId, expectedKind, finalKey, recordId }`. Generate the final key and
record UUID on the server, fresh for **every attempt**, including retries. The
module validates ADR-0014's ID-only path for the expected kind, the record UUID
and the extension matching the verified type. The module
locks uploads in a stable order, checks owner, kind, state and the database's
24-hour deadline, and serializes competing writes to the same destination.
It refuses an existing key, including an orphan from a failed transaction.

Filing replaces incoming object headers with the verified type and a private
cache policy; caller-supplied encoding, disposition and metadata are discarded.
Each copy is conditioned on the incoming ETag and its final snapshot is checked
against the verified size, type and SHA-256 before use is marked. A concurrent
incoming PUT therefore cannot change accepted evidence. The result's `files`
are identified by upload/record ID and include bucket, storagePath, size, type
and SHA-256 for the consumer rows; they are sorted by upload ID. Insert those
rows in the same transaction and let any error roll the entire transaction
back. The polymorphic consuming-record identity does not create the future
`vehicle_documents` table or its routes.

After the transaction **commits**, call the result's `cleanup()`. It checks
committed use markers through the outer database connection before deleting
incoming objects, and returns `{ pending }` for failed deletions, which can be
retried or left to lifecycle expiry. Calling it before commit or after rollback
fails with `upload_not_committed`. Never compensate for rollback by deleting a
final copy: it stays as a harmless orphan, without a consumer row. The module
has no evidence deletion operation. Replaying a still-live PUT only changes
incoming; it cannot reach the filed key.

`S3_ENDPOINT` is the API's internal endpoint. `S3_PUBLIC_ENDPOINT` optionally
sets the browser-reachable signing endpoint (never rewrite a signed URL's host).
Compose uses `http://garage:3900` internally and `http://localhost:3900` for
links. On staging/production, use the public HTTPS S3 endpoint and override
`S3_INCOMING_BUCKET`, `S3_CONDITION_PHOTOS_BUCKET`, `S3_CLIENT_DOCUMENTS_BUCKET`,
`S3_VEHICLE_DOCUMENTS_BUCKET`, `S3_SIGNATURES_BUCKET` and
`S3_CONTRACT_PDFS_BUCKET` with private environment-specific names. Their local
defaults are the six logical bucket names. See [deployment policies](../deploy/README.md).

## Local same-origin HTTPS (US-004 part 2a)

The supported browser API is `https://localhost/api/`, behind local Caddy.
Compose sets `AUTH_BASE_URL` and `AUTH_TRUSTED_ORIGINS` to `https://localhost`
and `TRUSTED_PROXY_IP` to its fixed peer `172.30.40.10`. Caddy overwrites the
forwarded client chain and applies reusable security headers and no-store to
every API response. Port 3001 stays loopback-only for HTTP diagnostics; it is
not a browser sign-in address. See [local setup and CA trust](../deploy/README.md).
Existing external config files need only those three nonsecret settings updated;
retain all generated credentials. Cookie and Origin policies remain enforced.
The stack acceptance test provisions a synthetic account with the existing
staff command and checks the pending-factor cookie through real TLS/Caddy.

## Vehicles (ticket #34, US-020–025)

ADR-0007/0019/0024. All routes require a complete, active staff session and
return `Cache-Control: no-store`, including errors. Browser writes retain the
trusted-Origin requirement above. Vehicle writes use the session's staff ID in
an attributed transaction; the database triggers record before/after values.

| Method/path                      | Input                           | Success                                |
| -------------------------------- | ------------------------------- | -------------------------------------- |
| POST `/api/vehicles`             | Vehicle creation fields         | 201 vehicle                            |
| GET `/api/vehicles`              | List query below                | 200 `{ items, total, page, pageSize }` |
| GET `/api/vehicles/:id`          | UUID                            | 200 vehicle detail                     |
| PATCH `/api/vehicles/:id`        | Nonempty partial vehicle fields | 200 vehicle                            |
| POST `/api/vehicles/:id/archive` | UUID, no body                   | 200 vehicle                            |
| POST `/api/vehicles/:id/restore` | UUID, no body                   | 200 vehicle                            |

Creation requires `plate`, `makeModel` (the existing combined make/model field),
`currentKm` (integer 0–2147483647) and `currentFuel` (integer eighths 0–8).
`fuelType` defaults to `unleaded_95`; supported codes are `unleaded_95`,
`unleaded_98`, `diesel`, `electric`, `hybrid`, `lpg`, `other`. Optional `colour`
and `notes` default to null. Limits: plate 20 characters, make/model and colour
80, notes 500. Plates are uppercased, preserving entered separators and outer
spaces; uniqueness ignores ASCII spaces and dashes. Empty or separator-only
plates and blank make/model are refused; no registration format is imposed.
Unknown keys are refused. Create/edit have an 8192-byte body limit to fit the
maximum Unicode field lengths. Other routes keep the app's 1024-byte limit.

PATCH accepts the same fields, without defaults. Null clears colour/notes;
other fields cannot be null. Identity fields can change in every status.
Km/fuel edits on rented vehicles fail atomically, even in a mixed patch.
The row is locked before checking status. Last write wins; every successful
edit remains in the audit trail. Signed contract snapshots are never updated.
Archive accepts only available/maintenance vehicles; restore accepts only
archived vehicles and makes them available. SQL functions perform those status
changes; runtime still has no direct UPDATE privilege on status. Records and
history are retained.

List query defaults: `search=`, `status=all`, `sort=default`, `direction=asc`,
`page=1`, `pageSize=25`. Page is bounded to 1–1000000; page size to 1–100.
Search is at most 80 characters, case/accent-insensitive, and matches literal
substrings of plate or make/model. Plate search ignores ASCII spaces/dashes;
`%` and `_` are literal characters. Accent folding uses PostgreSQL's Unicode
normalization, without an additional extension. Filters: `all` excludes archived;
`available`, `rented`, `maintenance`, `archived` select exactly that status.
Sorts: `plate`, `model`, `status`, `plannedReturn` accept `asc`/`desc`.
The default always puts rented vehicles first, then soonest planned return;
`direction` applies only to explicit sorts. Missing returns sort last in both
directions. Plate ascending and UUID ascending break ties. Filtering/sorting
precede pagination; items and total share a repeatable-read snapshot.

List items contain ID, plate, make/model, current km, status,
`hasReferenceSet`, nullable `renterName` and nullable `plannedReturn`.
Rental data comes from the active contract's current revision, only for rented
vehicles. A contract awaiting signature leaves the vehicle available; departure
eligibility is US-050. Detail contains all vehicle fields and creation metadata,
nullable `currentReference` (ID, takenAt, author ID/display name), `openDamages`,
`repairedDamages`, nullable `activeContract`, `contractHistory` (closed/void
contracts, newest creation first) and `maintenanceHistory` (newest start first).
Damage summaries include photo row IDs, comment, found date/stage/contract,
nullable decimal-string estimate/mode and repair date/maintenance ID. Contract
summaries include ID, number/status, renter, departure/planned return, completed
return and creation dates. Maintenance summaries include ID, kind, description,
start/finish dates, km and creation date. Deterministic IDs break date ties.
Existing linked records are read; absent features return typed empty arrays or
null objects. Photo-set/document/contract/maintenance creation workflows and the
web screens remain separate tickets. Photos use the existing row-ID download
route; storage keys are never returned here.

Errors use the shared `{ error }` contract: 400 `invalid_request`, 401
`unauthorized`, 404 `not_found`, 409 `vehicle_plate_exists` (create/edit),
`vehicle_rented` (km/fuel edit), or `vehicle_status_conflict` (archive/restore).
Offline schema generation does not open a database; an authenticated request
without an injected service gets 503 `vehicles_unavailable`. Unexpected failures
return sanitized 500 `internal_error`; session storage outages retain the
existing 503 behavior.

## Clients (ticket #35, US-030–032)

Under ADR-0007/0011/0013/0019, all client routes require an active staff session
and send `Cache-Control: no-store`, including errors, warnings and generated
HEADs. They use shared zod schemas and appear in the generated OpenAPI artifact.

| Method/path              | Input                                               | Result                                                               |
| ------------------------ | --------------------------------------------------- | -------------------------------------------------------------------- |
| GET `/api/clients`       | `search`, `page`, `pageSize`                        | 200 `{ items, total, page, pageSize }`                               |
| POST `/api/clients`      | Client fields, optional `confirmDuplicates` boolean | 201 client record, or 200 `{ outcome: "duplicates", candidates }`    |
| GET `/api/clients/:id`   | Client UUID                                         | 200 full record, `missingDepartFields`, `documents`, `rentalHistory` |
| PATCH `/api/clients/:id` | Nonempty partial client fields                      | 200 updated client record                                            |

Search uses literal substrings (including `%` and `_`), ignoring case and
combining accents with PostgreSQL 17 NFD normalization without an extension.
Names match when every whitespace-separated search word occurs in either the
first or last name, in any order: `Dupont Jean`, `jean dupont`, `DUPONT` and
`dup je` all find Jean Dupont. A word absent from both names excludes that name
match. Alternatively, home/local phone, licence and ID numbers match after
removing spaces, hyphens, dots and slashes from both the search and stored
value. For example, `06 12 34 56 78`, `06.12.34.56.78` and `0612345678` match
each other. Separator-only searches cannot match through number fields; name
punctuation remains literal. There is no country-prefix conversion. These rules
(ticket #64, US-030/031) affect comparisons only; stored values stay as typed.
Empty search lists all clients. Results contain only UUID, first/last name,
birth date and city, ordered by last name, first name and UUID. Defaults are page 1 and
page size 25; size is 1–100, page is 1–1,000,000, and search is at most 161
characters (a full name at its field limits). Count and page share a repeatable
read transaction.

Creation accepts all US-031 fields at the existing database limits: 80 characters
for names/address/document/licence text, 40 for phones, 254 for a valid email;
title is `m | mme`, ID type is `passport | id_card`. Only a nonblank last name
is required. Other fields may be omitted or null; patches preserve omissions
and null clears an optional value. Dates use `YYYY-MM-DD` (years 0001–9999), with calendar
validation and no future birth date (UTC today). Stored calendar dates are
returned unchanged across server timezones. Staff-entered text is preserved.
Unknown fields/queries, invalid UUIDs and invalid input return 400
`invalid_request`; missing valid UUIDs return 404 `not_found`.

Before insertion, the API checks the same first/last name plus a supplied birth
date, or a supplied matching licence/ID number. Name comparisons ignore
surrounding spaces, case and accents. Licence/ID equality uses the same separator removal,
case and accent folding as number search. Missing dates and numbers that are
blank or empty after separator removal never supply a duplicate criterion.
Candidate summaries have the same shape as search results, with one
entry per client even if several rules match. The warning inserts nothing and
creates no audit event. To save anyway, resubmit the fields with
`confirmDuplicates: true`; this creates a distinct client and merges nothing.
Edits use last write wins and do not perform duplicate checks.

`missingDepartFields` contains stable field identifiers for first/last name,
street, postcode, city, licence number, birth date and ID number (R-03).
Null/empty/whitespace values are missing. Country, second address line and other
model additions remain optional; the helper imposes no age/licence-age rule
(R-04). Completeness does not block creation or editing. Signature enforcement
belongs to the Départ workflow.

`documents` and `rentalHistory` are empty until US-033/034. Their reserved item
schemas describe document UUID/type/nullable label/creation date/byte size, and
contract UUID/nullable number/vehicle identity/departure/planned-return/actual-
return dates/status. There are no storage paths or presigned URLs here;
documents are accessed by their own IDs through the existing download policy.

Client writes run through `withActor` with the resolved staff UUID; #9 triggers
store exact before/after values and server time. Editing touches only the client
record; signed revisions keep their snapshots. Errors use fixed codes and logs
exclude personal values and raw dependency errors. Offline OpenAPI builds can
register routes without a database service; an authenticated call then returns
503 `clients_unavailable`.
