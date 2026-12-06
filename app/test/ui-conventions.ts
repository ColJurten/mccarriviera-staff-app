import ts from 'typescript';

// Includes collections (colors/trackColor) and native props such as
// underlineColorAndroid, rather than maintaining a list of individual props.
const colorProperty = /^(?:\w*colou?rs?(?:Android|IOS)?|fontFamily)$/i;
const uiProps = /^(?:accessibilityLabel|placeholder|title|description|text)$/;

function hasStyleLiteral(node: ts.Node): boolean {
  if (ts.isStringLiteralLike(node)) return true;
  if (ts.isConditionalExpression(node))
    return hasStyleLiteral(node.whenTrue) || hasStyleLiteral(node.whenFalse);
  // Token keys and conditions select values; they are not colours or fonts.
  if (ts.isElementAccessExpression(node))
    return hasStyleLiteral(node.expression);
  if (ts.isPropertyAssignment(node)) return hasStyleLiteral(node.initializer);
  if (
    ts.isBinaryExpression(node) &&
    [
      ts.SyntaxKind.EqualsEqualsToken,
      ts.SyntaxKind.EqualsEqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsToken,
      ts.SyntaxKind.ExclamationEqualsEqualsToken,
    ].includes(node.operatorToken.kind)
  )
    return false;
  if (
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isSatisfiesExpression(node)
  )
    return hasStyleLiteral(node.expression);
  if (ts.isTemplateExpression(node))
    return (
      node.head.text.length > 0 ||
      node.templateSpans.some(
        (span) =>
          span.literal.text.length > 0 || hasStyleLiteral(span.expression),
      )
    );
  return ts.forEachChild(node, hasStyleLiteral) ?? false;
}

export function violations(source: string): string[] {
  const file = ts.createSourceFile(
    'screen.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const errors: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (/^[a-z]/.test(node.tagName.getText(file))) errors.push('DOM element');
    }
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      !node.importClause?.isTypeOnly
    ) {
      const name = node.moduleSpecifier.text;
      if (
        !name.startsWith('.') &&
        ![
          'react',
          'react-native',
          'expo-router',
          'expo-font',
          'expo-status-bar',
          'react-native-safe-area-context',
          '@tanstack/react-query',
        ].includes(name) &&
        !name.startsWith('@expo/vector-icons/')
      )
        errors.push('Unapproved UI import');
      if (/\.web(?:$|\.)/.test(name)) errors.push('Web implementation import');
    }
    if (
      ts.isPropertyAssignment(node) &&
      colorProperty.test(node.name.getText(file).replace(/['"]/g, '')) &&
      hasStyleLiteral(node.initializer)
    )
      errors.push('Literal colour or font');
    if (
      ts.isJsxAttribute(node) &&
      colorProperty.test(node.name.getText(file)) &&
      node.initializer &&
      hasStyleLiteral(node.initializer)
    )
      errors.push('Literal colour or font');
    if (
      ts.isStringLiteralLike(node) &&
      /^(?:#[\da-f]{3,8}|rgba?\(|hsla?\()/i.test(node.text)
    )
      errors.push('Literal colour');
    if (ts.isJsxText(node) && /[\p{L}]/u.test(node.text))
      errors.push('Uncatalogued JSX text');
    if (
      ts.isJsxExpression(node) &&
      node.expression &&
      ts.isStringLiteralLike(node.expression) &&
      /[\p{L}]/u.test(node.expression.text)
    )
      errors.push('Uncatalogued JSX expression');
    if (
      ts.isJsxAttribute(node) &&
      uiProps.test(node.name.getText(file)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer) &&
      (!['Label', 'Title', 'Action', 'StubScreen'].includes(
        node.parent.parent.tagName.getText(file),
      ) ||
        !/^[a-zA-Z]+\.[a-zA-Z]+$/.test(node.initializer.text))
    )
      errors.push('Uncatalogued UI prop');
    ts.forEachChild(node, visit);
  };
  visit(file);
  return errors;
}
