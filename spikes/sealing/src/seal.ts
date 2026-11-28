import { readFile, writeFile, realpath, unlink } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { PDF, P12Signer, HttpTimestampAuthority } from '@libpdf/core';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { timestampRelay } from './tsa.js';
import { here, command, hash, saveJson } from './common.js';

export async function seal(
  out: string,
  library: 'pyhanko' | 'node',
  tsa = 'https://freetsa.org/tsr',
) {
  const secrets = process.env.LOCAL_SECRETS_DIR;
  if (!secrets)
    throw new Error(
      'Set LOCAL_SECRETS_DIR to an external synthetic certificate directory',
    );
  const dir = await realpath(secrets);
  const checkout = resolve(here, '../..');
  const common = resolve(
    command('git', [
      'rev-parse',
      '--path-format=absolute',
      '--git-common-dir',
    ]).trim(),
    '..',
  );
  if (
    [checkout, common].some(
      (root) => dir === root || dir.startsWith(root + sep),
    )
  )
    throw new Error('Certificate must be outside repository');
  const input = join(out, 'stamped.pdf'),
    output = join(out, `sealed-${library}.pdf`),
    partial = output + '.partial';
  await unlink(output).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
  const original = await readFile(input);
  const start = performance.now();
  const relay = await timestampRelay(tsa);
  try {
    if (library === 'pyhanko') {
      await promisify(execFile)(
        join(here, '.venv/bin/pyhanko'),
        [
          'sign',
          'addsig',
          '--field',
          'CompanySeal',
          '--use-pades',
          '--timestamp-url',
          relay.url,
          'pkcs12',
          '--passfile',
          join(dir, 'signing-passphrase'),
          input,
          partial,
          join(dir, 'cert.p12'),
        ],
        { timeout: 90000, maxBuffer: 4 * 1024 * 1024 },
      );
      await writeFile(output, await readFile(partial));
    } else {
      const pdf = await PDF.load(original);
      const signer = await P12Signer.create(
        await readFile(join(dir, 'cert.p12')),
        (await readFile(join(dir, 'signing-passphrase'), 'utf8')).trim(),
      );
      const signed = await pdf.sign({
        signer,
        level: 'B-T',
        timestampAuthority: new HttpTimestampAuthority(relay.url, {
          timeout: 20000,
        }),
        fieldName: 'CompanySeal',
        reason: 'Synthetic US-009 experiment',
      });
      await writeFile(output, signed.bytes);
    }
    const record = {
      library,
      tsa,
      timestampRequests: relay.requests(),
      inputSha256: hash(original),
      sealedSha256: hash(await readFile(output)),
      sealSeconds: (performance.now() - start) / 1000,
    };
    await saveJson(join(out, `seal-${library}.json`), record);
    return record;
  } catch (error) {
    await unlink(output).catch(() => {});
    await saveJson(join(out, `seal-${library}.json`), {
      library,
      tsa,
      inputSha256: hash(original),
      failed: true,
      elapsedSeconds: (performance.now() - start) / 1000,
      error:
        error instanceof Error
          ? error.message.replaceAll(dir, '<external secrets>')
          : 'Sealing failed',
    });
    throw new Error(
      `${library} sealing failed; no untimestamped fallback. See seal-${library}.json`,
    );
  } finally {
    await relay.close();
    await unlink(partial).catch(() => {});
  }
}
