import { readFileSync } from 'node:fs';
import process from 'node:process';
import type { Page } from '@playwright/test';
import { expect } from './test';
import { fillSecret, pace, totp } from './auth-fixtures';
export async function clientSignIn(
  page: Page,
  layout: string,
  repeatEachIndex = 0,
) {
  if (!['phone', 'laptop'].includes(layout))
    throw new Error('Unknown test layout');
  await page.goto('/sign-in');
  await pace(page);
  await page
    .getByLabel('E-mail', { exact: true })
    .fill(
      `stack-clients-${layout}${repeatEachIndex ? '-r' + repeatEachIndex : ''}@example.invalid`,
    );
  await fillSecret(
    page,
    'Mot de passe',
    readFileSync(process.env.STACK_PASSWORD_FILE!, 'utf8'),
  );
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(page.getByTestId('auth-key')).toBeVisible();
  const key = (await page.getByTestId('auth-key').textContent())!;
  await pace(page);
  await fillSecret(page, 'Code de l’authentificateur', totp(key));
  await page
    .getByRole('button', { name: 'Vérifier le code', exact: true })
    .click();
  await page
    .getByRole('button', {
      name: 'J’ai conservé mes codes de secours',
      exact: true,
    })
    .click();
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toBeVisible();
}

export const clientId = '00000000-0000-4000-9000-000000000301';
const summary = {
  id: clientId,
  lastName: 'Aérolune',
  firstName: 'Éloïse',
  birthDate: '1990-01-01',
  city: 'Lunaville',
};
export const list = { items: [summary], total: 1, page: 1, pageSize: 25 };
export const record = {
  ...summary,
  createdBy: '00000000-0000-4000-8000-000000000001',
  createdAt: '2026-01-01T10:00:00.000Z',
  title: null,
  email: null,
  phone: null,
  street: null,
  line2: null,
  postcode: null,
  stateRegion: null,
  country: null,
  localAddress: null,
  localPhone: null,
  birthPlaceOrCountry: null,
  licenceNumber: null,
  licenceIssuedOn: null,
  licenceExpiresOn: null,
  idDocType: null,
  idDocNumber: null,
  idDocCountry: null,
  idDocIssuedOn: null,
  idDocExpiresOn: null,
  missingDepartFields: ['street', 'postcode', 'licenceNumber', 'idDocNumber'],
  documents: [],
  rentalHistory: [],
};
export async function mockClients(page: Page) {
  await page.route('**/api/clients?*', (route) =>
    route.fulfill({ json: list }),
  );
  await page.route('**/api/clients/' + clientId, (route) =>
    route.fulfill({ json: record }),
  );
}
export const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
export const field = (page: Page, name: string) =>
  page.getByLabel(name, { exact: true }).filter({ visible: true });
