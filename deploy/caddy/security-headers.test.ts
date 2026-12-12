import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const read = (file: string) =>
  readFileSync(new URL(file, import.meta.url), 'utf8');

// Recursively follow file imports, so moving a weakened policy to another file
// cannot make the static guard pass. Snippet names are defined in these files.
function staticPolicy(file: string, seen = new Set<string>()): string {
  file = new URL(file, import.meta.url).href;
  if (seen.has(file)) return '';
  seen.add(file);
  const text = read(file);
  return (
    text +
    [...text.matchAll(/^\s*import ([^\s#]+)/gm)]
      .filter((match) =>
        existsSync(new URL(match[1]!, new URL(file, import.meta.url))),
      )
      .map((match) =>
        staticPolicy(
          new URL(match[1]!, new URL(file, import.meta.url)).href,
          seen,
        ),
      )
      .join('\n')
  );
}
test.each(['Caddyfile.local', 'Caddyfile.staging', 'security-headers.caddy'])(
  '%s and its imports stay strict',
  (file) => {
    const policy = staticPolicy(file);
    expect(policy).not.toMatch(/unsafe-(?:eval|inline)/i);
    expect(policy).toContain("script-src 'self';");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain('>Cache-Control "no-store"');
    expect(
      [...policy.matchAll(/'sha256-([^']+)'/g)].map((match) => match[1]),
    ).toEqual([createHash('sha256').update('').digest('base64')]);
  },
);

test('the only Metro allowances are eval and WebSockets on the public origin', () => {
  const dev = read('Caddyfile.dev');
  expect(dev).toContain('import security-headers.caddy');
  expect(dev).toContain('import security-headers');
  expect(dev).not.toContain('unsafe-inline');
  expect(dev).toContain(
    "\"script-src 'self'\" \"script-src 'self' 'unsafe-eval'\"",
  );
  expect(dev).toContain(
    '"connect-src \'self\'" "connect-src \'self\' ws://localhost wss://localhost"',
  );
  expect(
    [...dev.matchAll(/wss?:\/\/[^\s";]+/g)].map((match) => match[0]),
  ).toEqual(['ws://localhost', 'wss://localhost']);
  const override = read('../compose.local.dev.yml');
  expect(override).not.toMatch(/ports:|--tunnel/);
});

test('externalizes export CSS, preserves app scripts and refuses inline script', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mcr-export-'));
  const entry = join(directory, 'index.html');
  const prepare = () =>
    execFileSync(
      process.execPath,
      [new URL('./prepare-export.mjs', import.meta.url).pathname, directory],
      { timeout: 10000, stdio: 'pipe' },
    );
  try {
    writeFileSync(
      entry,
      '<head><style id="expo-reset">body {height:100%}</style></head><body><script src="/entry.js" defer></script></body>',
    );
    prepare();
    const html = readFileSync(entry, 'utf8');
    expect(html).toContain('<link rel="stylesheet" href="/expo-reset.css">');
    expect(html).toContain('<script src="/entry.js" defer></script>');
    expect(html).not.toContain('<style');
    expect(readFileSync(join(directory, 'expo-reset.css'), 'utf8')).toBe(
      'body {height:100%}',
    );
    writeFileSync(entry, '<script>window.unexpected = true</script>');
    expect(prepare).toThrow();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
