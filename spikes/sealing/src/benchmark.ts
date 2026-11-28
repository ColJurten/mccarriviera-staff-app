import { parseArgs } from 'node:util';
import { mkdir } from 'node:fs/promises';
import { cpus, platform, release } from 'node:os';
import { join } from 'node:path';
import { command, here, json, outputPath, python, saveJson } from './common.js';
import { stamp } from './stamp.js';
import { seal } from './seal.js';
const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: {
    photos: { type: 'string', default: '10,30' },
    tsa: { type: 'string', default: 'https://freetsa.org/tsr' },
    'max-fields': { type: 'boolean', default: false },
    'tsa-root': { type: 'string' },
  },
});
const counts = values.photos!.split(',').map(Number);
if (counts.some((n) => ![10, 30].includes(n)))
  throw new Error('Use --photos 10,30');
const rows = [];
for (const count of counts) {
  const out = outputPath(
    `output/${count}-${values['max-fields'] ? 'max-' : ''}fr`,
  );
  await mkdir(out, { recursive: true });
  command(
    python,
    [
      join(here, 'render.py'),
      '--photos',
      String(count),
      '--out',
      out,
      ...(values['max-fields'] ? ['--max-fields'] : []),
    ],
    180000,
  );
  const render = await json(join(out, 'render.json'));
  const stamped = await stamp(out);
  command(python, [join(here, 'verify_stamp.py'), out]);
  const seals = [];
  for (const library of ['pyhanko', 'node'] as const) {
    try {
      const sealed = await seal(out, library, values.tsa);
      const file = join(out, `sealed-${library}.pdf`);
      const trust = values['tsa-root']
        ? ['--tsa-root', values['tsa-root']]
        : [];
      command(python, [
        join(here, 'verify.py'),
        file,
        '--stamped',
        join(out, 'stamped.pdf'),
        ...trust,
      ]);
      command(python, [join(here, 'tamper.py'), file]);
      command(python, [
        join(here, 'verify.py'),
        file.replace('.pdf', '.tampered.pdf'),
        '--expect-tampered',
        ...trust,
      ]);
      seals.push({
        ...sealed,
        verification: await json(file.replace('.pdf', '.verify.json')),
      });
    } catch (error) {
      seals.push({
        library,
        failed: true,
        error: error instanceof Error ? error.message : 'Verification failed',
        details: `${out}/seal-${library}.json and validation output`,
      });
    }
  }
  rows.push({ render, stamp: stamped, seals });
  await saveJson(outputPath('output/benchmark.json'), {
    conditions:
      'One run per case, fresh Chromium process; OS/font/filesystem caches warm. Render includes synthetic photo generation, browser startup, layout validation and PDF output. Seal includes TSA network and rate limiter. No parallel render/seal jobs.',
    node: process.version,
    cpu: cpus()[0]?.model,
    host: `${platform()} ${release()}`,
    rows,
  });
}
console.log(
  JSON.stringify(
    rows.map((row) => ({
      stampSeconds: row.stamp.stampSeconds,
      seals: row.seals.map((seal) =>
        'failed' in seal
          ? seal
          : {
              library: seal.library,
              sealSeconds: seal.sealSeconds,
              sealedSha256: seal.sealedSha256,
            },
      ),
    })),
    null,
    2,
  ),
);
if (rows.some((row) => row.seals.some((seal) => 'failed' in seal)))
  process.exitCode = 1;
