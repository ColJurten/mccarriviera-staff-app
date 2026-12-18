import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { violations } from './ui-conventions';

export function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((item) =>
    item.isDirectory()
      ? sourceFiles(join(directory, item.name))
      : /\.tsx?$/.test(item.name)
        ? [join(directory, item.name)]
        : [],
  );
}
const sharedUi = [
  'src/app',
  'src/components',
  'src/auth',
  'src/vehicles',
  'src/clients',
]
  .flatMap(sourceFiles)
  .filter(
    (file) =>
      (!file.startsWith('src/auth/') &&
        !file.startsWith('src/vehicles/') &&
        !file.startsWith('src/clients/')) ||
      file.endsWith('.tsx'),
  );
test.each(sharedUi)('%s follows shared UI conventions', (path) => {
  expect(violations(readFileSync(path, 'utf8'))).toEqual([]);
});
test.each([
  ["<View style={{ color: '#fff' }} />", 'Literal colour or font'],
  ["<View style={{ backgroundColor: 'red' }} />", 'Literal colour or font'],
  ["<Text style={{ fontFamily: 'Arial' }} />", 'Literal colour or font'],
  ['<div />', 'DOM element'],
  ["import Button from '@mui/material'", 'Unapproved UI import'],
  [
    "import Pad from '../platform/signature-pad.web'",
    'Web implementation import',
  ],
  ['<Text>Bonjour</Text>', 'Uncatalogued JSX text'],
  ["<Text>{'Bonjour'}</Text>", 'Uncatalogued JSX expression'],
  ['<Pressable accessibilityLabel="Bonjour" />', 'Uncatalogued UI prop'],
])('rejects negative fixture %s', (source, reason) => {
  expect(violations(source)).toContain(reason);
});
