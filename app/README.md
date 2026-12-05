# Staff app · US-003

One Expo / React Native application, released on the web first (ADR-0025,
ADR-0021), with the same source bundled for iOS. The package remains
`@mccarriviera/app`. This is a navigation skeleton, with synthetic demonstration
links; there is no working sign-in, business data or handover implementation.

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
with its real API and synthetic account. Direct `test:browser` requires that
stack plus `STACK_PASSWORD_FILE` and certificate trust configured by the harness.
No cross-origin API fallback is configured. iOS export writes `app/dist-ios/`; no EAS account or native
project is required. Generated `ios/`, `android/` and build folders are ignored.

## Source boundaries

- `src/app/`: Expo Router stubs. The generated English sitemap is disabled. [Route inventory](../docs/screens.md).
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
- `src/api/`: shared zod validation for `GET /api/auth/session`, cookie requests
  with `credentials: include` and `cache: no-store`, and in-memory TanStack Query.
  A 401 cancels requests, clears query/mutation caches and replaces the route
  with Sign-in. Concurrent 401 callbacks share a redirect while it is being
  scheduled; later 401s clear memory and redirect again, including after browser
  Back. No session is fetched on launch. Settings offers an
  explicit connection check without rendering account data. Real sign-in and
  idle policy belong to #41. No persister, browser storage or service worker.
  Error boundaries render generic French text, never an error/body/stack.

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
cover schemas, safe errors/401 cache cleanup, UI/catalogue guards and adapter
resource cleanup. Browser checks cover navigation, 799/800 px resizing, local
font loads, no persistence and the real client error path with intercepted
synthetic responses. Staging desktop/phone browser demonstrations still require
#43; physical-device and cross-browser usability checks are recorded separately
in [testing guidance](../docs/testing.md). iOS export is a bundle check, not a
native-device acceptance test.
