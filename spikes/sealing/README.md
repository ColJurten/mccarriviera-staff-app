# US-009 part 2 — disposable stamping and sealing harness

Ticket #31; US-009; ADR-0023, ADR-0010, ADR-0011, ADR-0021, ADR-0025.
This is a local experiment, excluded from the API image. No production module,
API route, database or deployment is added. Use invented drawings and identities.
See [Part 2 findings](../../docs/spikes/US-009-findings.md#part-2--stamping-sealing-and-browser-pad-ticket-31).

**Maximum-field rendering passes in FR and EN.** The original reference CSS
failed; the spike now adds `contract.css` and `contract-layout.js`. All contract
sections and both pricing columns remain on page 1. Value text is a fixed
**7.3 pt**, matching the reference pricing text, with wrapping, tighter spacing
and wider value cells. There is no automatic fit-to-page scaling, truncation,
changed field limit or changed legal wording. The reference files and accepted
ADRs remain untouched; #32 still checks human readability. Measured maximum-field
page-1 headroom is only 3.22 mm FR / 0.51 mm EN; US-040 must choose a safety
margin after legal-text approval and rerun the maximum cases after font/browser
changes.

## Setup (from the repository root)

Use Node 22.21.1, pnpm 12.16.1, Python 3.12, OpenSSL 3, and a machine with
Playwright's OS dependencies installed. No deployed service or Docker stack is
needed. The pad's required test endpoint runs on loopback. Live timestamps need
internet access. Prefix long commands with `timeout` (GNU coreutils).

```sh
pnpm install
python3 -m venv spikes/sealing/.venv
timeout 300 spikes/sealing/.venv/bin/pip install -r spikes/sealing/requirements.txt
timeout 180 spikes/sealing/.venv/bin/python spikes/sealing/setup_fonts.py
```

The fonts go to `~/.local/share/fonts/us009`; override with `SPIKE_FONTS_DIR`
(an absolute path outside the checkout). Inter 4.0 and the Lora source revision
and download digests are pinned in `setup_fonts.py`. They retain their upstream
OFL licences. No external font service is contacted during rendering.

Certificate stamping uses the bundled, licensed Inter 4.0 TTF in
[`assets/`](assets/README.md), through pinned `@pdf-lib/fontkit`. It needs no
system fonts or download. Latin extensions and Cyrillic are covered by tests;
unsupported code points fail explicitly rather than being replaced. This is
not a universal script fallback. Python verification dependencies, including
the directly imported `asn1crypto` 1.5.1, are pinned in `requirements.txt`.

On a Linux machine with administrative package access:

```sh
timeout 300 spikes/sealing/.venv/bin/python -m playwright install --with-deps chromium
```

Without administrative access, install the Playwright OS dependencies through
your host administrator. This run unpacked Ubuntu 24.04 libraries outside the
checkout and set `LD_LIBRARY_PATH`; it did not change the API image. Playwright
1.56.0 pins Chromium 141.0.7390.37. The browser suite uses the same installed build.

## Render and inspect

Each command starts a fresh Chromium process. Synthetic 1600×1200 JPEGs and
480×360 thumbnails are generated locally. A 30-photo case includes ten new
damage records with estimates, nine prior-damage photos, explicit continuation
pages, the prototype's unchanged multipage French terms, and a full-size annex
(two photos per page). English is a marked **terms-pending specimen only**;
ADR-0011 still blocks English production documents.

```sh
timeout 180 pnpm --filter @mccarriviera/sealing-spike render -- --photos 10 --out output/10-fr
timeout 180 pnpm --filter @mccarriviera/sealing-spike render -- --photos 30 --out output/30-fr
timeout 180 pnpm --filter @mccarriviera/sealing-spike render -- --photos 30 --lang en --out output/30-en
timeout 180 pnpm --filter @mccarriviera/sealing-spike render -- --photos 30 --max-fields --out output/30-max-fr
timeout 180 pnpm --filter @mccarriviera/sealing-spike render -- --photos 30 --max-fields --lang en --out output/30-max-en
timeout 300 pnpm --filter @mccarriviera/sealing-spike render:test
```

Paths passed to spike commands are relative to `spikes/sealing/`. Output is
ignored. `preview.pdf`, `geometry.json`, `snapshot.json`, `render.json`, pictures
and diagnostic HTML are local artifacts. Geometry uses schema v1, one-based
pages, actual PDF page dimensions, PDF points, a **bottom-left** origin and the
interior drawing rectangle (not its label/date strip). It includes preview and
snapshot SHA-256, template and fixture identifiers. DOM measurements happen
with print styles after fonts and images settle; the small Chromium A4 rounding
is converted to the actual PDF media box. Out-of-bounds text, overflowing cells,
missing photos/damage and page-count/box mismatches fail the command.
`render.json` also records page-1 actual child-bound `contentHeight`,
`remainingHeight` in CSS pixels and `remainingMm`. The spike requires a
nonnegative remainder, not a production safety margin.

The spike reuses `docs/contract-template/build.py`, template, catalogues and
terms without changing those files. The page-1 overlay reuses the actual cells,
checks their labels/values are retained, swaps the flight/day-count pair and
changes column widths. Saved `preview.html` includes the measured final layout. `paginate.js` groups inspection panels and
prior damage onto continuation pages before this **one** PDF render. The
footer height is fixed for FR/EN box parity. `render:test` creates actual 30-photo
maximum-field FR/EN PDFs and checks complete page-1 values/legal text/pricing,
all photos/damage, one contract page and all-page box parity. It also verifies
that intentionally oversized text still triggers overflow detection and moving
the last child past the body produces negative headroom and rejection. This is
not the US-040 port.

## Stamp without Chromium, then compare all pages

Stop Chromium before stamping; this command imports no browser library. It
checks the preview and snapshot hashes, stamps the same transparent PNG on
every departure box, and adds one unnumbered certificate page. The return boxes
stay empty. The default PNG is the prototype's generated synthetic drawing.

```sh
timeout 120 pnpm --filter @mccarriviera/sealing-spike stamp -- --out output/30-max-fr
timeout 120 pnpm --filter @mccarriviera/sealing-spike verify:stamp -- output/30-max-fr
```

`verify:stamp` uses MuPDF at 72 dpi: every departure crop must match, every
return crop and every pixel outside the departure rectangles must match the
preview, exactly one certificate must be appended, and its three evidence
hashes must match. It also rasterizes the certificate's embedded font and rejects
MuPDF warnings that could conceal font fallback. The certificate records
synthetic identity/staff/device,
server times, mode, contract/revision, terms, preview ID and hashes. It uses the
name printed in the synthetic snapshot. The sealed-file hash is saved outside
the PDF to avoid a circular hash. The procedural default drawing has no human
stroke evidence; the browser step below records PNG and points separately.

Stamping fully rewrites the PDF: preview bytes are not a prefix of the stamped
file. Keep the original preview to check its certificate hash, as ADR-0023
requires. Incremental stamping is an option for US-043 to investigate.

## Generate an external synthetic certificate

Pick a fresh **external** directory. The existing repository helper refuses to
overwrite key material; use `--check` to check an existing certificate. It never
prints its passphrase. No certificate, private key or passphrase is an artifact
for review or commit.

```sh
export LOCAL_SECRETS_DIR="$(mktemp -d /tmp/us009-certificate.XXXXXX)"
timeout 60 pnpm --filter @mccarriviera/sealing-spike certificate
```

## Seal the identical stamped input with each library

```sh
timeout 120 pnpm --filter @mccarriviera/sealing-spike seal -- --out output/30-max-fr --library pyhanko
timeout 120 pnpm --filter @mccarriviera/sealing-spike seal -- --out output/30-max-fr --library node
```

The paths are pyHanko 0.38.2 / CLI 0.6.0 (bounded subprocess), and
`@libpdf/core` 0.5.3 (`P12Signer`, `PDF.sign` at B-T). Both use FreeTSA at
`https://freetsa.org/tsr` by default; `--tsa URL` selects another public RFC 3161
service explicitly. A temporary loopback relay forwards the original RFC 3161
bytes to that service, with a 20-second request timeout and at least 1.1 seconds
between requests (including an initial 1.1-second wait). Run sealing commands
sequentially; do not run multiple harnesses on the same IP. pyHanko asks twice (size estimate, then signature); Node asks
once. No synthetic TSA, local timestamp or untimestamped fallback is used.
The libraries' own direct HTTPS/TLS, proxy and redirect paths are untested;
US-043 must exercise its chosen direct client or deliberately retain and test
the relay.

`sealed-pyhanko.pdf` and `sealed-node.pdf` have separate JSON records containing
the identical input hash, sealing time including network, request count and
sealed hash. Failure removes partial/old PDF output and records a failed run.
The self-signed company's identity is untrusted; do not confuse that with a
broken document signature or trust in the timestamp authority.

## Verify RFC 3161 and PAdES independently, then change one byte

Download the published FreeTSA root for **explicit test trust**, then inspect
its fingerprint against the authority's publication. This does not install it
in the OS or Adobe trust store.

```sh
timeout 30 curl -fsSL https://freetsa.org/files/cacert.pem -o spikes/sealing/output/freetsa-root.pem
openssl x509 -in spikes/sealing/output/freetsa-root.pem -noout -fingerprint -sha256
timeout 120 pnpm --filter @mccarriviera/sealing-spike verify -- output/30-max-fr/sealed-pyhanko.pdf --stamped output/30-max-fr/stamped.pdf --tsa-root output/freetsa-root.pem
timeout 120 pnpm --filter @mccarriviera/sealing-spike verify -- output/30-max-fr/sealed-node.pdf --stamped output/30-max-fr/stamped.pdf --tsa-root output/freetsa-root.pem
timeout 30 pnpm --filter @mccarriviera/sealing-spike tamper -- output/30-max-fr/sealed-pyhanko.pdf
timeout 30 pnpm --filter @mccarriviera/sealing-spike tamper -- output/30-max-fr/sealed-node.pdf
timeout 120 pnpm --filter @mccarriviera/sealing-spike verify -- output/30-max-fr/sealed-pyhanko.tampered.pdf --expect-tampered --tsa-root output/freetsa-root.pem
timeout 120 pnpm --filter @mccarriviera/sealing-spike verify -- output/30-max-fr/sealed-node.tampered.pdf --expect-tampered --tsa-root output/freetsa-root.pem
```

`verify.py` parses the PDF with pypdf and CMS with asn1crypto, then calls OpenSSL
CMS and timestamp verification. It checks full-file byte ranges, detached
signature integrity, ESS certificate hash binding, the timestamp CMS signature,
the signature-value imprint and the TSA chain/purpose against the supplied
root. Without `--tsa-root`, it explicitly reports the TSA chain as unchecked.
With `--stamped`, MuPDF also verifies that every sealed page renders identically
to its stamped input. It is not a complete PAdES conformance certification or an Adobe UI check.

`tamper.py` flips one ASCII byte in signed `/Producer` metadata outside
`/Contents`, preserving length and parsing. It writes a separate copy and the
byte offset and both hashes. The expected-tampered command passes only when
integrity fails while timestamp verification still succeeds. Keep both sealed
originals for Adobe Reader checks in #32.

## Browser pad and local storage endpoint

```sh
timeout 300 pnpm --filter @mccarriviera/sealing-spike serve -- --out output/captures
timeout 180 pnpm --filter @mccarriviera/sealing-spike browser:test
```

For manual use open `http://127.0.0.1:43131` while the first command runs.
Pointer events cover mouse/trackpad, pen and touch with pointer capture. Clear,
confirm, high-DPI scaling and resizing keep points in normalized top-left
coordinates; the PNG uses actual backing-canvas pixel dimensions. One confirm
stores a PNG/JSON pair with server receipt time and hashes. It does not stamp
or seal automatically. To stamp a captured synthetic drawing, pass an absolute
`--drawing /path/to/capture.png` to `stamp`.

The endpoint binds only to `127.0.0.1`, checks Host/Origin and JSON input, bounds
body/PNG/point sizes and decodes the PNG. Files stay under ignored output.
Nothing is written to browser storage; the drawing stays in memory. This is a
standalone disposable canvas, not an Expo application screen. A phone cannot
connect directly to a laptop's loopback listener; #32 must run it locally on
the device or choose a reviewed local-development forwarding method.

The explicit Chromium integration command starts and closes its own loopback
listener. It checks 1440/390 px widths, DPR 2, mouse and CDP touch events, clear,
resize, double confirmation suppression and persisted PNG/point equality.
It does not prove real fingers, trackpads or Safari/Firefox/Edge usability.

## Timings and memory

After setup/certificate/root download, one command runs maximum-field 10/30-photo
render, stamp, both live seals, independent verification and tamper checks:

```sh
timeout 600 pnpm --filter @mccarriviera/sealing-spike benchmark -- --photos 10,30 --max-fields --tsa-root output/freetsa-root.pem
```

`output/benchmark.json` states host/runtime, cache conditions and metrics. Fresh
Chromium processes are used with warm OS/font caches. Rendering includes photo
generation, browser startup, pagination, validation and PDF output. Chromium
peak RSS sums browser/renderer/GPU/utility descendants every 50 ms; shared
memory counts per process, so it is not unique physical memory or a hard upper
bound. Live TSA latency and rate-limiter wait are part of sealing time. `--max-fields` uses `output/10-max-fr` and `output/30-max-fr`; omit it for
normal-field `10-fr` / `30-fr` baselines. Failed renders still save a diagnostic
PDF and metrics without a stampable preview/manifest; they never count as
successful measurements.

## Checks and review artifacts

```sh
timeout 300 pnpm check
```

The spike's eight Vitest tests exercise manifest/hash/geometry refusal,
repeated-page stamping, Unicode certificate extraction and width bounds,
unsupported-glyph refusal, and real loopback capture validation/storage without
Chromium, Python, private certificates or network access. Run `browser:test`,
`render:test` and the documented PDF commands explicitly for actual integration evidence.
Do not infer live sealing from unit tests. Nothing merges automatically.

For #32 share only the synthetic PDFs, tampered copies, measurements and
verification JSON, plus screenshots if useful. **Never include the external
secrets directory or virtual environment.** Generated output remains ignored;
only findings are durable. Story checkboxes remain for human review.
