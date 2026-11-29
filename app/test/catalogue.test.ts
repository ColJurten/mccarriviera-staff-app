import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { catalogues, t } from '../src/i18n';
import { fr } from '../src/i18n/fr';

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((item) =>
    item.isDirectory()
      ? files(join(dir, item.name))
      : /\.tsx?$/.test(item.name)
        ? [join(dir, item.name)]
        : [],
  );
}
const required = [
  ...new Set(
    files('src')
      .filter((file) => !file.endsWith('/fr.ts'))
      .flatMap((file) =>
        [
          ...readFileSync(file, 'utf8').matchAll(
            /['"]([a-zA-Z]+\.[a-zA-Z]+)['"]/g,
          ),
        ].map((match) => match[1]!),
      ),
  ),
];
function missing(catalogue: Record<string, string>) {
  return required.filter((key) => !catalogue[key]?.trim());
}
test('every registered catalogue supplies every referenced UI key', () => {
  expect(required.length).toBeGreaterThan(35);
  for (const catalogue of Object.values(catalogues))
    expect(missing(catalogue)).toEqual([]);
  expect(
    Object.keys(fr).every((key) => t(key as keyof typeof fr).length > 0),
  ).toBe(true);
});
test('removing a required key fails parity', () => {
  const incomplete: Record<string, string> = { ...fr };
  delete incomplete['nav.home'];
  expect(missing(incomplete)).toContain('nav.home');
});
