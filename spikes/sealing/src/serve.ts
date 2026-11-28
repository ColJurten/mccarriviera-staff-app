import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { z } from 'zod';
import { here, hash, saveJson } from './common.js';

const point = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    t: z.number().nonnegative(),
    pressure: z.number().min(0).max(1),
  })
  .strict();
const captureSchema = z
  .object({
    png: z
      .string()
      .max(1800000)
      .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/),
    coordinateSpace: z.literal('normalized-top-left'),
    width: z.number().int().min(1).max(5000),
    height: z.number().int().min(1).max(5000),
    strokes: z
      .array(
        z
          .object({
            pointerType: z.enum(['mouse', 'touch', 'pen']),
            points: z.array(point).min(2).max(20000),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export async function validateCapture(raw: unknown) {
  const capture = captureSchema.parse(raw);
  if (capture.strokes.reduce((n, s) => n + s.points.length, 0) > 20000)
    throw new Error('Too many points');
  const png = Buffer.from(capture.png.split(',')[1]!, 'base64');
  if (
    !png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
    png.length < 24 ||
    png.readUInt32BE(16) !== capture.width ||
    png.readUInt32BE(20) !== capture.height
  )
    throw new Error('Invalid PNG dimensions');
  if (capture.width * capture.height > 8000000)
    throw new Error('PNG too large');
  const doc = await PDFDocument.create();
  await doc.embedPng(png); // Decode the PNG, not just its magic bytes.
  for (const stroke of capture.strokes)
    for (let i = 1; i < stroke.points.length; i++)
      if (stroke.points[i]!.t < stroke.points[i - 1]!.t)
        throw new Error('Nonmonotonic points');
  return { capture, png };
}
export async function serve(out: string, port = 43131) {
  await mkdir(out, { recursive: true });
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
    );
    void (async () => {
      const address = server.address();
      const origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : port}`;
      if (req.headers.host !== new URL(origin).host) {
        res.writeHead(403).end();
        return;
      }
      if (req.method === 'GET' && (req.url === '/' || req.url === '/pad.js')) {
        res.setHeader(
          'Content-Type',
          req.url === '/'
            ? 'text/html; charset=utf-8'
            : 'text/javascript; charset=utf-8',
        );
        res.end(
          await readFile(
            join(here, req.url === '/' ? 'browser.html' : 'pad.js'),
          ),
        );
        return;
      }
      if (req.method !== 'POST' || req.url !== '/capture') {
        res.writeHead(404).end();
        return;
      }
      if (req.headers.origin !== origin) {
        res.writeHead(403).end();
        return;
      }
      if (req.headers['content-type'] !== 'application/json') {
        res.writeHead(415).end();
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 2000000) {
          res.writeHead(413).end();
          req.resume();
          return;
        }
        chunks.push(chunk);
      }
      const { capture, png } = await validateCapture(
        JSON.parse(Buffer.concat(chunks).toString('utf8')),
      );
      const id = randomUUID();
      const { png: _png, ...points } = capture;
      void _png;
      await writeFile(join(out, `${id}.png`), png, { flag: 'wx' });
      await saveJson(join(out, `${id}.json`), {
        ...points,
        receivedAt: new Date().toISOString(),
        pngSha256: hash(png),
        pointsSha256: hash(JSON.stringify(points)),
      });
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(201).end(JSON.stringify({ id }));
    })().catch(() => {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    });
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}
