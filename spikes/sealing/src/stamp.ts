import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { hash, json, saveJson, validateGeometry } from './common.js';

export async function stamp(
  out: string,
  drawingPath = join(out, 'sig-departure.png'),
) {
  const start = performance.now();
  const preview = await readFile(join(out, 'preview.pdf'));
  const document = await PDFDocument.load(preview);
  const geometry = validateGeometry(
    await json(join(out, 'geometry.json')),
    preview,
    document.getPages().map((p) => p.getSize()),
  );
  const snapshot = await readFile(join(out, 'snapshot.json'));
  if (hash(snapshot) !== geometry.snapshotSha256)
    throw new Error('Snapshot hash mismatch');
  const drawingBytes = await readFile(drawingPath);
  const drawing = await document.embedPng(drawingBytes);
  for (const box of geometry.pages) {
    const r = box.departure;
    const scale = Math.min(
      (r.width - 4) / drawing.width,
      (r.height - 4) / drawing.height,
    );
    if (scale <= 0) throw new Error('Drawing box too small');
    const width = drawing.width * scale,
      height = drawing.height * scale;
    document.getPage(box.page - 1).drawImage(drawing, {
      x: r.x + (r.width - width) / 2,
      y: r.y + (r.height - height) / 2,
      width,
      height,
    });
  }
  const data = JSON.parse(snapshot.toString('utf8')) as {
    renter?: { first_name: string; last_name: string };
    departure?: { agent: string };
  };
  const evidence = {
    contract: 'MCR-2026-0042',
    revision: 1,
    signer: data.renter
      ? `${data.renter.first_name} ${data.renter.last_name}`
      : 'Synthetic specimen renter',
    staff: data.departure?.agent ?? 'Synthetic staff user',
    previewId: geometry.fixture,
    mode: 'in_person',
    serverReceivedAt: new Date().toISOString(),
    appliedAt: new Date().toISOString(),
    device: 'Synthetic laptop',
    os: 'Linux (test harness)',
    browser: 'Scripted specimen (browser capture stored separately)',
    webBuild: 'US-009-spike-1',
    ip: '192.0.2.31',
    terms: geometry.fixture.endsWith('en')
      ? 'EN TERMS PENDING - specimen only'
      : 'FR v1',
    previewSha256: hash(preview),
    drawingSha256: hash(drawingBytes),
    snapshotSha256: hash(snapshot),
  };
  const page = document.addPage([595.2756, 841.8898]);
  const font = await document.embedFont(StandardFonts.Helvetica);
  page.drawText('Signature certificate - SYNTHETIC SPECIMEN', {
    x: 36,
    y: 800,
    size: 16,
    font,
  });
  let y = 772;
  for (const [key, value] of Object.entries(evidence)) {
    page.drawText(`${key}:`, {
      x: 36,
      y,
      size: 9,
      font,
      color: rgb(0.35, 0.3, 0.2),
    });
    y -= 13;
    // Split long hashes without removing characters; certificate is deliberately unnumbered.
    for (let i = 0; i < value.toString().length; i += 90) {
      page.drawText(value.toString().slice(i, i + 90), {
        x: 36,
        y,
        size: 9,
        font,
      });
      y -= 13;
    }
    y -= 4;
  }
  page.drawText(
    'Contract page count excludes this certificate. Sealed SHA-256 is stored externally.',
    { x: 36, y: 32, size: 8, font },
  );
  const stamped = await document.save({ useObjectStreams: false });
  await writeFile(join(out, 'stamped.pdf'), stamped);
  const record = {
    ...evidence,
    contractPages: geometry.pages.length,
    stampedSha256: hash(stamped),
    stampSeconds: (performance.now() - start) / 1000,
  };
  await saveJson(join(out, 'stamp.json'), record);
  if (hash(await readFile(join(out, 'preview.pdf'))) !== geometry.previewSha256)
    throw new Error('Preview was altered');
  return record;
}
