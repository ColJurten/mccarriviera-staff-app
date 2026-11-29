import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { flows } from '../src/navigation/routes';

// Tester addition (#39): the Mermaid diagram, not only the table, must match the routes.
const documentation = readFileSync('../docs/screens.md', 'utf8');
const mermaid = /```mermaid\n([\s\S]*?)```/.exec(documentation)?.[1] ?? '';
const table = [
  ...documentation.matchAll(/^\| `([^`]+)` \| `([^`]+)` \|/gm),
].map((row) => ({ url: row[1]!, file: row[2]! }));

test('the route table lists every URL route', () => {
  expect(table.map((row) => row.url)).toEqual(
    expect.arrayContaining([
      '/',
      '/vehicles',
      '/vehicles/:id',
      '/clients',
      '/clients/:id',
      '/contracts',
      '/contracts/:id',
      '/settings',
      '/sign-in',
      '/depart',
      '/depart/:step',
      '/retour',
      '/retour/:step',
    ]),
  );
});

test('every documented URL is a node of the Mermaid diagram', () => {
  expect(mermaid.length).toBeGreaterThan(0);
  for (const { url } of table) {
    const flow = /^\/(depart|retour)\/:step$/.exec(url)?.[1] as
      keyof typeof flows | undefined;
    if (flow) {
      for (let step = 2; step <= flows[flow].length; step++)
        expect(mermaid).toContain(`"/${flow}/${step} ·`);
    } else {
      expect(mermaid).toContain(`"${url} ·`);
    }
  }
  expect(mermaid).toContain('+not-found');
});
