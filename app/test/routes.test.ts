import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

function routes(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? routes(join(dir, entry.name))
      : entry.name.endsWith('.tsx') && entry.name !== '_layout.tsx'
        ? [join(dir, entry.name)]
        : [],
  );
}
test('screen documentation lists every actual Router screen', () => {
  const documentation = readFileSync('../docs/screens.md', 'utf8');
  for (const route of routes('src/app'))
    expect(documentation).toContain(route.replace('src/app/', ''));
  expect(documentation).toContain('```mermaid');
  expect(existsSync('ios')).toBe(false);
  expect(existsSync('android')).toBe(false);
});
test('all seven platform capabilities have both web and native boundaries', () => {
  for (const name of [
    'session',
    'camera',
    'file-picker',
    'sharing',
    'pdf-viewer',
    'signature-pad',
    'app-lock',
  ]) {
    const extension = ['camera', 'signature-pad'].includes(name) ? 'tsx' : 'ts';
    for (const platform of ['web', 'native'])
      expect(existsSync(`src/platform/${name}.${platform}.${extension}`)).toBe(
        true,
      );
  }
});
