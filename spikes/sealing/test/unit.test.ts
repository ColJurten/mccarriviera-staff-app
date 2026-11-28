import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { timestampRelay } from '../src/tsa.js';
import { afterEach, expect, test } from 'vitest';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, PDFDict, PDFName } from 'pdf-lib';
import { PDF } from '@libpdf/core';
import { hash, saveJson, validateGeometry } from '../src/common.js';
import { stamp } from '../src/stamp.js';
import { serve, validateCapture } from '../src/serve.js';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAYAAACzzX7wAAAAFUlEQVR4nGOU0Yj5z4AHMOGTpI4CANMUAafDmGwrAAAAAElFTkSuQmCC',
  'base64',
);
const spike = fileURLToPath(new URL('..', import.meta.url));
const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((d) => rm(d, { recursive: true, force: true })),
  );
});
async function temp() {
  const dir = await mkdtemp(join(tmpdir(), 'us009-unit-'));
  directories.push(dir);
  return dir;
}
async function specimen() {
  const dir = await temp(),
    doc = await PDFDocument.create();
  doc.addPage([600, 840]);
  doc.addPage([600, 840]);
  const bytes = await doc.save(),
    snapshot = Buffer.from('{"synthetic":true}');
  const manifest = {
    schemaVersion: 1,
    origin: 'bottom-left',
    unit: 'pt',
    previewSha256: hash(bytes),
    snapshotSha256: hash(snapshot),
    template: 'test-v2',
    fixture: 'test-fr',
    pages: [1, 2].map((page) => ({
      page,
      width: 600,
      height: 840,
      departure: { x: 300, y: 60, width: 100, height: 70 },
      return: { x: 430, y: 60, width: 100, height: 70 },
    })),
  };
  await Promise.all([
    writeFile(join(dir, 'preview.pdf'), bytes),
    writeFile(join(dir, 'snapshot.json'), snapshot),
    writeFile(join(dir, 'sig-departure.png'), png),
    saveJson(join(dir, 'geometry.json'), manifest),
  ]);
  return { dir, bytes, manifest };
}
test('stamps every saved preview page and appends exactly one evidence page without changing preview', async () => {
  const { dir, bytes } = await specimen();
  const result = await stamp(dir);
  const doc = await PDFDocument.load(await readFile(join(dir, 'stamped.pdf')));
  expect(doc.getPageCount()).toBe(3);
  expect(result.contractPages).toBe(2);
  expect(result.drawingSha256).toBe(hash(png));
  expect(await readFile(join(dir, 'preview.pdf'))).toEqual(Buffer.from(bytes));
  for (const page of doc.getPages().slice(0, 2))
    expect(
      page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict).keys(),
    ).toHaveLength(1);
});
test('embeds Unicode certificate names and wraps wide text without losing characters', async () => {
  const { dir, manifest } = await specimen();
  const data = {
    renter: { first_name: 'Łukasz Đorđe Виктория', last_name: 'W'.repeat(80) },
    departure: { agent: 'Đorđe Łucja Ольга Петрова' },
  };
  const snapshot = JSON.stringify(data);
  manifest.snapshotSha256 = hash(snapshot);
  await writeFile(join(dir, 'snapshot.json'), snapshot);
  await saveJson(join(dir, 'geometry.json'), manifest);
  const evidence = await stamp(dir);
  const doc = await PDF.load(await readFile(join(dir, 'stamped.pdf')));
  const certificate = doc.getPage(2)!.extractText();
  const text = certificate.text.replace(/\s/g, '');
  expect(text).toContain(evidence.signer.replace(/\s/g, ''));
  expect(text).toContain(data.departure.agent.replace(/\s/g, ''));
  expect(text).toContain(evidence.previewSha256);
  for (const line of certificate.lines) {
    expect(line.bbox.x).toBeGreaterThanOrEqual(35.9);
    expect(line.bbox.x + line.bbox.width).toBeLessThanOrEqual(
      certificate.width - 35.9,
    );
    expect(line.bbox.y).toBeGreaterThan(25);
  }
  const bytes = await readFile(
    new URL('../assets/Inter-Regular.ttf', import.meta.url),
  );
  expect(hash(bytes)).toBe(
    '64f8be6e55c37e32ef03da99714bf3aa58b8f2099bfe4f759a7578e3b8291123',
  );
});
test('reports unsupported certificate glyphs instead of substituting a missing-glyph box', async () => {
  const { dir, manifest } = await specimen();
  const snapshot = JSON.stringify({
    renter: { first_name: '漢', last_name: 'Synthetic' },
  });
  manifest.snapshotSha256 = hash(snapshot);
  await writeFile(join(dir, 'snapshot.json'), snapshot);
  await saveJson(join(dir, 'geometry.json'), manifest);
  await expect(stamp(dir)).rejects.toThrow('Certificate font lacks U+6F22');
  await expect(readFile(join(dir, 'stamped.pdf'))).rejects.toHaveProperty(
    'code',
    'ENOENT',
  );
});
test('rejects changed preview, snapshot, bounds, order, origin and overlapping boxes', async () => {
  const { dir, bytes, manifest } = await specimen();
  const sizes = [
    { width: 600, height: 840 },
    { width: 600, height: 840 },
  ];
  expect(() =>
    validateGeometry(
      { ...manifest, previewSha256: '0'.repeat(64) },
      bytes,
      sizes,
    ),
  ).toThrow('hash');
  expect(() =>
    validateGeometry({ ...manifest, origin: 'top-left' }, bytes, sizes),
  ).toThrow();
  for (const mutate of [
    (m: typeof manifest) => (m.pages[0]!.page = 2),
    (m: typeof manifest) => (m.pages[0]!.departure.x = 590),
    (m: typeof manifest) => (m.pages[0]!.departure.x = 430),
  ]) {
    const m = structuredClone(manifest);
    mutate(m);
    expect(() => validateGeometry(m, bytes, sizes)).toThrow();
  }
  await writeFile(join(dir, 'snapshot.json'), 'changed');
  await expect(stamp(dir)).rejects.toThrow('Snapshot hash');
});
const capture = {
  png: 'data:image/png;base64,' + png.toString('base64'),
  coordinateSpace: 'normalized-top-left',
  width: 8,
  height: 4,
  strokes: [
    {
      pointerType: 'mouse',
      points: [
        { x: 0.1, y: 0.2, t: 1, pressure: 0.5 },
        { x: 0.8, y: 0.5, t: 2, pressure: 0.5 },
      ],
    },
  ],
};
test('validates decoded PNG dimensions and bounded normalized stroke points', async () => {
  await expect(validateCapture(capture)).resolves.toHaveProperty('png', png);
  for (const bad of [
    { ...capture, width: 9 },
    { ...capture, strokes: [] },
    {
      ...capture,
      strokes: [
        {
          pointerType: 'mouse',
          points: [
            { x: 2, y: 0, t: 0, pressure: 0 },
            { x: 0, y: 0, t: 1, pressure: 0 },
          ],
        },
      ],
    },
    { ...capture, png: 'data:image/png;base64,YWJjZA==' },
  ])
    await expect(validateCapture(bad)).rejects.toThrow();
});
test('loopback endpoint stores one PNG/points pair and rejects malformed and cross-origin requests', async () => {
  const dir = await temp(),
    server = await serve(dir, 0);
  const a = server.address();
  if (!a || typeof a === 'string') throw new Error('No port');
  const base = `http://127.0.0.1:${a.port}`;
  try {
    const post = (body: string, origin = base) =>
      fetch(base + '/capture', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body,
      });
    expect(
      (await post(JSON.stringify(capture), 'https://example.test')).status,
    ).toBe(403);
    expect((await post('{')).status).toBe(400);
    expect(await readdir(dir)).toEqual([]);
    expect((await post(JSON.stringify(capture))).status).toBe(201);
    const files = await readdir(dir);
    expect(files).toHaveLength(2);
    expect(
      await readFile(
        join(
          dir,
          files.find((f) => f.endsWith('.png'))!,
        ),
      ),
    ).toEqual(png);
    expect(
      JSON.parse(
        await readFile(
          join(
            dir,
            files.find((f) => f.endsWith('.json'))!,
          ),
          'utf8',
        ),
      ).strokes,
    ).toEqual(capture.strokes);
    expect((await post(' '.repeat(2000001))).status).toBe(413);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('RFC3161 relay forwards exact bytes, spaces requests and rejects upstream failure', async () => {
  const received: { body: Buffer; time: number }[] = [];
  let reject = false;
  const upstream = createServer(async (req, res) => {
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part);
    received.push({ body: Buffer.concat(parts), time: Date.now() });
    res
      .writeHead(reject ? 503 : 200, {
        'content-type': 'application/timestamp-reply',
      })
      .end('synthetic relay response, not a timestamp');
  });
  await new Promise<void>((resolve) =>
    upstream.listen(0, '127.0.0.1', resolve),
  );
  const address = upstream.address();
  if (!address || typeof address === 'string') throw new Error('No port');
  const relay = await timestampRelay(`http://127.0.0.1:${address.port}`);
  try {
    for (let i = 0; i < 2; i++) {
      const response = await fetch(relay.url, {
        method: 'POST',
        body: Buffer.from([1, 2, i]),
      });
      expect(response.status).toBe(200);
      expect(await response.text()).toContain('synthetic');
    }
    expect(received[0]!.body).toEqual(Buffer.from([1, 2, 0]));
    expect(received[1]!.time - received[0]!.time).toBeGreaterThanOrEqual(1000);
    reject = true;
    expect(
      (await fetch(relay.url, { method: 'POST', body: 'rejected' })).status,
    ).toBe(502);
  } finally {
    await relay.close();
    upstream.closeAllConnections();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
}, 10000);

test('never tracks signing certificates and ignores any left in the spike', () => {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: spike, encoding: 'utf8' });
  const tracked = git('ls-files', '--full-name', ':/').split('\n');
  expect(
    tracked.filter((path) => /\.(p12|pfx|key|pem)$|passphrase/i.test(path)),
  ).toEqual([]);
  for (const path of [
    'cert.p12',
    'output/cert.p12',
    'signing-passphrase.key',
    'output/freetsa-root.pem',
    'output/30-fr/sealed-node.pdf',
  ]) {
    expect(git('check-ignore', path).trim()).toBe(path);
  }
});
