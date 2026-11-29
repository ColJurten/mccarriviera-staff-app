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

// Check the style diagnostic specifically, so the catalogue guard cannot mask
// a regression for a literal inside a braced JSX expression.
test.each([
  '<Ionicons name="car-outline" color="white" />',
  "<ActivityIndicator color={'gold'} />",
  "<Ionicons color={selected ? 'red' : theme.colors.accent} />",
  "<Text fontFamily={wide ? theme.fonts.title : 'Arial'} />",
  "const s = { color: candidate ?? 'white' };",
  "const s = { backgroundColor: candidate || 'black' };",
  "const s = { fontFamily: wide && 'Georgia' };",
  '<Text fontFamily={candidate ?? `Arial`} />',
  'const s = { color: `rgb(${red}, 0, 0)` };',
  "const s = { fontFamily: (wide ? 'Georgia' : theme.fonts.body) as string };",
])('reports the style literal in %s', (source) => {
  expect(violations(source)).toContain('Literal colour or font');
});

test.each([
  'const s = { color: candidate ?? theme.colors.accent };',
  'const s = { color: candidate || theme.colors.muted };',
  'const s = { color: selected && theme.colors.accent };',
  "const s = { fontFamily: theme.fonts['title'] };",
  "<Ionicons color={status === 'active' ? theme.colors.accent : theme.colors.muted} />",
  "const s = { color: status !== 'inactive' && theme.colors.accent };",
  'const s = { fontFamily: theme.fonts.title as "font-token" };',
  'const s = { fontFamily: `${theme.fonts.title}` };',
])('accepts token selection in %s', (source) => {
  expect(violations(source)).toEqual([]);
});

// Tester addition (#39, re-test after rework 1): every React Native colour prop
// counts, not only color/backgroundColor/border*Color/shadowColor/tintColor.
test.each([
  '<TextInput placeholderTextColor="grey" />',
  "const s = { textDecorationColor: 'red' };",
  "<Switch trackColor={{ true: 'green', false: 'grey' }} />",
  '<Switch thumbColor="white" />',
  "<RefreshControl colors={['red']} />",
])('reports the named colour in other colour props: %s', (source) => {
  expect(violations(source)).toContain('Literal colour or font');
});

test.each([
  '<TextInput placeholderTextColor={theme.colors.muted} />',
  '<Switch trackColor={{ true: theme.colors.accent, false: theme.colors.line }} />',
])('accepts tokens in other colour props: %s', (source) => {
  expect(violations(source)).toEqual([]);
});

// Platform suffixes and collection values follow the same rule.
test.each([
  '<TextInput underlineColorAndroid="grey" />',
  "const s = { ios_backgroundColor: 'white' };",
  '<RefreshControl colors={[theme.colors.accent, "red"]} />',
  'const palette = { disabledColours: ["grey", theme.colors.muted] };',
])('rejects other literal colour values in %s', (source) => {
  expect(violations(source)).toContain('Literal colour or font');
});

test.each([
  '<TextInput underlineColorAndroid={theme.colors.muted} />',
  '<RefreshControl colors={[theme.colors.accent, theme.colors.muted]} />',
  "const options = { colorScheme: 'dark', fontStyle: 'italic' };",
])('preserves token values and non-colour settings in %s', (source) => {
  expect(violations(source)).toEqual([]);
});

// Tester addition (#39, re-test after rework 2): common screen spellings.
test.each([
  "const s = StyleSheet.create({ title: { fontFamily: 'Arial', color: 'navy' } });",
  "<Text style={{ color: 'black' }} />",
  "<Text style={[styles.t, { backgroundColor: 'beige' }]} />",
  "const s = { 'borderBottomColor': 'silver' };",
  'const s = { fontFamily: `Helvetica` };',
  "const s = { color: theme.colors.ink ?? 'black' };",
  "const s = { color: theme.colors.ink || 'black' };",
  '<Ionicons name="car" color={(active ? \'gold\' : theme.colors.muted) as string} />',
])('rejects a literal colour or font written in a screen: %s', (source) => {
  expect(violations(source)).toContain('Literal colour or font');
});

test.each([
  'const s = StyleSheet.create({ title: { fontFamily: theme.fonts.title, color: theme.colors.ink } });',
  "<Text style={{ color: theme.colors[active ? 'ink' : 'muted'] }} />",
  "const s = { color: theme.colors[tone === 'danger' ? 'danger' : 'ink'] };",
])('accepts token-only colours and fonts: %s', (source) => {
  expect(violations(source)).toEqual([]);
});
