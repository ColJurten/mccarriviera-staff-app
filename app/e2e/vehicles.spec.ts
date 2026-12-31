import process from 'node:process';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './test';
import {
  emptyStorage,
  mockSession,
  storageState,
  watchStorage,
} from './auth-fixtures';
import {
  expandCriteria,
  archivedId,
  detail,
  fleet,
  fleetSignIn,
  mockFleet,
  noReferenceId,
  rentedId,
  vehicleId,
  vehicle,
} from './vehicle-fixtures';

const searchLabel = 'Rechercher par immatriculation ou modèle';
async function criteria(
  page: Page,
  work: () => Promise<unknown>,
  params: Record<string, string>,
) {
  return test.step(`List criteria ${JSON.stringify(params)}`, async () => {
    const result = page.waitForResponse(
      (response) => {
        const url = new URL(response.url());
        return (
          url.pathname === '/api/vehicles' &&
          Object.entries(params).every(
            ([key, value]) => url.searchParams.get(key) === value,
          )
        );
      },
      { timeout: 10_000 },
    );
    const [response] = await Promise.all([result, work()]);
    expect(response.status()).toBe(200);
    const data = await response.json();
    if (data.items.length)
      await expect(
        page
          .getByTestId('fleet-list')
          .locator('[data-testid^="vehicle-row-"]')
          .first(),
      ).toHaveAttribute('data-testid', `vehicle-row-${data.items[0].id}`);
    return data;
  });
}
async function fillVehicle(page: Page, plate: string) {
  await page.getByLabel('Immatriculation', { exact: true }).fill(plate);
  await page
    .getByLabel('Marque et modèle', { exact: true })
    .fill('Coupé synthétique');
  await page.getByLabel('Couleur', { exact: true }).fill('Or');
  await page.getByLabel('Kilométrage actuel', { exact: true }).fill('2345');
  await page
    .getByLabel('Niveau de carburant (0 à 8)', { exact: true })
    .fill('3');
  await page.getByLabel('Notes', { exact: true }).fill('Notes fictives.');
}

test('real fleet API: home, search, every filter/sort, paging, add, duplicate, edit, archive and restore', async ({
  page,
  context,
}, info) => {
  test.setTimeout(150_000);
  await watchStorage(page);
  const photoDownloads: string[] = [];
  page.on('request', (request) => {
    if (/\/api\/files|\/download/.test(request.url()))
      photoDownloads.push(request.url());
  });
  await fleetSignIn(page, info.project.name);
  const home = page.getByTestId('fleet-list');
  await expect(home.getByTestId(`vehicle-row-${vehicleId}`)).toBeVisible();
  await expect(home.getByTestId(`vehicle-row-${archivedId}`)).toHaveCount(0);
  for (const id of [vehicleId, noReferenceId]) {
    const row = home.getByTestId(`vehicle-row-${id}`);
    await expect(row.getByTestId('vehicle-thumbnail')).toBeVisible();
    expect(
      await row.getByTestId('vehicle-thumbnail').boundingBox(),
    ).toMatchObject({ width: 72, height: 52 });
    await expect(row.getByText('Photos de référence manquantes')).toHaveCount(
      id === vehicleId ? 0 : 1,
    );
  }
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  if (process.env.CEZ_ARTIFACTS_DIR)
    await page.screenshot({
      path: join(
        process.env.CEZ_ARTIFACTS_DIR,
        `fleet-home-${info.project.name}.png`,
      ),
    });
  if (info.project.name === 'laptop')
    await expect(home.getByText('Retour prévu', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Nouveau client', exact: true }),
  ).toBeEnabled();
  await page
    .getByRole('button', { name: 'Nouveau véhicule', exact: true })
    .click();
  await expect(page).toHaveURL(/vehicles\/new$/);
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(page).toHaveURL(/\/vehicles$/);
  await expect(page.getByTestId('fleet-list')).toBeVisible();
  for (const spelling of ['AB-123-CD', 'ab 123 cd', 'ÉVASION', 'evasion']) {
    const result = await criteria(
      page,
      () => page.getByLabel(searchLabel).fill(spelling),
      { search: spelling, page: '1' },
    );
    expect(result.items.map((row: { id: string }) => row.id)).toEqual([
      vehicleId,
    ]);
    await expect(page.getByTestId(`vehicle-row-${vehicleId}`)).toBeVisible();
  }
  await criteria(page, () => page.getByLabel(searchLabel).fill(''), {
    search: '',
  });
  await expandCriteria(page);
  for (const [label, status, expected] of [
    ['Disponible', 'available', vehicleId],
    ['En cours', 'rented', rentedId],
    ['Maintenance', 'maintenance', noReferenceId],
    ['Archivé', 'archived', archivedId],
    ['Tous', 'all', vehicleId],
  ]) {
    const result = await criteria(
      page,
      () => page.getByRole('button', { name: label!, exact: true }).click(),
      { status: status!, page: '1' },
    );
    expect(
      result.items.some((row: { id: string }) => row.id === expected),
    ).toBe(true);
    expect(
      result.items.every((row: { status: string }) =>
        status === 'all' ? row.status !== 'archived' : row.status === status,
      ),
    ).toBe(true);
  }
  for (const [id, status] of [
    [vehicleId, 'available'],
    [rentedId, 'rented'],
    [noReferenceId, 'maintenance'],
    [archivedId, 'archived'],
  ] as const) {
    await page.goto(`/vehicles/${id}`);
    const actions = page.getByTestId('vehicle-detail');
    await expect(
      actions.getByRole('button', { name: 'Modifier', exact: true }),
    ).toHaveCount(status === 'archived' ? 0 : 1);
    await expect(
      actions.getByRole('button', { name: 'Archiver', exact: true }),
    ).toHaveCount(status === 'available' || status === 'maintenance' ? 1 : 0);
    await expect(
      actions.getByRole('button', { name: 'Restaurer', exact: true }),
    ).toHaveCount(status === 'archived' ? 1 : 0);
    for (const label of [
      'Départ',
      'Retour',
      'Prolonger / modifier',
      'Mettre en maintenance',
      'Terminer la maintenance',
    ])
      await expect(
        actions.getByRole('button', { name: label, exact: true }),
      ).toHaveCount(0);
  }
  await page
    .getByTestId('vehicle-detail')
    .getByRole('link', { name: 'Revenir à la liste', exact: true })
    .click();
  await expect(page).toHaveURL(/\/vehicles$/);
  await expect(page.getByTestId('fleet-list')).toBeVisible();
  await expandCriteria(page);
  for (const [label, sort] of [
    ['Immatriculation', 'plate'],
    ['Modèle', 'model'],
    ['Statut', 'status'],
    ['Retour prévu', 'plannedReturn'],
  ]) {
    await criteria(
      page,
      () => page.getByRole('button', { name: label!, exact: true }).click(),
      { sort: sort!, direction: 'asc' },
    );
    await criteria(
      page,
      () =>
        page
          .getByRole('button', { name: 'Ordre croissant', exact: true })
          .click(),
      { sort: sort!, direction: 'desc' },
    );
    await criteria(
      page,
      () =>
        page
          .getByRole('button', { name: 'Ordre décroissant', exact: true })
          .click(),
      { sort: sort!, direction: 'asc' },
    );
  }
  await criteria(
    page,
    () =>
      page
        .getByRole('button', { name: 'En cours en premier', exact: true })
        .click(),
    { sort: 'default' },
  );
  await criteria(
    page,
    () =>
      page.getByRole('button', { name: 'Page suivante', exact: true }).click(),
    { page: '2' },
  );
  await expect(page.getByText('Page 2 sur 2', { exact: true })).toBeVisible();
  await criteria(page, () => page.getByLabel(searchLabel).fill('ab 123 cd'), {
    page: '1',
    search: 'ab 123 cd',
  });
  await page.getByTestId(`vehicle-row-${vehicleId}`).click();
  const pane = page.getByTestId('vehicle-detail');
  await expect(pane.getByText('Sans plomb 95', { exact: true })).toBeVisible();
  await expect(pane.getByText('Photos de référence manquantes')).toHaveCount(0);
  for (const text of [
    'Dommages ouverts',
    'Dommages réparés',
    'Pièces jointes',
    'Contrat en cours',
    'Historique',
  ])
    await expect(pane.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByLabel(searchLabel)).toHaveCount(
    info.project.name === 'laptop' ? 1 : 0,
  );
  await pane
    .getByRole('link', { name: 'Revenir à la liste', exact: true })
    .click();
  await expect(page).toHaveURL(/\/vehicles$/);
  await expect(page.getByTestId('fleet-list')).toBeVisible();
  await expect(page.getByLabel(searchLabel)).toHaveValue('ab 123 cd');
  await page
    .getByRole('button', { name: 'Nouveau véhicule', exact: true })
    .click();
  await expect(page).toHaveURL(/\/vehicles\/new$/);
  await fillVehicle(page, 'ab 123 cd');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(
    page.getByText('Cette immatriculation existe déjà.', { exact: true }),
  ).toBeVisible();
  const typed = `web ${info.project.name} 59`;
  await page.getByLabel('Immatriculation', { exact: true }).fill(typed);
  const creation = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/vehicles',
  );
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  expect((await creation).postDataJSON().plate).toBe(typed);
  await expect(page).toHaveURL(/vehicles\/[a-f0-9-]{36}$/);
  const createdId = page.url().split('/').at(-1)!;
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await expect(
    pane.getByText(typed.toUpperCase(), { exact: true }),
  ).toBeVisible();
  await page.getByTestId('shell-scroll').evaluate((element) => {
    element.scrollTop = 0;
  });
  if (process.env.CEZ_ARTIFACTS_DIR)
    await page.screenshot({
      path: join(
        process.env.CEZ_ARTIFACTS_DIR,
        `fleet-detail-${info.project.name}.png`,
      ),
    });
  await pane.getByRole('button', { name: 'Modifier', exact: true }).click();
  await expect(
    page.getByLabel('Marque et modèle', { exact: true }),
  ).toHaveValue('Coupé synthétique');
  await expect(
    page.getByLabel('Kilométrage actuel', { exact: true }),
  ).toHaveAttribute('inputmode', 'numeric');
  await page.getByLabel('Immatriculation', { exact: true }).fill('AB 123 CD');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(
    page.getByText('Cette immatriculation existe déjà.', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Immatriculation', { exact: true }).fill(typed);
  await page
    .getByLabel('Marque et modèle', { exact: true })
    .fill('Coupé modifié synthétique');
  await page.getByRole('button', { name: 'Diesel', exact: true }).click();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(pane.getByText('Diesel', { exact: true })).toBeVisible();
  for (const action of ['Archiver', 'Restaurer']) {
    await pane.getByRole('button', { name: action, exact: true }).click();
    await expect(
      page.getByRole('dialog', {
        name: `${action} ce véhicule ?`,
        exact: true,
      }),
    ).toBeVisible();
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(
        () => !!document.activeElement?.closest('[role="dialog"]'),
      ),
    ).toBe(true);
    await page.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(
      pane.getByRole('button', { name: action, exact: true }),
    ).toBeVisible();
    await pane.getByRole('button', { name: action, exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: action, exact: true })
      .click();
    await expect(
      pane.getByText(action === 'Archiver' ? 'Archivé' : 'Disponible', {
        exact: true,
      }),
    ).toBeVisible();
  }
  const persisted = await context.request.get(`/api/vehicles/${createdId}`);
  expect(await persisted.json()).toMatchObject({
    makeModel: 'Coupé modifié synthétique',
    fuelType: 'diesel',
    status: 'available',
    currentKm: 2345,
    currentFuel: 3,
  });
  expect(photoDownloads).toEqual([]);
  expect(await storageState(page)).toEqual(emptyStorage);
  await page.getByRole('link', { name: 'Paramètres', exact: true }).click();
  await page
    .getByRole('button', { name: 'Se déconnecter', exact: true })
    .click();
  await expect(page).toHaveURL(/sign-in/);
  await expect(
    page.getByText('Coupé modifié synthétique', { exact: true }),
  ).toHaveCount(0);
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('rented edit omits read-only values, transition conflict refreshes and offline disables writes', async ({
  page,
  context,
}) => {
  await mockSession(page);
  await mockFleet(page);
  await watchStorage(page);
  let rented = true;
  let reads = 0;
  await page.route(`**/api/vehicles/${vehicleId}`, async (route) => {
    if (route.request().method() === 'PATCH') {
      const input = route.request().postDataJSON();
      expect(input).not.toHaveProperty('currentKm');
      expect(input).not.toHaveProperty('currentFuel');
      return route.fulfill({
        json: {
          ...detail,
          status: 'rented',
          ...input,
          currentReference: undefined,
          openDamages: undefined,
          repairedDamages: undefined,
          activeContract: undefined,
          contractHistory: undefined,
          maintenanceHistory: undefined,
        },
      });
    }
    reads++;
    await route.fulfill({
      json: {
        ...detail,
        status: rented ? 'rented' : 'available',
        currentReference: null,
      },
    });
  });
  await page.goto(`/vehicles/${vehicleId}`);
  const pane = page.getByTestId('vehicle-detail');
  await expect(pane.getByText('Photos de référence manquantes')).toBeVisible();
  await expect(
    pane.getByRole('button', { name: 'Archiver', exact: true }),
  ).toHaveCount(0);
  await pane.getByRole('button', { name: 'Modifier', exact: true }).click();
  for (const label of ['Kilométrage actuel', 'Niveau de carburant (0 à 8)'])
    await expect(page.getByLabel(label, { exact: true })).not.toBeEditable();
  await page
    .getByLabel('Notes', { exact: true })
    .fill('Note pendant la location.');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/vehicles/${vehicleId}$`));
  rented = false;
  await pane.getByRole('button', { name: 'Actualiser', exact: true }).click();
  await expect(
    pane.getByRole('button', { name: 'Archiver', exact: true }),
  ).toBeVisible();
  await page.route(`**/api/vehicles/${vehicleId}/archive`, async (route) => {
    rented = true;
    await route.fulfill({
      status: 409,
      json: { error: 'vehicle_status_conflict' },
    });
  });
  await pane.getByRole('button', { name: 'Archiver', exact: true }).click();
  const before = reads;
  await context.setOffline(true);
  await expect(
    page
      .getByRole('dialog')
      .getByText(
        'Une connexion est nécessaire. Les modifications sont désactivées.',
        { exact: true },
      ),
  ).toBeVisible();
  await expect(
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'Archiver', exact: true }),
  ).toBeDisabled();
  await context.setOffline(false);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Archiver', exact: true })
    .click();
  await expect(pane.getByText(/Le statut du véhicule a changé/)).toBeVisible();
  await expect(pane.getByText('En cours', { exact: true })).toBeVisible();
  expect(reads).toBeGreaterThan(before);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await context.setOffline(true);
  await expect(
    page.getByText(
      'Une connexion est nécessaire. Les modifications sont désactivées.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    pane.getByRole('button', { name: 'Modifier', exact: true }),
  ).toBeDisabled();
  await context.setOffline(false);
  await expect(
    pane.getByRole('button', { name: 'Modifier', exact: true }),
  ).toBeEnabled();
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('foreground, reconnect, explicit refresh, touch refresh and 401 clear fleet/forms', async ({
  page,
  context,
}, info) => {
  await mockSession(page);
  await mockFleet(page);
  await watchStorage(page);
  let reads = 0;
  await page.route('**/api/vehicles?*', (route) => {
    reads++;
    return route.fulfill({ json: fleet });
  });
  await page.goto('/');
  await expect(page.getByTestId(`vehicle-row-${vehicleId}`)).toBeVisible();
  let count = reads;
  await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
  await expect.poll(() => reads).toBeGreaterThan(count);
  count = reads;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => reads).toBeGreaterThan(count);
  count = reads;
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  await expect.poll(() => reads).toBeGreaterThan(count);
  count = reads;
  await context.setOffline(true);
  await context.setOffline(false);
  await expect.poll(() => reads).toBeGreaterThan(count);
  if (info.project.name === 'phone') {
    count = reads;
    await page.getByTestId('shell-scroll').evaluate((element) => {
      element.scrollTop = 0;
      const touch = (y: number) =>
        new Touch({ identifier: 1, target: element, clientY: y });
      element.dispatchEvent(
        new TouchEvent('touchstart', { touches: [touch(50)], bubbles: true }),
      );
      element.dispatchEvent(
        new TouchEvent('touchmove', { touches: [touch(160)], bubbles: true }),
      );
      element.dispatchEvent(
        new TouchEvent('touchend', { touches: [], bubbles: true }),
      );
    });
    await expect.poll(() => reads).toBeGreaterThan(count);
  }
  await page.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await page
    .getByRole('button', { name: 'Nouveau véhicule', exact: true })
    .click();
  await fillVehicle(page, 'PRIVATE-SYNTHETIC');
  await context.setOffline(true);
  await expect(
    page.getByRole('button', { name: 'Enregistrer', exact: true }),
  ).toBeDisabled();
  await context.setOffline(false);
  await expect(
    page.getByRole('button', { name: 'Enregistrer', exact: true }),
  ).toBeEnabled();
  await page.route('**/api/vehicles', (route) =>
    route.fulfill({ status: 401, json: { error: 'unauthorized' } }),
  );
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page).toHaveURL(/sign-in/);
  await expect(page.locator('input[value="PRIVATE-SYNTHETIC"]')).toHaveCount(0);
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('a detail 401 clears cached fleet and ignores a late list response', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  await watchStorage(page);
  await page.goto('/');
  await expect(page.getByTestId(`vehicle-row-${vehicleId}`)).toBeVisible();
  let release!: () => Promise<void>;
  await page.route('**/api/vehicles?*', (route) => {
    release = async () => {
      await route.fulfill({ json: fleet }).catch(() => {});
    };
  });
  await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
  await expect.poll(() => !!release).toBe(true);
  await page.route(`**/api/vehicles/${vehicleId}`, (route) =>
    route.fulfill({ status: 401, json: { error: 'unauthorized' } }),
  );
  await page.getByTestId(`vehicle-row-${vehicleId}`).click();
  await expect(page).toHaveURL(/sign-in/);
  await release();
  await expect(page.getByTestId('fleet-list')).toHaveCount(0);
  await expect(
    page.getByText('Évasion synthétique', { exact: true }),
  ).toHaveCount(0);
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('a rental starting during edit shows the reason and refreshes the read-only fields', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  let rented = false;
  await page.route(`**/api/vehicles/${vehicleId}`, (route) => {
    if (route.request().method() === 'PATCH') {
      expect(route.request().postDataJSON()).toHaveProperty('currentKm');
      rented = true;
      return route.fulfill({ status: 409, json: { error: 'vehicle_rented' } });
    }
    return route.fulfill({
      json: { ...detail, status: rented ? 'rented' : 'available' },
    });
  });
  await page.goto(`/vehicles/${vehicleId}/edit`);
  await expect(
    page.getByLabel('Kilométrage actuel', { exact: true }),
  ).toBeEditable();
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(
    page.getByText(
      'Ce véhicule est maintenant en cours de location. Le kilométrage et le carburant ne peuvent pas être modifiés.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByLabel('Kilométrage actuel', { exact: true }),
  ).not.toBeEditable();
  await expect(
    page.getByLabel('Niveau de carburant (0 à 8)', { exact: true }),
  ).not.toBeEditable();
});

test('invalid and missing vehicle links have a French recovery, and a load failure can retry', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  await page.goto('/vehicles/invalid');
  const pane = page.getByTestId('vehicle-detail');
  await expect(
    pane.getByText('Véhicule introuvable.', { exact: true }),
  ).toBeVisible();
  let attempts = 0;
  await page.route(`**/api/vehicles/${vehicleId}`, (route) =>
    route.fulfill(
      attempts++ === 0
        ? { status: 503, json: { error: 'vehicles_unavailable' } }
        : { json: detail },
    ),
  );
  await page.goto(`/vehicles/${vehicleId}/edit`);
  await expect(
    page.getByText(
      'Impossible de charger ou d’enregistrer le véhicule. Vérifiez la connexion et réessayez.',
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Réessayer', exact: true }).click();
  await expect(page.getByLabel('Immatriculation', { exact: true })).toHaveValue(
    'AB-123-CD',
  );
  await page.route(`**/api/vehicles/${noReferenceId}`, (route) =>
    route.fulfill({ status: 404, json: { error: 'not_found' } }),
  );
  await page.goto(`/vehicles/${noReferenceId}`);
  await expect(
    pane.getByText('Véhicule introuvable.', { exact: true }),
  ).toBeVisible();
  await pane
    .getByRole('link', { name: 'Revenir à la liste', exact: true })
    .click();
  await expect(page.getByLabel(searchLabel)).toBeVisible();
});

test('archiving the final row of a page returns the list to a valid page', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  let archived = false;
  await page.route('**/api/vehicles?*', (route) => {
    const currentPage = Number(
      new URL(route.request().url()).searchParams.get('page'),
    );
    return route.fulfill({
      json: {
        ...fleet,
        items:
          currentPage === 2 ? (archived ? [] : [fleet.items[0]]) : fleet.items,
        total: archived ? 25 : 26,
        page: currentPage,
      },
    });
  });
  await page.route(`**/api/vehicles/${vehicleId}`, (route) =>
    route.fulfill({
      json: { ...detail, status: archived ? 'archived' : 'available' },
    }),
  );
  await page.route(`**/api/vehicles/${vehicleId}/archive`, (route) => {
    archived = true;
    return route.fulfill({ json: { ...vehicle, status: 'archived' } });
  });
  await page.goto('/vehicles');
  await page
    .getByRole('button', { name: 'Page suivante', exact: true })
    .click();
  await expect(page.getByText('Page 2 sur 2', { exact: true })).toBeVisible();
  await page.getByTestId(`vehicle-row-${vehicleId}`).click();
  const pane = page.getByTestId('vehicle-detail');
  await pane.getByRole('button', { name: 'Archiver', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Archiver', exact: true })
    .click();
  await expect(pane.getByText('Archivé', { exact: true })).toBeVisible();
  await pane
    .getByRole('link', { name: 'Revenir à la liste', exact: true })
    .click();
  await expect(page.getByText('Page 1 sur 1', { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Page suivante', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByTestId(`vehicle-row-${vehicleId}`)).toBeVisible();
});
