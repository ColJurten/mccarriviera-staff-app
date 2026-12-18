import { readFileSync } from 'node:fs';
import process from 'node:process';
import type { Page } from '@playwright/test';
import { expect } from './test';
import { fillSecret, pace, totp } from './auth-fixtures';

export const vehicleId = '00000000-0000-4000-9000-000000000100';
export const noReferenceId = '00000000-0000-4000-9000-000000000101';
export const rentedId = '00000000-0000-4000-9000-000000000102';
export const archivedId = '00000000-0000-4000-9000-000000000103';
export const vehicle = {
  id: vehicleId,
  plate: 'AB-123-CD',
  makeModel: 'Évasion synthétique',
  colour: 'Bleu',
  fuelType: 'unleaded_95',
  currentKm: 12000,
  currentFuel: 6,
  status: 'available',
  notes: 'Véhicule fictif de démonstration.',
  createdAt: '2026-01-01T10:00:00.000Z',
  createdBy: '00000000-0000-4000-8000-000000000001',
} as const;
export const detail = {
  ...vehicle,
  currentReference: {
    id: '00000000-0000-4000-9000-000000000200',
    takenAt: '2026-01-01T10:00:00.000Z',
    author: { id: vehicle.createdBy, displayName: 'Synthetic seed fixture' },
  },
  openDamages: [],
  repairedDamages: [],
  activeContract: null,
  contractHistory: [],
  maintenanceHistory: [],
};
export const fleet = {
  items: [
    {
      id: vehicleId,
      plate: vehicle.plate,
      makeModel: vehicle.makeModel,
      currentKm: 12000,
      status: 'available',
      hasReferenceSet: true,
      renterName: null,
      plannedReturn: null,
    },
    {
      id: noReferenceId,
      plate: 'MN-456-OP',
      makeModel: 'Berline synthétique',
      currentKm: 8500,
      status: 'maintenance',
      hasReferenceSet: false,
      renterName: null,
      plannedReturn: null,
    },
  ],
  total: 2,
  page: 1,
  pageSize: 25,
};
export async function mockFleet(page: Page) {
  await page.route('**/api/vehicles?*', (route) =>
    route.fulfill({ json: fleet }),
  );
  await page.route(`**/api/vehicles/${vehicleId}`, (route) =>
    route.fulfill({ json: detail }),
  );
}
export async function fleetSignIn(page: Page, layout: string) {
  if (!['phone', 'laptop'].includes(layout))
    throw new Error('Unknown test layout');
  await page.goto('/sign-in');
  await pace(page);
  await page
    .getByLabel('E-mail', { exact: true })
    .fill(`stack-fleet-${layout}@example.invalid`);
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

export async function expandCriteria(page: Page) {
  await expect(
    page.getByLabel('Rechercher par immatriculation ou modèle', {
      exact: true,
    }),
  ).toBeVisible();
  const toggle = page.getByRole('button', { name: /^Filtres et tri/ });
  if (
    (await toggle.count()) &&
    (await toggle.getAttribute('aria-expanded')) === 'false'
  )
    await toggle.click();
  await expect(
    page.getByRole('button', { name: 'Tous', exact: true }),
  ).toBeVisible();
}
