import { parseArgs } from 'node:util';

// Read only the repeat count; Playwright still receives and validates every argument.
export function repeatEach(args) {
  const { values } = parseArgs({
    args,
    options: { 'repeat-each': { type: 'string' } },
    strict: false,
    allowPositionals: true,
  });
  const value = values['repeat-each'] ?? '1';
  const count = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(count))
    throw new Error('--repeat-each must be a positive safe integer');
  return count;
}
