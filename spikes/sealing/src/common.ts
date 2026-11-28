import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { z } from 'zod';

export const here = fileURLToPath(new URL('..', import.meta.url));
export const python = join(here, '.venv/bin/python');
export const hash = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');
export const json = async (path: string) =>
  JSON.parse(await readFile(path, 'utf8')) as unknown;
export const saveJson = async (path: string, value: unknown) =>
  writeFile(path, JSON.stringify(value, null, 2) + '\n');
export function command(
  file: string,
  args: string[],
  timeout = 120000,
): string {
  return execFileSync(file, args, {
    cwd: here,
    encoding: 'utf8',
    timeout,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 4 * 1024 * 1024,
  });
}
const rectangle = z
  .object({
    x: z.number().nonnegative(),
    y: z.number().nonnegative(),
    width: z.number().positive(),
    height: z.number().positive(),
  })
  .strict();
export const geometrySchema = z
  .object({
    schemaVersion: z.literal(1),
    origin: z.literal('bottom-left'),
    unit: z.literal('pt'),
    previewSha256: z.string().regex(/^[a-f0-9]{64}$/),
    snapshotSha256: z.string().regex(/^[a-f0-9]{64}$/),
    template: z.string(),
    fixture: z.string(),
    pages: z
      .array(
        z
          .object({
            page: z.number().int().positive(),
            width: z.number().positive(),
            height: z.number().positive(),
            departure: rectangle,
            return: rectangle,
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
export type Geometry = z.infer<typeof geometrySchema>;
export function validateGeometry(
  raw: unknown,
  preview: Uint8Array,
  dimensions: { width: number; height: number }[],
): Geometry {
  const manifest = geometrySchema.parse(raw);
  if (hash(preview) !== manifest.previewSha256)
    throw new Error('Preview hash mismatch');
  if (manifest.pages.length !== dimensions.length)
    throw new Error('Page count mismatch');
  manifest.pages.forEach((page, i) => {
    const actual = dimensions[i]!;
    if (
      page.page !== i + 1 ||
      Math.abs(page.width - actual.width) > 1 ||
      Math.abs(page.height - actual.height) > 1
    )
      throw new Error('Page geometry mismatch');
    for (const r of [page.departure, page.return])
      if (r.x + r.width > page.width || r.y + r.height > page.height)
        throw new Error('Drawing outside page');
    const a = page.departure,
      b = page.return;
    if (
      a.x < b.x + b.width &&
      a.x + a.width > b.x &&
      a.y < b.y + b.height &&
      a.y + a.height > b.y
    )
      throw new Error('Drawing boxes overlap');
  });
  return manifest;
}
export function outputPath(value: string | undefined) {
  return resolve(here, value ?? 'output/30-fr');
}
