# US-009 part 1 — Documenso API and desktop browser experiment

Ticket #5; ADR-0020, ADR-0010; consequence target: US-044.
Date: **2026-11-05**; human desktop run added **2026-11-08**. This is a partial
technical investigation, not approval of US-009 or production signing. The
iPhone half remains outstanding.

> **Gate failed: one signature does not fill every page.** ADR-0020 (F-17)
> requires that the client draws **once** and that the drawing fills every
> signature field. In the 2026-11-08 human run, Documenso v2.20.0 asked the
> signer to validate the signature on **every page** (11 fields, 11 separate
> confirmations). This is exactly the limitation the project chose Documenso to
> avoid: we need a technology that requests the signature once and then applies
> it to every page itself. See [Human desktop run](#human-desktop-run-2026-11-08)
> and [Decision needed](#decision-needed-before-us-044).

Disposable
tooling is in [`spikes/documenso`](../../spikes/documenso/README.md); the findings
are the durable result. Story checkboxes and accepted ADRs are unchanged.

## Version and method

- Unmodified Documenso **v2.20.0** Community image; source tag resolves to
  `38ecb217effcc53a7164d7123c51336f636bd3b2`.
- Docker image digest:
  `sha256:05d2ede9fb87bfd8eedc11d81b8bdee43c3e775ea46c4fb64973153ca5ef8eb8`.
- Local PostgreSQL **17.11**, Mailpit **v1.33.0**, self-signed synthetic certificate,
  public signup disabled. No production services/customer data used.
- Renderer: Python **3.12**, Jinja2 **3.1.6**, Markdown **3.7**, Pillow **11.1.0**,
  Playwright **1.56.0** / Chromium **141.0.7390.37**; Inter and Lora fonts.
- Node **22.21.1**, pnpm **12.16.1**; the checked-in namespace helper uses
  **node:22.21.1-bookworm-slim**. Root `pnpm check` and frozen-lockfile install pass, including 31 spike
  boundary/flow tests (30 in the tester run, plus the malformed-JSON regression). Mocks are not evidence of Documenso behaviour.

The [official API guide](https://docs.documenso.com/docs/developers/api) warns that
its prose may lag the endpoints. Request shapes were checked against the
[pinned envelope router](https://github.com/documenso/documenso/tree/v2.20.0/packages/trpc/server/envelope-router)
and [meta schema](https://github.com/documenso/documenso/blob/v2.20.0/packages/lib/types/document-meta.ts),
not assumed from the older document endpoints.

## Answers and implications

| Question | Observed answer / evidence | Meaning for US-044 |
|---|---|---|
| Can the prototype produce unsigned multipage PDFs and coordinates? | **Yes, rendered locally.** `render.py --lang fr` produced 11 pages in 11.72 s; `--lang en` produced 10 pages in 7.36 s (photo generation/browser startup included). Both passed prototype overflow checks and per-page bounds/FR–EN box parity. DOM A4 blocks measured 793.6875 × 1122.515625 px. First French HTML page visually inspected in Chromium: blank departure/return boxes, synthetic identity, no clipping. | API fields use percentages from the top left of each explicit page. Keep the template/manifest hash binding. Warm rerender: 3.37 s FR / 2.72 s EN. This fixture has 12 synthetic photos; these are not production or 10/30-photo benchmarks. English terms remain pending; different page counts are expected. |
| Does one drawing populate every field without more taps? | **No — confirmed by hand on 2026-11-08.** A person signing the 11-page French envelope had to validate the signature on every page: 11 `SIGNATURE` fields, each stored with its own `Signature` row. The earlier scripted Chromium 141 runs showed the same: one drawing left 10 fields remaining until each was clicked. | **ADR-0020's "one signature for every page" (F-17) is not met by Documenso v2.20.0.** Per-page confirmation is the behaviour the project wanted to avoid. Do not start US-044 on this basis; see [Decision needed](#decision-needed-before-us-044). |
| Can request, reminder and completion e-mails be disabled? | **Yes in this local run: 0 new placeholder messages** after create, replacement, and two scripted completions. The same baseline was retained from 18:10 to 18:21 UTC (about 11 minutes); admin reset mail was excluded. Reminder scheduling itself was not waited through for days. The create payload sets `distributionMethod: NONE`, all nine email flags false, and both reminder periods disabled. See [email derivation](https://github.com/documenso/documenso/blob/v2.20.0/packages/lib/types/document-email.ts) and [reminder settings](https://github.com/documenso/documenso/blob/v2.20.0/packages/lib/constants/envelope-reminder.ts). `mail-check` snapshots recipient-filtered IDs before and after each stage. | Use both distribution and explicit email/reminder controls, then verify create/replace/completion and a stated background-job observation interval in Mailpit before relying on suppression. |
| Is a no-mail placeholder accepted? | **Yes, accepted by the real v2 API and completed twice.** Fixture uses `spike@nomail.example.test`, a reserved test subdomain, not an actual client/domain. Creation fetched/verified the recipient and all field coordinates before returning its signing link; no production DNS claim follows. | Local API acceptance supports optional client email. Production no-mail subdomain/DNS provisioning remains separate. |
| Can a waiting envelope be replaced on a language switch? | **Yes, real FR→EN delete/create passed.** French had 11 fields and English 10. The former signing URL returned HTTP 404; the replacement opened with 10 fields remaining. It reuses the synthetic external ID, refuses completed/partially signed envelopes, preserves the old ID and records partial failure after deletion. | Public check/delete is not atomic: prevent concurrent signing/language switching or settle the race before production. There is no rollback after deletion; reconcile partial failure explicitly. |
| How is completion authenticated and the PDF downloaded? | **Genuine delivery succeeded.** The tester recorded `DOCUMENT_COMPLETED` as **SUCCESS / 200** at 18:29:08 UTC with the receiver in Documenso’s network namespace. The authenticated event saved the sealed PDF, PNG (`database-read-only`) and completion record. A duplicate returned 200 without rewriting artifacts; missing/wrong secret returned 401, wrong event 400, unrelated envelope 409. The exact shared header is `X-Documenso-Secret` (not HMAC), identity is `payload.envelopeId`, and download is `/envelope/item/{id}/download?version=signed`. Authenticated malformed JSON now returns 400 without processing. | Re-fetch ownership and completed state; persist PDF/hash before business transitions. Genuine delivery and receiver processing are established locally; retain retry/idempotency and never trust the webhook body alone. |
| Can callbacks reach a local receiver? | **Yes with the tested network-namespace route.** `callback-container.sh` runs the receiver beside Documenso in the same network namespace, with a loopback-only `5432` forward to `postgres:5432` for image extraction. `spike-callback.test` maps to `127.0.0.1` and is the only runtime-allowed callback hostname. Registration rejects literal private/loopback IP URLs. The optional host-bridge path failed on this host: **four** 10-second timeout attempts at 18:19:18, :28, :38 and :48 UTC, plus a separate TCP probe. These were host-network reachability failures, not a Documenso/receiver failure. [Pinned URL check](https://github.com/documenso/documenso/blob/v2.20.0/packages/lib/server-only/webhooks/assert-webhook-url.ts). | Use the documented namespace helper when host firewall rules prevent the bridge route. No public port, public tunnel, firewall change or signing-image patch is required. Verify 401 on a preflight unauthenticated POST and SUCCESS / 200 after signing. |
| Can the signature image be read back? | **Yes via the real local DB; public API omitted the image.** Public get-envelope/get-field schemas omit the signature relation. `getEnvelopeFieldSignatures` exists only as internal session tRPC. The receiver requests the public field first, then uses an optional parameterized read-only query joining `Signature`, `Field`, `Recipient` and `Envelope` scoped to this completed run. The genuine tester callback saved a readable PNG via `database-read-only` (the earlier replay image was 920 × 400); missing-image/failure boundaries also pass with mocks. | Plan for version-sensitive DB access unless a supported public endpoint is established. Keep image and hash tied to the sealed departure evidence. A typed/missing image or failed DB query must be reported as unavailable, not fabricated. |
| Does the sealed PDF have an intact PAdES seal and detect changes? | **« to confirm by hand »** in Adobe Reader, including a separately modified copy and untrusted self-signed identity. The downloaded result was 1,266,470 bytes / 11 pages (10 contract + audit page), with a `ByteRange` and `ETSI.CAdES.detached` SubFilter. These structural observations do not replace seal verification. | Legal sufficiency (L-01/US-092) remains external; retain the sealed departure original as proof. |
| Is desktop embedding or a new tab preferable? | **New tab opened; plain iframe remained empty in the scripted Chromium harness.** Top-level signing completed. Human cross-browser usability remains **« to confirm by hand »**; iframe operation is not established. | Settle desktop behaviour before designing US-044. The iPhone web view/cleanup/sharing/phone timings belong to part 2. |

## Reproduction and retained evidence

Follow the [runbook](../../spikes/documenso/README.md) in order: render FR/EN;
start the local stack and check certificate; create team/token in the UI; set
external secret-file paths; configure callback; run `mail-check -- --baseline`;
`run create -- --lang fr`; `mail-check`; `replace -- --lang en`; `mail-check`;
check old link; open the harness; sign by hand; inspect completion artifacts;
`mail-check` again; inspect the PDF in Adobe Reader. Keep the receiver bounded
with `timeout 300` and renew as needed.

Generated output is ignored and contains capabilities; never commit it. Record
sanitized results here, including mail counts at every stage and elapsed
observation windows, rather than tokens, signing links or webhook bodies.
The spike's unit suite checks validation, API rejection, replacement refusal/
partial failure, secret/event/envelope/status checks, concurrent duplicate
handling, extraction fallback and Mailpit recipient filtering/pagination.
No actual signing observation can be inferred from those tests.

The scripted browser experiment above ran against the real unmodified service,
using synthetic zigzag strokes, not a person's signature. It is independent of
the mocks. Generated artifacts remain ignored. Independently checked tester artifacts from genuine delivery:

- Sealed PDF SHA-256: `720109ed5910377edb7c313e2eea60444171ca57ff8f145b7d36144591fbc6bf`.
- Signature PNG SHA-256: `2a0fae0430ddfae609c170432ae8dacb990e92104ba0972a1338cb24d4e31d84`.

The initial host-bridge attempt failed before application processing; its replay
only established processing. The later tester run established **genuine
Documenso delivery**, with SUCCESS / 200 recorded in `WebhookCall`, and saved the
artifacts above. A duplicate left them unchanged. The sealed PDF has 11 pages,
one `ByteRange` and `ETSI.CAdES.detached`; a 72 dpi raster comparison found the
same synthetic drawing in all 10 departure boxes (273 dark pixels each).
This structural/image evidence does not verify the digital seal in Adobe.
Mailpit in the tester run showed 0 new placeholder messages after each phase
and 0 messages across all recipients during its roughly two-minute window.
The earlier coder run observed 0 new placeholder messages across about 11 minutes.
Neither run waited days for reminder jobs.

The rework run repeated genuine delivery using the checked-in
`callback-container.sh` and Node 22.21.1. The preflight POST returned 401;
Documenso recorded SUCCESS / 200 at **18:38:19 UTC**, and the receiver saved a
1,268,496-byte PDF plus a readable 920 × 400 PNG via `database-read-only`.
A duplicate returned 200 with all three artifact modification times unchanged;
malformed authenticated JSON returned 400. Mailpit again reported 0 new
placeholder messages. Rework hashes:

- Sealed PDF SHA-256: `755f240ab7b3836f7517effdd4695bbb84a0fbd2dcc4ddb213e65451432435d4`.
- Signature PNG SHA-256: `b26a2e011336798a3217777491be0ab4be8a06cba8f96677e3c184ded8f35d4a`.

The plain iframe returned no visible content within the coder's harness
observation; its cause was not established. Top-level signing worked.

## Human desktop run (2026-11-08)

Same pinned stack and runbook, with the receiver in Documenso's network
namespace (`callback-container.sh`). A person signed in a desktop browser; no
scripted drawing was used.

- `run create -- --lang fr` created an 11-page envelope with 11 `SIGNATURE`
  fields at 14:58:17 UTC. `mail-check` after create: **0** new placeholder
  messages.
- **Signing required a validation on every page.** One drawing did not fill
  the other fields; the signer had to confirm the signature on each of the 11
  pages before completion. The envelope reached `COMPLETED` at 14:59:33 UTC.
- Genuine delivery: Documenso recorded `DOCUMENT_COMPLETED` **SUCCESS / 200** at
  14:59:33 UTC. The receiver saved the sealed PDF (1,693,852 bytes, 12 pages:
  11 contract + audit page, one `ByteRange`, `ETSI.CAdES.detached`) and a
  920 × 400 signature PNG via `database-read-only`.
  - Sealed PDF SHA-256: `5ceb86760da45666940053f3df22ec4152bd3400e60e1011a34ae70d6dab96c5`.
  - Signature PNG SHA-256: `b93b76468b1708b984feab543b657b6dfcf064100a9c856de6afaee3df9fa2c4`.
- **Not done in this run:** the FR→EN `replace` step and old-link check, the
  post-completion `mail-check`, and the Adobe Reader seal check. Earlier runs
  above cover replacement; the Adobe check is still outstanding.

## Decision needed before US-044

ADR-0020 rests on Documenso placing **one** drawing in every signature field
(F-17). The human run shows it does not: the signer validates each page
separately. That is the per-page signing experience the project explicitly
wanted to avoid, and the reason a signing technology was chosen: it must
request the signature **once** and then apply it to every page itself.

ADR-0020 names "one tap per page after the first drawing" as a fallback to be
agreed with the client. The project position is that this fallback is **not
acceptable**. So this finding needs a decision before any signing work starts:

- evaluate a technology (or a different Documenso set-up, such as a single
  signature field with the image then applied to every page) that captures the
  signature once and applies it to all pages, while keeping the sealed PDF,
  certificate and evidence requirements of ADR-0020;
- record the outcome in a superseding ADR following ADR-0001, after approval.
  This findings document does not change ADR-0020.

## Remaining gates

- The optional host-bridge route remains unreachable on this host; the documented
  network-namespace route closes the local callback delivery gate. Production
  callback routing still needs its own deployment verification in US-043/US-044.
- **One drawing for every page: failed** (human run, 2026-11-08). Blocks
  US-044 until the [decision above](#decision-needed-before-us-044) is made.
- Tab/iframe behaviour and Adobe Reader seal check (intact seal, untrusted
  self-signed identity, modified copy detected): **« to confirm by hand »**.
- The full story's 30-photo/amendment stress case, homelab and iPhone tests are
  outside ticket #5's server/browser tooling slice and remain incomplete.
- The one-signature failure above is such a material failure: it requires a
  developer/client decision before US-044. This experiment does not revise
  ADR-0020 or silently choose DocuSeal/per-page taps.


# Part 2 — stamping, sealing and browser pad (ticket #31)

US-009; ADR-0023, ADR-0010, ADR-0011, ADR-0021 and ADR-0025.
Date: **2026-11-28**. This section supersedes Part 1's technology gate for
stamping/sealing; the Part 1 history above is unchanged. Dependency #29 is
merged (PR #45, `64fdcf2`). Disposable code and exact commands are in
[`spikes/sealing/README.md`](../../spikes/sealing/README.md). No accepted ADR,
production module, story checkbox, PR or board status was changed.

**The maximum-field page-1 render, stamping, both timestamped seals and browser
capture passed.** The initial reference-layout run failed with 217 FR / 240 EN
page-1 diagnostics. Rework fixed that gate with a spike-local, static print style
and wider value columns, keeping every contract section and pricing on page 1.
The maximum-field specimens now export geometry and are the inputs to the
stamping/sealing measurements below. This does not approve production code or
the manual reader/device checks in #32.

## What was actually run

- Python 3.12.3; Jinja2 3.1.6, Markdown 3.7, Pillow 11.1.0, Playwright 1.56.0 /
  Chromium 141.0.7390.37. Inter 4.0 and pinned Lora, downloaded with checked
  hashes by `setup_fonts.py`. No remote fonts at render time.
- Node 22.21.1 / pnpm 12.16.1; pdf-lib 1.17.1 for stamping;
  **pyHanko 0.38.2 / pyhanko-cli 0.6.0** versus **@libpdf/core 0.5.3** for seals.
  LibPDF's [upstream](https://github.com/LibPDF-js/core) was unarchived and active
  on the check date; the npm release is pinned in the lockfile. This is the
  standalone library, not the retired signing service.
- OpenSSL CMS and RFC 3161 verification, with pypdf 6.7.3 / asn1crypto 1.5.1 for
  extraction; MuPDF 1.27.1 raster comparisons. A fresh RSA-3072 self-signed
  synthetic `.p12` was generated with the existing helper **outside** the checkout.
  No certificate, passphrase or private key is committed or included in artifacts.
- Local Linux x86-64, kernel 6.8.0-147-generic, AMD EPYC 9354P. Chromium OS
  dependencies/fonts were unpacked outside the checkout because this host has
  no administrative package access. The API image was independently built and
  checked: no spike files, pdf-lib, LibPDF or Playwright dependency are present.

| Gate | Observed result |
| --- | --- |
| v2 Chromium render and continuations | Maximum-field 30-photo FR: **23 contract pages**; EN terms-pending specimen: **22**. Normal-field baselines remain 22 / 21 pages. Every contract field and both pricing columns stay on page 1; the extra maximum-field page belongs to the inspection continuation. All 30 thumbnails/full-size photos and ten new damage records with estimates are present. Prior damage continues before the unchanged French terms (two pages), then 15 full-size photo pages. |
| Actual maximum fields on page 1 | **Passed after rework:** zero overflow/bounds/text violations in FR and EN, one contract page, and a hash-bound manifest for every page. Fixed 7.3 pt field text, wrapping and revised column widths replace the initial dense layout. The Chromium regression checks the complete 254-character e-mail, 500-character note, all three 40-digit phones, full pricing (including negative numeric balance bound), and both unchanged legal paragraphs on page 1. No field limit or contractual wording was changed. |
| Geometry / language parity | Print media, decoded images and settled fonts precede measurement. All boxes fit and agree across every normal/maximum FR/EN page within **0.05 pt** after conversion to actual PDF media boxes. Chromium's A4 rounding is about 0.32 pt horizontally; the manifest records actual dimensions and scales DOM measurements accordingly. |
| One drawing, every page, no rerender | **Passed:** the same transparent PNG is embedded once and drawn in every departure rectangle of the saved preview. No browser is used by stamping. MuPDF comparisons at 72 dpi found identical departure crops on all 23 maximum-field pages, unchanged return crops and no changed pixels elsewhere. Exactly one unnumbered certificate page is appended; the preview SHA-256 is unchanged. |
| Evidence certificate | Contract/revision, signer as printed in the synthetic snapshot, staff, server receipt/application times, device/OS/browser/build, test IP, mode, terms, preview ID and preview/drawing/snapshot hashes are printed. The procedural test drawing has no human stroke record. Browser captures separately store PNG/points and their hashes; production preview/current-revision and device attribution remain US-043/044 work. Sealed SHA-256 is stored externally to avoid a circular hash. |
| pyHanko and Node seals | **Both passed on identical stamped inputs**, for 10 and 30 photos. Detached PAdES signatures include ESS certificate binding and a real FreeTSA RFC 3161 signature timestamp. Independent OpenSSL checks pass for document digest/signature, full-file byte coverage, certificate-hash binding, timestamp CMS signature, signature-value imprint and timestamp chain/purpose against the explicitly supplied FreeTSA root. MuPDF also found every page of both sealed outputs pixel-identical to the stamped input, including the certificate. This is not full PAdES conformance certification. |
| TSA failure | With an explicitly unreachable test endpoint, both clients exit nonzero and leave **no sealed PDF**. No unsigned/local-time/untimestamped fallback exists. A transparent loopback relay forwards real RFC 3161 bytes with 20-second upstream timeouts and at least 1.1 s before the first request and between requests. Run one harness at a time per IP. pyHanko makes two requests (size estimate and final token); Node makes one. |
| One-byte mutation | **Both passed:** the script changes exactly one byte of signed Producer metadata outside Contents, preserving byte length, page count and parsing. OpenSSL then reports document integrity **false**, with timestamp signature/imprint/chain still valid. Originals remain intact. Node uses UTF-16 hex metadata; the mutator handles that as well as pyHanko's literal string. Adobe's visible warning is still manual. |
| Browser pad / endpoint | **Passed in Chromium automation** at 1440 and 390 px, DPR 2: mouse and CDP touch strokes, pointer capture, clear, resize, duplicate-confirm suppression, one capture pair per confirmation, decoded PNG and exact stored points. Points are normalized in top-left coordinates; the PNG uses backing-canvas pixels. No local/session storage entries or page errors were observed. Real mouse/trackpad/finger usability and other browser engines remain manual. |

The maximum fixture uses the actual schema limits for the rendered text/numeric
fields: e-mail 254, names/addresses/locations/licences 80, phones 40, plate 20,
additional information 500, integer maxima and numeric(10,2) bounds (negative
balance included), including
the additional driver's printed fields. Dates/card fields retain their defined
formats. The schema also has address `line2`, which the current prototype
neither reads nor prints: this is a separate code/documentation gap for US-040,
not fixed by silently adding or dropping a field here.

## Timings and memory

One sequential run per **maximum-field** case, fresh Chromium processes, warm OS,
font and filesystem caches; first stamp/Node seal also includes cold module/JIT
cost, the second shares that process. No concurrent render or container build
was running in this final measurement. These are observations, not latency
percentiles or production capacity guarantees. Rendering includes synthetic
photo generation, browser startup, pagination, validation, diagnostic screenshot
and PDF writing; sealing includes network and relay rate-limiter wait.

| Photos | Contract + certificate pages | Preview bytes | Render | Stamp | pyHanko seal | Node seal | Chromium peak aggregate RSS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | 10 + 1 | 878,311 | 5.380 s | 1.018 s | 2.496 s | 1.316 s | 504.3 MiB |
| 30 | 23 + 1 | 1,725,058 | 7.594 s | 0.820 s | 2.505 s | 1.643 s | 677.9 MiB |

Images are synthetic 1600×1200 JPEGs (quality 78); thumbnails are 480×360
(quality 72). They are relatively compressible, not representative of every
real camera scene. The 30-photo preview is about 1.65 MiB. Peak Chromium RSS
sums browser, renderer, GPU and utility descendants every **50 ms** (six
processes at the peak); shared pages count per process. It excludes Python,
Node, API and database memory and can miss shorter peaks. It cannot alone size
a concurrent production server. Raw timings, process counts/samples, bytes,
runtime/host and verification records are in generated `output/benchmark.json`.
The table uses successful maximum-field renders from layout version 2; the
earlier rejected reference-layout runs are not successful benchmark evidence. Mobile-data round-trip timing waits for the iPhone phase.

## Exported box format

Schema v1; one-based page numbers; actual PDF page sizes; PDF points;
**bottom-left origin**; interior drawing rectangles exclude the label and date
strip. The hash binds positions to the precise preview; the snapshot is bound
separately. Stamping rejects changed hashes, page dimensions/count/order,
out-of-page and overlapping rectangles. Example (one page shown):

```json
{
  "schemaVersion": 1,
  "origin": "bottom-left",
  "unit": "pt",
  "previewSha256": "3cd94ec31d6c8f619d6acaaa3d8b8527040553d5a2076c4eb3faf3a0b862cbc5",
  "snapshotSha256": "d2be3d463d9ad5297e244b1ffc3a57a5f2f112c8a8643751d807ed47059ffe2c",
  "template": "v2-spike-layout-2",
  "fixture": "synthetic-30-maximum-fr",
  "pages": [
    {
      "page": 1,
      "width": 594.95996,
      "height": 841.91998,
      "departure": {
        "x": 303.9102701417434,
        "y": 76.7022489817792,
        "width": 125.9938634876762,
        "height": 69.70587883019446
      },
      "return": {
        "x": 437.0606131860776,
        "y": 76.7022489817792,
        "width": 125.9938634876762,
        "height": 69.70587883019446
      }
    }
  ]
}
```

The Node stamping API scales the image to fit the departure interior with a
2 pt inset. Every original contract page retains its original n/N label;
numbering excludes the appended evidence page.

## Recommendation and risks

**Certificate glyph coverage:** review reproduced a real failure with the
original standard Helvetica: `Łukasz Wójcik`, `Đorđe Petrović` and Cyrillic names
could not be encoded as WinAnsi. The spike now embeds a subset of pinned
**Inter 4.0** through `@pdf-lib/fontkit` 1.1.1. The unmodified public font and its
OFL licence are bundled under `spikes/sealing/assets/`, so stamping and unit
tests need no external font download. Tests extract the complete Ł/Đ/Cyrillic
names from the resulting PDF with an independent reader, check wide-name
wrapping by measured font width and verify that unsupported characters fail
with an explicit code-point error. Inter is not a universal script fallback;
US-043 must choose coverage/fallbacks for the languages actually supported,
instead of substituting missing-glyph boxes or transliterating a signer's name.
The first Inter OTF/CFF subset trial extracted correctly but MuPDF reported an
unreadable embedded font and fell back during rasterization. The final bundled
TTF subset renders without warnings. `verify:stamp` now rasterizes the
certificate and rejects MuPDF warnings as well as checking extracted hashes;
text extraction alone would have missed that failed trial.

**Maximum-field page-1 headroom:** the old `scrollHeight` value was floored at
the container height and did not measure spare space. The renderer now uses
actual child bounds; `render.json` records `contentHeight`, `remainingHeight`
(CSS px) and `remainingMm`. With the pinned fonts/Chromium and current text:

| Language | Body height | Actual content height | Remaining CSS px | Remaining mm |
| --- | --- | --- | --- | --- |
| FR | 784.953 | 772.797 | 12.156 | 3.216 |
| EN | 784.953 | 783.016 | 1.938 | 0.513 |

The spike requires **remainingHeight >= 0**, not a production safety margin.
A regression moves the last child beyond the body and proves that the metric
goes negative and rendering validation rejects it. The English case has only
about **0.5 mm** left. A font build or Chromium change can tip it into rejection;
L-01/L-02 changes to the declarations/acceptance may need a taller signature
text area, consuming that space. US-040 must set a deliberate margin and rerun
maximum-field tests after approved texts/font/browser changes. Current success
does not make this 7.3 pt layout robust to those changes. Readability and the
legal-text review remain #32 / L-02 checks, not waived requirements.

**Transport evidence:** both signing libraries called the loopback HTTP relay;
the relay called FreeTSA over HTTPS and forwarded genuine RFC 3161 tokens.
Their own direct HTTPS/TLS, redirect and proxy paths were **not tested**.
US-043 must either test the selected library's direct TSA client with the real
network/error conditions, or deliberately retain and test a bounded,
rate-limiting relay. Valid tokens do not prove that untested transport path.

**Preview retention:** pdf-lib 1.17.1 writes a fully rewritten stamped PDF,
not an incremental update; the original preview bytes are not its prefix.
The preview hash printed on the certificate can therefore only be checked
against the separately archived preview required by ADR-0023, not recovered
from the sealed file alone. US-043 can investigate incremental stamping as an
option that retains that prefix; this spike keeps the preview and its hash
unchanged and does not claim to prove incremental stamping.

**Recommend pyHanko for the first US-043 implementation**, pending #32's reader
checks. It produced valid timestamped signatures here and has established
signature validation tooling; its separate bounded CLI fits ADR-0023. The
roughly 2.5-second seal time includes two TSA requests and is small relative
to the handover. Keep Python/runtime versioning and subprocess timeout/cleanup
in the API implementation's explicit work.

LibPDF is a credible maintained Node alternative and was faster here. Its
[signing guide](https://libpdf.documenso.com/docs/guides/signatures) documents
P12Signer and B-T; it does not provide signature verification. pypdf emits
“Xref table not zero-indexed” when reading its outputs, although strict parsing,
OpenSSL and MuPDF accepted the tested files. That warning and reader
compatibility need investigation before selecting it for production. Its
serialization rewrites metadata; raw prefix preservation is not a requirement
of sealing an unsigned stamped file, but independent raster/reader checks are
needed. A digital signature alone does not prove the drawing is placed correctly.

**Recommend FreeTSA for reproducible development/staging experiments**, since
both paths worked with `https://freetsa.org/tsr` and its published root. No other
TSA was required or tested. Its [published policy](https://freetsa.org/freetsa.html)
limits requests to one per second per IP, permits commercial use and provides
best-effort service with **no SLA**. Production selection remains conditional
on availability/timeout requirements, operational monitoring and the legal
review; this experiment does not establish an Adobe-trusted or qualified
production timestamp. Do not weaken ADR-0023 when a timestamp request fails.

The test root was downloaded from FreeTSA's HTTPS publication and explicitly
supplied to OpenSSL, not installed into any system/Adobe trust store. Observed
SHA-256 fingerprint: `A6:37:9E:7C:EC:C0:5F:AA:3C:BF:07:60:13:D7:45:E3:27:BB:BA:A3:8C:0B:9A:F2:24:69:D4:70:1D:18:AA:BC`.
Timestamp cryptographic correctness, TSA trust and the self-signed company's
unverified identity are three separate results. Certificate/root rollover,
renewal, revocation and long-term archival validation are not solved here;
B-T is not B-LT/B-LTA. L-01/L-02/L-04 and English terms approval remain open.

The initial page-1 failure is resolved for this spike, with an explicit static
layout rather than data truncation or automatic fit-to-page scaling. Page-1
value text is **7.3 pt**, matching the reference pricing text (the reference's
other values were 8.2 pt); the existing 6.6 pt labels, legal text and signature
positions are retained. `contract-layout.js` swaps the flight/day-count pair,
gives long values more width and checks that every original label/value cell
is retained. `contract.css` applies fixed wrapping, padding and spacing in both
languages. Saved HTML reflects the measured layout. The new `render:test`
regression also enlarges the text deliberately and confirms overflow detection
still fails closed. Readability remains a specific #32 manual check; US-040
must port and extend this spike's tests instead of treating the old reference
CSS as proven. **No accepted ADR or field limit changed; no change to ADR-0023
is proposed.**

Other limits: this is a standalone canvas, not the production React Native
screen; physical device usability is unproven; loopback-only serving cannot be
opened directly from a different phone; the server receives a submitted PNG
and points but this harness does not prove they depict the same strokes.
Production evidence integrity, current-preview/concurrency checks, protected
key handling, persistent storage/state transitions and failure recovery belong
to US-043/044. Only synthetic artifacts may be shared. Browser data remain in
memory, but downloaded PDFs are outside the application's control.

## To confirm by hand — ticket #32

- Inspect the normal and maximum-field PDFs: page-1 labels/values, continued
  photos/damage, two terms pages, image quality, empty return boxes, all
  departure drawings and the appended unnumbered evidence page. Review the
  maximum-field layout, including fixed 7.3 pt text and the approximately 0.5 mm
  English headroom, before template feature acceptance. Check the certificate
  specimen with Latin extensions and Cyrillic names as well.
- Adobe Reader: both originals show an intact seal and an embedded timestamp;
  inspect separately the untrusted company identity and TSA trust. Both
  tampered copies must report modification. Record reader/version and result.
- Open/share originals in browser viewers, Files, Mail and WhatsApp; check
  every page and the certificate, download/open behavior and file size.
- Real mouse and trackpad on a laptop; a finger on a phone at narrow/landscape
  widths; clear/retry/resize and one confirmation. Check current Chrome, Edge,
  Firefox, Safari, iOS Safari and Android Chrome as applicable. The loopback
  harness needs a local-device or reviewed development-forwarding arrangement
  for a physical phone, not a public deployment of this test endpoint.
- Native iPhone pad/share-sheet and mobile-data round trip wait for the iPhone
  phase under ADR-0025; they are not evidence supplied by ticket #31.

## Reproduce and retain evidence

Follow the [spike README](../../spikes/sealing/README.md): setup; render normal
FR/EN and maximum-field specimens; run `render:test`; stamp; verify every stamped page; create an
external synthetic certificate; seal each library; verify each with the TSA
root; mutate and verify each modified copy; run browser tests and benchmark.
The commands produce review specimens without a deployed server. The local
endpoint is only required for the pad. Public TSA access is the only live
signing dependency.

Representative final 30-photo sealed SHA-256 values:

- pyHanko: `882f37c4c98469a5402a3037205bcdc295f016b36d4f101441022b942c0e4722`.
- Node: `e9b6f254c6e5b3f99cd447e5426a9c2b68dc4fd425956c9c448739ea8be83682`.

They share stamped input SHA-256 `56dbf1791f5e3e4a9d65b1a500aa75a388fe237c6b0f85a56003967e640a5ab9`.
Hashes change on reproduction because certificates and timestamps are fresh.
The conductor may attach only synthetic PDF/JSON/PNG artifacts to the PR;
never the `.p12`, passphrase, private key or virtual environment. Root
`pnpm check`, the browser suite and API image isolation checks passed locally;
CI and the human/device checks above are not claimed as run.
