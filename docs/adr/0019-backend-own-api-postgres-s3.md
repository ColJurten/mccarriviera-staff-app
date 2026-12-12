# ADR-0019: Run our own TypeScript API (Fastify) with managed Postgres and S3 storage at Scaleway, Paris

| Status | Date | Decided by | Based on |
|---|---|---|---|
| **Accepted** | 2026-11-03 (updated 2026-12-12) | Developer, with the client's answers | F-11 (answered: option C) · F-12, F-13, F-14, F-15, F-19, F-20 (answered) · B-03, B-11 · F-02, F-07 |

## Context

- This ADR supersedes [ADR-0004](0004-backend-supabase.md) (Supabase).
- **F-11** (2026-11-03): option C. The back end is the developer's own API server, his own Postgres database, and S3 storage for the files.
- **F-12** (2026-11-03): the API is written in TypeScript with Fastify.
- **F-14** (2026-11-03): production is hosted by Scaleway in Paris. Staging runs on a dedicated VM on the developer's homelab (Proxmox).
- A phone app can't talk to Postgres directly, because the database credentials would sit on the phones. Something has to stand in between: handle the staff logins, check every request, and hand out temporary links to the private files (F-11). Here, that is the API.
- Signatures are captured in the app, and the API stamps and seals the PDF ([ADR-0023](0023-signatures-in-the-app-sealed-by-the-api.md), which replaced the self-hosted Documenso of ADR-0020 on 2026-11-10).
- The contract PDF is now rendered by the API (F-13, [ADR-0010](0010-contract-pdf-generation.md)).
- Other constraints are unchanged:
  - online only ([ADR-0005](0005-online-only.md));
  - client data stays in the EU (GDPR);
  - one part-time maintainer (B-11), with Postgres and infrastructure experience;
  - the developer holds the accounts (F-02) and pays the hosting from his maintenance fee (F-07).

## Decision

- **API server** (F-12): TypeScript on Node.js (current LTS release, pinned in the container image), with **Fastify**.
  - Request and response shapes are **zod** schemas in a package shared with the app, so both sides validate the same data. The OpenAPI description is generated from them (`RECOMMENDED`).
  - The database is queried with **Kysely** (typed SQL) and the `pg` driver. Types are generated from the schema with `kysely-codegen`, and CI checks they are current (`RECOMMENDED`).
  - **Logins:** **better-auth**, running in the API, with its Expo integration ([ADR-0012](0012-authentication-and-authorisation.md)).
  - **Files:** the API checks the session and the rules, then returns presigned S3 links valid for 5 minutes at most ([ADR-0014](0014-file-storage.md)).
  - **PDFs:** rendered by headless Chromium (Playwright) inside the API's container ([ADR-0010](0010-contract-pdf-generation.md)).
  - **Signatures:** the API stamps the client's drawing on every page and seals the PDF with the company certificate and a timestamp ([ADR-0023](0023-signatures-in-the-app-sealed-by-the-api.md)).
  - Logs are structured (pino) and never contain personal data. Errors go to Sentry ([ADR-0017](0017-crash-reporting.md)).
- **Database:** **Scaleway Managed Database for PostgreSQL**, Paris region, smallest node, in the developer's Scaleway account (F-02).
  - One database on the instance, `mcr`, with its own users.
  - It is reachable only from the production server (private network, or an allow-list of the server's address) and only over TLS.
  - The provider's automated backups are switched on, in addition to the off-site copy ([ADR-0015](0015-backups.md)).
  - **Integrity stays in the database**, as before ([ADR-0007](0007-contract-lifecycle-and-audit.md)): constraints, the partial unique index on active contracts, append-only tables protected by grants and triggers, and status changes only through SQL functions that each run in one transaction. The API's database role can't update status columns or append-only tables directly.
  - **Who may do what** is checked in the API: every route needs an active staff session ([ADR-0012](0012-authentication-and-authorisation.md)). Row-level security isn't used, since the API is the only client (`RECOMMENDED`).
  - Schema changes are plain SQL migrations in the repository (`db/migrations`), applied with **dbmate** by the delivery pipeline (`RECOMMENDED`, [ADR-0016](0016-repository-environments-ci.md)).
- **Files:** **Scaleway Object Storage**, Paris region, private buckets only ([ADR-0014](0014-file-storage.md)).
- **Server:** one Scaleway instance in Paris with 4 GB of RAM to start; Chromium for the PDFs is the largest need. The size is checked against the spike's measurements (US-009). It runs Docker Compose:
  - **Caddy**, the reverse proxy, with automatic TLS certificates;
  - the **API**, and the web app's static files ([ADR-0021](0021-web-app.md)).

  Container images are pinned to exact versions. Operating-system security updates install automatically. SSH accepts keys only, and the firewall opens only HTTPS (and HTTP for certificate renewal).
- **Public names** (F-14 Q3, answered 2026-11-03, domain changed 2026-12-12): on the developer's own domain, `renotech.work`, registered at Cloudflare with its DNS there, held like his other accounts (F-02). The exact names are `RECOMMENDED`:
  - production: `mcr.renotech.work`, with the web app at `/` and the API at `/api/` ([ADR-0021](0021-web-app.md));
  - staging: `stg.renotech.work`.

  Caddy obtains and renews a Let's Encrypt certificate for each name automatically.
- **E-mail** (F-15, answered 2026-11-03): **turboSMTP**, through its EU server (`pro.eu.turbo-smtp.com`), on its free plan, in the developer's account. It sends from the developer's domain, with the SPF and DKIM records turboSMTP asks for. Nothing in the MVP needs it any more, since Documenso was removed ([ADR-0023](0023-signatures-in-the-app-sealed-by-the-api.md)): the account is kept for e-mail password resets later ([ADR-0012](0012-authentication-and-authorisation.md)), and the app sends no e-mail in the MVP.
  - The credentials live only in the servers' secret environment and in the developer's password manager, as `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` and `SMTP_PASSWORD`. They are never written in the repository or the docs.
  - The free plan is described as 6,000 e-mails a month for the first 6 months, then paid, from €14.95 a month (third-party review, checked 2026-11-03; to confirm in the account).
- **Environments** ([ADR-0016](0016-repository-environments-ci.md)):
  - local: Docker Compose on WSL2, with Postgres, **Garage** as the S3 store, **Mailpit** to catch e-mails, and the API (F-20, `RECOMMENDED`). MinIO stopped publishing its community images in October 2025;
  - **staging: a dedicated VM on the developer's homelab Proxmox** (F-14), with synthetic data only, and its own Postgres and buckets;
  - production: Scaleway, as above.
- **Operations:**
  - an uptime check on the API alerts the developer;
  - the runbook ([US-093](../stories/US-093-operations-runbook.md)) covers patching, image upgrades, the signing certificate, TLS certificates and restores.
- **Cost** (estimate, prices to recheck when ordering): the managed Postgres node costs about €11 a month (checked 2026-10-09), and a 4 GB instance about €15. Object storage costs cents at this size, and the e-mail volume stays within the free tier. That's roughly **€25–30 a month** before VAT, covered by the developer's maintenance fee (F-07). Add about €15 a month for e-mail if turboSMTP's free plan ends after 6 months.

## Consequences

**Positive**

- The data and the services run on infrastructure the developer controls, in France.
- No free-plan pausing or quotas, and storage costs cents.
- One language from end to end: the app, the API, the contract template and the scripts.
- The contract template runs on the same engine (Chromium) as template v1's prototype.
- The developer's Postgres and infrastructure experience is used directly.

**Negative / risks**

- Weeks more work than Supabase (F-11): logins and sessions, permission checks, file access, the API itself, deployment, TLS and monitoring.
- The developer runs everything: system and container updates, certificates and incidents.
- One server is a single point of failure. While it is down, no Départ or Retour can be signed ([ADR-0005](0005-online-only.md)), so the paper fallback (B-03a) matters.
- Staging and production run Postgres differently (self-run on the homelab, managed at Scaleway). Both use the same major version.
- Scaleway becomes a sub-processor (L-03). The homelab holds synthetic data only.

## Alternatives considered

| Option | Why not chosen |
|---|---|
| Supabase (ADR-0004; options A and B of F-11) | Superseded: the developer chose his own API and database (F-11) |
| Everything self-hosted on one server, including Postgres (option D of F-11) | Cheapest, but the database's backups, updates and recovery would also be his to run. A managed database takes that off |
| Go or Python (FastAPI) for the API | Go has the smallest runtime and Python would reuse the Jinja2 prototype, but both add a second language and lose the types shared with the app (F-12) |
| NestJS, Hono or Express instead of Fastify | NestJS adds a heavy framework for a small API; Hono targets edge runtimes; Express has no built-in schema validation. Fastify is fast, schema-first and well maintained |
| Prisma or Drizzle instead of Kysely | Prisma hides SQL and fits SQL functions and triggers poorly. Drizzle is close; Kysely keeps the SQL explicit, which suits a schema whose rules live in the database |
| Hand-written login code | better-auth already covers password hashing, sessions, rate limiting and revocation, and has an Expo integration |

## Revisit when

Running the server takes more time than planned, one server's availability isn't enough, or the client wants the data in its own accounts.

## Changes

- 2026-11-03: written from the answers to F-11 (option C), F-12, F-13 and F-14. Supersedes ADR-0004.
- 2026-11-03 (later): F-14 Q3 (the developer's domain), F-15 (turboSMTP), F-19 (web app on the same address) and F-20 (Garage and Mailpit locally) answered.
- 2026-11-10: Documenso is removed ([ADR-0023](0023-signatures-in-the-app-sealed-by-the-api.md)): one database, no Documenso bucket or container, no `sign.` names. The API stamps and seals the PDFs. turboSMTP is kept for later e-mail. The 4 GB server size is rechecked after the spike.
- 2026-12-12: F-14 Q3 answered again by the developer: the domain is now `renotech.work` (registered at Cloudflare, DNS at Cloudflare for the staging tunnel); production `mcr.renotech.work`, staging `stg.renotech.work`. `developerworkshop.online` is no longer used. Names only; no other part of the decision changes.

## Implemented by

- [US-004](../stories/US-004-api-server-and-environments.md): Create the API server and its environments: local, homelab staging, Scaleway production
- [US-006](../stories/US-006-core-database-schema-and-storage.md): Create the core database schema, access rules and storage
- [US-043](../stories/US-043-pdf-sealing-and-signature-certificate.md): Seal signed PDFs with the company certificate, a timestamp and a signature certificate page
- [US-057](../stories/US-057-sign-departure-server-function.md): API: sign a Départ in one database transaction
- [US-092](../stories/US-092-legal-and-privacy-checklist.md): Send the legal and privacy questions, and close them before go-live
- [US-093](../stories/US-093-operations-runbook.md): Write the operations runbook
