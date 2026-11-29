import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { expect, test } from 'vitest';
import { violations } from './ui-conventions';

// Derive coverage from the installed SDK, independently of the guard's matcher.
// New native colour props must not silently bypass the theme convention.
const require = createRequire(import.meta.url);
const libraries = join(
  dirname(require.resolve('react-native/package.json')),
  'types_generated/Libraries',
);
function declarations(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? declarations(join(directory, entry.name))
      : entry.name.endsWith('.d.ts')
        ? [join(directory, entry.name)]
        : [],
  );
}
const properties = new Set<string>();
function hasColorType(node: ts.Node): boolean {
  // Inspect scalar/array types, not nested drawable descriptors or map keys.
  // The explicit trackColor fixtures separately cover object-valued colours.
  if (ts.isTypeLiteralNode(node)) return false;
  if (
    ts.isTypeReferenceNode(node) &&
    /^(?:ColorValue|ProcessedColorValue|ColorArrayValue|____ColorValue_Internal)$/.test(
      node.typeName.getText(),
    )
  )
    return true;
  return ts.forEachChild(node, hasColorType) ?? false;
}

for (const path of declarations(libraries)) {
  const file = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const visit = (node: ts.Node, inPropsOrStyle = false) => {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
      ts.forEachChild(node, (child) =>
        visit(child, /Props|Style/.test(node.name.text)),
      );
      return;
    }
    if (inPropsOrStyle && ts.isPropertySignature(node)) {
      if (
        node.type &&
        hasColorType(node.type) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
      )
        properties.add(node.name.text);
      return;
    }
    ts.forEachChild(node, (child) => visit(child, inPropsOrStyle));
  };
  visit(file);
}

test('the SDK inventory includes scalar, collection and platform colour props', () => {
  expect([...properties]).toEqual(
    expect.arrayContaining([
      'placeholderTextColor',
      'textDecorationColor',
      'thumbColor',
      'colors',
      'underlineColorAndroid',
      'ios_backgroundColor',
    ]),
  );
});

test.each([...properties].sort())(
  'checks native colour prop %s in objects and JSX',
  (property) => {
    for (const source of [
      `const style = { ${property}: 'white' };`,
      `<Control ${property}="white" />`,
    ]) {
      expect(violations(source)).toContain('Literal colour or font');
    }
    for (const source of [
      `const style = { ${property}: theme.colors.accent };`,
      `<Control ${property}={theme.colors.accent} />`,
    ]) {
      expect(violations(source)).toEqual([]);
    }
  },
);
