# Staff app · US-003, US-010, US-015

One Expo / React Native application, released on the web first (ADR-0025,
ADR-0021), with the same source bundled for iOS. The package remains
`@mccarriviera/app`. Staff sign in with a password and an authenticator or one-use backup code.
Business destinations still contain synthetic demonstration links; handovers and
business records remain their feature stories.

## Versions and commands

Initial setup: [**Expo SDK 58**](https://expo.dev/changelog/sdk-58), `expo` **58.1.0** (stable, November 2026),
Expo Router 58.0.33, React 19.3.0, React Native 0.88.1 and React Native Web
0.21.4. Expo's installer selects the compatible modules; the root lockfile pins
exact resolutions. Use Node 22.21.1 and pnpm 12.16.1 from the repository root:

```sh
pnpm install
pnpm --filter @mccarriviera/app web
pnpm --filter @mccarriviera/app build:web
pnpm --filter @mccarriviera/app build:ios
pnpm --filter @mccarriviera/app exec expo install --check
pnpm check
pnpm --filter @mccarriviera/app exec playwright install chromium
pnpm --filter @mccarriviera/deploy test:stack
```

Build scripts clear Metro’s transform cache so app-config changes reach the
embedded manifest. The web export is a static SPA in `app/dist/` (`web.output: single`). Serve
`index.html` for navigation URLs. The supported browser address is `https://localhost`,
served by Caddy with `/api/` on the same origin. The [local stack guide](../deploy/README.md)
covers CA trust, static mode and the Metro override for live reload. Metro's
development-only eval/WebSocket exception stays in `Caddyfile.dev`; the served
static export and CI use the strict reusable CSP. The Caddy image externalizes
the export's CSS reset; the raw `app/dist` is build output, not the served artifact.
`test:stack` builds/starts/cleans a throwaway HTTPS stack and runs `test:browser`
with its real API and isolated synthetic accounts for each layout. Tests run
serially and pace auth submissions to respect the shared IP limiter. Direct
`test:browser` requires that disposable stack, `STACK_PASSWORD_FILE`,
`STACK_POSTGRES_CONTAINER`, `DB_DISPOSABLE=1` and certificate trust supplied by
the harness. The database helper only revokes/backdates test sessions and pending flows; it adds
no API route and changes no sign-in policy.
No cross-origin API fallback is configured. iOS export writes `app/dist-ios/`; no EAS account or native
project is required. Generated `ios/`, `android/` and build folders are ignored.

## Source boundaries

- `src/app/`: Expo Router routes with guarded shell/flow groups. The generated English sitemap is disabled. [Route inventory](../docs/screens.md).
- `src/components/`: React Native shell and primitives. There is one 800 px
  breakpoint, in `src/theme/tokens.ts`; wide content is at most 1,200 px with a
  232 px sidebar, narrow content uses four bottom tabs. Details share the list
  on wide screens and have their own screen on phones.
- `src/i18n/`: typed French catalogue (N-01, ADR-0011). No English staff app or
  contract translation is introduced. All visible and accessibility text uses
  keys; unit checks reject missing keys and raw UI strings.
- `assets/fonts/`: local Cormorant Garamond 600 and Manrope 400/500/600/700 TTFs,
  from the Expo Google Fonts distributions (0.4.1 / 0.4.3). Their SIL Open Font
  Licences are included. `useFonts` loads these assets before the shell renders;
  no third-party font request is made. Tokens follow `docs/design/README.md`
  (R-18); convention tests reject screen colours, font families, DOM elements
  and unapproved UI imports. Text scaling stays enabled; targets are at least
  44 px and labels can wrap.
- `src/platform/`: matching `.web` and `.native` adapters for session, camera,
  file picking, sharing, PDF viewing, signature pad and app lock. Only web
  adapters use browser APIs/DOM. Camera captures to a Blob, keeps the latest failure callback without
  reacquiring its stream, and stops tracks on
  unmount, including late permission responses. File picking returns memory
  objects, sharing reports unsupported/cancelled, and PDF viewers revoke object
  URLs on dispose/close/page exit. Consumers must dispose viewers on sign-out.
  The pad retains normalized points across resize and returns a PNG/points pair;
  call `clear()` after acceptance. Camera/file/pad controls are not invoked by
  feature stubs; permission UX, re-encoding/upload policy and signature evidence
  remain their feature stories. Browser app lock reports unsupported. Native
  implementations explicitly throw until P7 (T-08 remains deferred).
- `src/api/`: shared zod validation for the cookie-only web auth routes,
  `credentials: include`, `cache: no-store`, sanitized failures and in-memory
  TanStack Query. Auth submissions bypass mutation caches to keep passwords,
  setup material and factor codes out of retained variables/results. No tokens,
  persister, browser storage or service worker.
- `src/auth/`: one session controller bootstraps from the API before showing
  protected content. A startup 401 is plain signed-out, with no error or
  session-ended notice, including a first visit or a new tab after sign-out.
  A 401 after an accepted session, sign-out or local session expiry cancels
  requests, clears both caches, disposes registered resources, invalidates late
  responses and unmounts forms/navigators. Only loss of an accepted session
  shows « Session terminée. Reconnectez-vous. »; an explicit successful sign-out
  returns to plain Sign-in. Refused passwords and codes stay on their current
  form with one generic error. Request categories distinguish these refusals
  without reading error response bodies. Feature consumers
  register transient resources through `useApiEnvironment().environment.registerDisposer`.
  Settings shows the API display name, Expo app version and server sign-out.
  Failed server sign-out clears the local screen immediately and requires an
  explicit retry; it never claims server revocation succeeded.

First sign-in obtains the setup URI, renders its QR locally with pinned
`qrcode-generator`, and offers a selectable key plus an explicit clipboard copy.
The password survives only until enrollment returns. A first TOTP enables the
session, then backup codes are displayed once in transient component state;
protected screens remain gated until the staff member confirms saving them.
On a refused password, the e-mail stays and the submitted password is cleared.
On a refused code, the current enrollment/challenge and factor mode stay, the
submitted code is cleared, and staff can retry. In particular, a wrong first
code keeps the identical QR/key and hidden backup codes: no new password or
enrollment request replaces the scanned authenticator entry.

A memory-only ten-minute flow deadline starts conservatively at the successful
password request's start time. Enrollment, wrong codes, rate limiting and network
failures never extend it. Expiry is checked before submission and on resume as
well as by timer; it cancels pending requests, ignores stale replies, removes
QR/key/codes and returns to password entry with the e-mail preserved. After an
expired setup, French guidance tells staff to delete the old McCar Riviera
authenticator entry before scanning the new QR, and stays visible through the
replacement setup. There is no routine restart button for a still-valid setup.
The API uses the same generic refusal for wrong, expired or otherwise invalidated
flows; a single 401 cannot prove flow expiry. Earlier invalidation elsewhere or
challenge-attempt exhaustion therefore stays generic until the known local
deadline. The server remains authoritative. Reloading discards this transient
material; no redisplay/recovery endpoint is implied.
Later sign-ins accept TOTP or one-use backup codes. There are no
registration or password-reset links. Autofill metadata supports phone keyboards;
the staff device rule governs browser password saving (L-03).

Actual keyboard, pointer/touch, input and scroll events drive session renewal,
at most once a minute. Focus, reconnects and timers never poll the session.
The clock warns one minute before its deadline and clears the UI at the earlier
of 30 minutes since local activity or the last API-confirmed `expiresAt`; server
renewals enforce the 12-hour cap. Failed requests cannot extend that deadline.
Focus/visibility/pageshow recheck elapsed time after sleep or Back/forward
restoration. Other tabs renewing the shared cookie do not extend this tab's
local idle limit. Revocation is detected on the next request, without idle polling.

Metro uses Expo's built-in pnpm monorepo support. Its small resolver override
maps the shared package's NodeNext `.js` specifiers onto TypeScript source;
API/shared compilation and their source remain unchanged. Vitest resolves web
platform suffixes explicitly, while iOS uses Metro's native resolution.

## Verification limits

DOM adapter tests pin jsdom 29.1.1 for the repository's Node 22.21.1. A
fresh-process regression verifies that jsdom starts without the optional Zstd
API; the camera and signature suites remain enabled. Recheck Node compatibility
before changing this test dependency.

CI runs root checks, both exports and Chromium at 390 and 1440 px. Unit tests
cover schemas, cancellation, accepted-session cleanup/disposal, plain startup
sign-out, preserved retries, flow expiry/stale replies, form/autofill behavior,
QR decoding, idle/absolute clocks, catalogue guards and adapter resources.
Browser checks include first enrollment/copy/backup confirmation, later TOTP
and backup use, consumed-code and credential refusals, sign-out, server
revocation/expiry, no browser persistence, mock-clock activity and failure
feedback, retry of a wrong first code with the original key, expired setup and
replacement guidance, plus navigation, 799/800 px resizing and local fonts.
The route-error regression uses the shared QueryErrorBoundary at the screen, verifies
generic French feedback and retries with a fresh query. Its fixture lives in
`e2e/fixtures/route-error.tsx`; only the harness's temporary Caddy build context
adds a Router wrapper. Ordinary production exports contain no fixture route.
Auth traces,
videos and screenshots stay disabled; no factor material belongs in artifacts. Staging desktop/phone browser demonstrations still require
#43; physical-device and cross-browser usability checks are recorded separately
in [testing guidance](../docs/testing.md). iOS export is a bundle check, not a
native-device acceptance test.
