import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import type { Page } from '@playwright/test';
export const ended = 'Session terminée. Reconnectez-vous.';
export const invalid =
  'Connexion refusée. Vérifiez vos identifiants et recommencez.';
export const flowExpired =
  'La connexion a expiré. Saisissez à nouveau votre mot de passe.';
export const replaceEnrollment =
  'Avant de scanner le nouveau QR code, supprimez l’ancienne entrée McCar Riviera de votre application d’authentification.';
export function account(layout: string, purpose: 'main' | 'expiry' = 'main') {
  if (!['phone', 'laptop'].includes(layout))
    throw new Error('Unknown test layout');
  return {
    email: `stack-${purpose === 'expiry' ? 'expiry-' : ''}${layout}@example.invalid`,
    password: readFileSync(process.env.STACK_PASSWORD_FILE!, 'utf8'),
  };
}
// Only the disposable harness exposes a container. No API test endpoint or runtime policy change.
export function changeServerSession(
  layout: string,
  action: 'revoke' | 'idle' | 'absolute' | 'flow',
  purpose: 'main' | 'expiry' = 'main',
) {
  const { email } = account(layout, purpose);
  const container = process.env.STACK_POSTGRES_CONTAINER;
  if (
    process.env.DB_DISPOSABLE !== '1' ||
    !container?.match(/^mcr-stack-[a-f0-9]+-postgres-1$/)
  )
    throw new Error('Disposable browser stack required');
  const mutation =
    action === 'flow'
      ? "UPDATE auth_flows SET expires_at = clock_timestamp() - interval '1 second'"
      : action === 'revoke'
        ? 'DELETE FROM auth_sessions'
        : action === 'idle'
          ? "UPDATE auth_sessions SET expires_at = clock_timestamp() - interval '1 second'"
          : "UPDATE auth_sessions SET authenticated_at = clock_timestamp() - interval '12 hours'";
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'postgres',
      '-d',
      'mcr',
      '-v',
      'ON_ERROR_STOP=1',
      '-q',
    ],
    {
      input: `${mutation} WHERE user_id = (SELECT id FROM auth_users WHERE email = '${email}');`,
      timeout: 10_000,
      stdio: ['pipe', 'ignore', 'pipe'],
    },
  );
}
// Independent RFC 6238 test client; never print the key or resulting code.
export function totp(secret: string) {
  let bits = '';
  for (const character of secret)
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
      .indexOf(character)
      .toString(2)
      .padStart(5, '0');
  const key = Buffer.from(
    bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)),
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  return (
    (digest.readUInt32BE(digest[digest.length - 1]! & 15) & 0x7fffffff) %
    1_000_000
  )
    .toString()
    .padStart(6, '0');
}
// Shared IP limits stay intact: space successive auth actions across their 10s window.
export async function pace(page: Page) {
  await page.waitForTimeout(3600);
}
// Avoid credential values in Playwright action call logs on a timeout.
export async function fillSecret(page: Page, label: string, value: string) {
  await page.getByLabel(label, { exact: true }).evaluate((element, secret) => {
    const input = element as HTMLInputElement;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(input, secret);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}
export async function passwordStep(
  page: Page,
  layout: string,
  purpose: 'main' | 'expiry' = 'main',
) {
  await pace(page);
  const credentials = account(layout, purpose);
  await page.getByLabel('E-mail', { exact: true }).fill(credentials.email);
  await fillSecret(page, 'Mot de passe', credentials.password);
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
}
export async function mockSession(page: Page) {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: {
        staffId: '123e4567-e89b-42d3-a456-426614174000',
        displayName: 'Agent fictif',
        mode: 'web',
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      },
    }),
  );
  await page.route('**/api/auth/sign-out', (route) =>
    route.fulfill({ json: { success: true } }),
  );
}
export async function watchStorage(page: Page) {
  await page.addInitScript(() => {
    const writes: string[] = [];
    Object.assign(window, { storageWrites: writes });
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (...args) {
      writes.push('storage');
      return set.apply(this, args);
    };
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = function (...args) {
      writes.push('indexedDB');
      return open(...args);
    };
    const cache = caches.open.bind(caches);
    caches.open = function (...args) {
      writes.push('cache');
      return cache(...args);
    };
  });
}
export async function storageState(page: Page) {
  return page.evaluate(async () => ({
    writes: (window as unknown as { storageWrites: string[] }).storageWrites,
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
    caches: (await caches.keys()).length,
    workers: (await navigator.serviceWorker.getRegistrations()).length,
  }));
}
export const emptyStorage = {
  writes: [],
  local: 0,
  session: 0,
  databases: 0,
  caches: 0,
  workers: 0,
};
