import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { expect, test } from 'vitest';

test('the DOM test environment starts without optional Zstd support', () => {
  // Reproduce the checkpoint's missing zlib API in an isolated process. The
  // actual platform suite must start rather than silently lose its worker.
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=commonjs',
      '--eval',
      `
        const zlib = require('node:zlib');
        Object.defineProperty(zlib, 'createZstdDecompress', { value: undefined });
        const { JSDOM } = require('jsdom');
        const dom = new JSDOM('<!doctype html><p>synthetic</p>');
        if (dom.window.document.querySelector('p').textContent !== 'synthetic') {
          throw new Error('DOM environment did not initialize');
        }
        dom.window.close();
      `,
    ],
    { encoding: 'utf8', timeout: 15_000 },
  );
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
});
