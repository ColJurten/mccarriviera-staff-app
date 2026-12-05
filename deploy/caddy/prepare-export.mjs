// Expo's SPA entry includes a CSS reset in a style tag. Externalize it so the
// served export needs neither inline styles nor a broader CSP. Fail closed if
// Expo starts emitting executable inline scripts; don't silently drop them.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const root = process.argv[2];
if (!root) throw new Error('Export directory required');
let html = await readFile(path.join(root, 'index.html'), 'utf8');
const styles = [];
html = html.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_, css) => {
  styles.push(css);
  return '';
});
for (const [, attributes, body] of html.matchAll(
  /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
)) {
  if (!/\bsrc\s*=/.test(attributes) && body.trim())
    throw new Error('Unexpected inline script in Expo export');
}
if (styles.length) {
  await writeFile(path.join(root, 'expo-reset.css'), styles.join('\n'));
  html = html.replace(
    '</head>',
    '<link rel="stylesheet" href="/expo-reset.css"></head>',
  );
}
await writeFile(path.join(root, 'index.html'), html);
