// Regression coverage for ticket #59 review findings. Synthetic data only.
import type { Page, Route } from '@playwright/test';
import { test, expect } from './test';
import {
  emptyStorage,
  mockSession,
  storageState,
  watchStorage,
} from './auth-fixtures';
import { fleet, mockFleet, vehicleId } from './vehicle-fixtures';

async function width(page: Page, value: number) {
  await page.setViewportSize({ width: value, height: 1000 });
  await expect(
    page.getByTestId(value < 800 ? 'tab-bar' : 'sidebar'),
  ).toBeVisible();
}

test('add and edit keep unsaved fields and their DOM nodes across the shell breakpoint', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  await watchStorage(page);
  for (const route of ['/vehicles/new', `/vehicles/${vehicleId}/edit`]) {
    await page.setViewportSize({ width: 390, height: 1000 });
    await page.goto(route);
    const values = [
      ['Immatriculation', 'XY-999-ZZ'],
      ['Marque et modèle', 'Coupé synthétique modifié'],
      ['Couleur', 'Rouge'],
      ['Kilométrage actuel', '31415'],
      ['Niveau de carburant (0 à 8)', '2'],
      ['Notes', 'Notes fictives non enregistrées.'],
    ] as const;
    if (route.endsWith('/new')) {
      await expect(
        page.getByLabel('Niveau de carburant (0 à 8)', { exact: true }),
      ).toHaveValue('');
      await expect(
        page.getByRole('button', { name: 'Sans plomb 95', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
    }
    for (const [label, value] of values)
      await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByRole('button', { name: 'Diesel', exact: true }).click();
    const plate = page.getByLabel('Immatriculation', { exact: true });
    await plate.evaluate((element) =>
      element.setAttribute('data-resize-probe', 'same-field'),
    );
    for (const target of [900, 799, 800, 390]) {
      await width(page, target);
      await expect(plate).toHaveAttribute('data-resize-probe', 'same-field');
      for (const [label, value] of values)
        await expect(page.getByLabel(label, { exact: true })).toHaveValue(
          value,
        );
      await expect(
        page.getByRole('button', { name: 'Diesel', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(
        page.getByRole('button', { name: 'Sans plomb 95', exact: true }),
      ).toHaveAttribute('aria-pressed', 'false');
    }
  }
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('Home page and expanded repaired damages stay open across the breakpoint', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  await page.route('**/api/vehicles?*', (route) =>
    route.fulfill({
      json: {
        ...fleet,
        total: 26,
        page: Number(new URL(route.request().url()).searchParams.get('page')),
      },
    }),
  );
  await page.setViewportSize({ width: 390, height: 1000 });
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'Ajouter', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  await expect(page.getByText('Page 2 sur 2', { exact: true })).toBeVisible();
  for (const target of [900, 390]) {
    await width(page, target);
    await expect(page.getByText('Page 2 sur 2', { exact: true })).toBeVisible();
  }
  await page.getByTestId(`vehicle-row-${vehicleId}`).click();
  const pane = page.getByTestId('vehicle-detail');
  const repaired = pane.getByRole('button', {
    name: 'Dommages réparés',
    exact: true,
  });
  await repaired.click();
  for (const target of [900, 390]) {
    await width(page, target);
    await expect(
      pane.getByText('Aucun dommage réparé.', { exact: true }),
    ).toBeVisible();
    await expect(repaired).toHaveAttribute('aria-pressed', 'true');
  }
});

test('search, sort, filter and paging keep previous rows while loading and expose the selected buttons', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  await watchStorage(page);
  let pending: Route | undefined;
  let hold = false;
  await page.route('**/api/vehicles?*', (route) => {
    if (hold) {
      pending = route;
      return;
    }
    return route.fulfill({ json: { ...fleet, total: 26 } });
  });
  await page.goto('/vehicles');
  const list = page.getByTestId('fleet-list');
  await expect(list.getByTestId(`vehicle-row-${vehicleId}`)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Tous', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'En cours en premier', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  hold = true;
  const changes = [
    () =>
      page
        .getByLabel('Rechercher par immatriculation ou modèle', { exact: true })
        .fill('ab 123 cd'),
    () => page.getByRole('button', { name: 'Modèle', exact: true }).click(),
    () => page.getByRole('button', { name: 'Disponible', exact: true }).click(),
    () => page.getByRole('button', { name: 'Continuer', exact: true }).click(),
  ];
  for (const [index, change] of changes.entries()) {
    pending = undefined;
    await change();
    await expect.poll(() => !!pending).toBe(true);
    await expect(list.getByTestId(`vehicle-row-${vehicleId}`)).toBeVisible();
    await expect(page.getByText('Chargement…', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Continuer', exact: true }),
    ).toBeDisabled();
    if (index >= 1)
      await expect(
        page.getByRole('button', { name: 'Modèle', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
    if (index >= 2)
      await expect(
        page.getByRole('button', { name: 'Disponible', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
    const currentPage = Number(
      new URL(pending!.request().url()).searchParams.get('page'),
    );
    await pending!.fulfill({
      json: { ...fleet, total: 26, page: currentPage },
    });
    await expect(page.getByText('Chargement…', { exact: true })).toHaveCount(0);
  }
  await expect(page.getByText('Page 2 sur 2', { exact: true })).toBeVisible();
  expect(await storageState(page)).toEqual(emptyStorage);
});
