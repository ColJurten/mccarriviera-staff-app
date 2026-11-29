import { expect, test } from 'vitest';
import { violations } from './ui-conventions';

// Tester addition (#39): a colour or font family written in a screen must fail
// whatever its spelling, including named colours passed as props (icons,
// spinners) and colours chosen by a condition.
test.each([
  '<Ionicons name="car-outline" color="white" />',
  "<ActivityIndicator color={'gold'} />",
  "const s = { t: { color: selected ? 'red' : 'blue' } };",
  "const s = { t: { fontFamily: wide ? 'Georgia' : 'Arial' } };",
])('rejects a literal colour or font in %s', (source) => {
  // Any rejection counts: the guard only has to fail on the screen.
  expect(violations(source)).not.toEqual([]);
});

test.each([
  '<Ionicons name="car-outline" color={theme.colors.accent} />',
  'const s = { t: { color: selected ? theme.colors.accent : theme.colors.muted } };',
  'const s = { t: { fontFamily: theme.fonts.title } };',
])('accepts theme tokens in %s', (source) => {
  expect(violations(source)).toEqual([]);
});
