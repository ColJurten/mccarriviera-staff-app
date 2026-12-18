// Tester additions for ticket #59: acceptance points the main fleet journey
// does not assert directly. Mocked API responses, synthetic data only.
import { test, expect } from './test';
import {
  mockSession,
  storageState,
  emptyStorage,
  watchStorage,
} from './auth-fixtures';
import {
  detail,
  fleet,
  mockFleet,
  rentedId,
  vehicleId,
} from './vehicle-fixtures';

const rentedRow = {
  id: rentedId,
  plate: 'RT-789-UV',
  makeModel: 'Location synthétique',
  currentKm: 5600,
  status: 'rented',
  hasReferenceSet: true,
  // The API returns null until contracts exist; simulate a future contract.
  renterName: 'Client fictif',
  plannedReturn: '2026-12-20T10:00:00.000Z',
};

test('Home: fleet under Départ/Retour with badges, rented renter/return, table columns, row opens detail', async ({
  page,
}, info) => {
  await mockSession(page);
  await mockFleet(page);
  const listQueries: URLSearchParams[] = [];
  await page.route('**/api/vehicles?*', (route) => {
    listQueries.push(new URL(route.request().url()).searchParams);
    return route.fulfill({
      json: { ...fleet, items: [rentedRow, ...fleet.items], total: 3 },
    });
  });
  await page.goto('/');
  const list = page.getByTestId('fleet-list');
  await expect(list.getByTestId(`vehicle-row-${rentedId}`)).toBeVisible();
  // Archived vehicles are hidden: Home asks the API for `all`, which excludes them.
  expect(listQueries.every((query) => query.get('status') === 'all')).toBe(
    true,
  );

  // Placed under the Départ and Retour buttons.
  const content = page.getByTestId('shell-scroll');
  const depart = content.getByRole('link', { name: 'Départ', exact: true });
  const retour = content.getByRole('link', { name: 'Retour', exact: true });
  const listTop = (await list.boundingBox())!.y;
  expect((await depart.boundingBox())!.y).toBeLessThan(listTop);
  expect((await retour.boundingBox())!.y).toBeLessThan(listTop);

  for (const [id, plate, model, badge] of [
    [rentedId, 'RT-789-UV', 'Location synthétique', 'En cours'],
    [vehicleId, 'AB-123-CD', 'Évasion synthétique', 'Disponible'],
    [fleet.items[1]!.id, 'MN-456-OP', 'Berline synthétique', 'Maintenance'],
  ] as const) {
    const row = list.getByTestId(`vehicle-row-${id}`);
    await expect(row.getByTestId('vehicle-thumbnail')).toBeVisible();
    await expect(row.getByText(plate, { exact: true })).toBeVisible();
    await expect(row.getByText(model, { exact: true })).toBeVisible();
    await expect(row.getByText(badge, { exact: true })).toBeVisible();
  }
  const rented = list.getByTestId(`vehicle-row-${rentedId}`);
  await expect(
    rented.getByText('Client fictif', { exact: true }),
  ).toBeVisible();
  await expect(rented.getByText(/20\/12\/2026/)).toBeVisible();

  const headers = [
    'Véhicule',
    'Immatriculation',
    'Kilométrage actuel',
    'Statut',
    'Retour prévu',
  ];
  for (const header of headers)
    await expect(list.getByText(header, { exact: true })).toHaveCount(
      info.project.name === 'laptop' ? 1 : 0,
    );
  if (info.project.name === 'laptop') {
    // Table: the row's cells sit on one line, in the header's column order.
    const row = list.getByTestId(`vehicle-row-${vehicleId}`);
    const y = async (text: string) =>
      (await row.getByText(text, { exact: true }).boundingBox())!;
    const plateBox = await y('AB-123-CD');
    const badgeBox = await y('Disponible');
    const modelBox = await y('Évasion synthétique');
    expect(modelBox.x).toBeLessThan(plateBox.x);
    expect(plateBox.x).toBeLessThan(badgeBox.x);
    expect(Math.abs(plateBox.y - badgeBox.y)).toBeLessThan(30);
  }

  await list.getByTestId(`vehicle-row-${vehicleId}`).click();
  await expect(page).toHaveURL(new RegExp(`/vehicles/${vehicleId}$`));
  const pane = page.getByTestId('vehicle-detail');
  for (const value of [
    'AB-123-CD',
    'Évasion synthétique',
    'Bleu',
    'Sans plomb 95',
    '6/8',
    'Disponible',
    'Véhicule fictif de démonstration.',
  ])
    await expect(pane.getByText(value, { exact: true }).first()).toBeVisible();
  await expect(pane.getByText(/^12\s000 km$/)).toBeVisible();
});

test('Add: fuel type defaults to unleaded 95 and required fields and limits block sending', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  await watchStorage(page);
  const posts: Record<string, unknown>[] = [];
  await page.route('**/api/vehicles', (route) => {
    if (route.request().method() === 'POST')
      posts.push(route.request().postDataJSON());
    return route.fulfill({
      status: 503,
      json: { error: 'vehicles_unavailable' },
    });
  });
  await page.goto('/vehicles/new');
  for (const label of ['Kilométrage actuel', 'Niveau de carburant (0 à 8)'])
    await expect(page.getByLabel(label, { exact: true })).toHaveAttribute(
      'inputmode',
      'numeric',
    );
  await expect(
    page.getByLabel('Niveau de carburant (0 à 8)', { exact: true }),
  ).toHaveValue('');
  await expect(
    page.getByRole('button', { name: 'Sans plomb 95', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  const save = page.getByRole('button', { name: 'Enregistrer', exact: true });
  await save.click();
  const required =
    'Vérifiez ce champ : il est obligatoire ou dépasse la longueur autorisée.';
  await expect(page.getByText(required, { exact: true })).toHaveCount(2);
  await expect(
    page.getByText(
      'Saisissez un kilométrage en nombre entier, sans espace ni décimale.',
      {
        exact: true,
      },
    ),
  ).toBeVisible();
  await expect(
    page.getByText('Saisissez un nombre entier entre 0 et 8.', { exact: true }),
  ).toBeVisible();

  await page
    .getByLabel('Immatriculation', { exact: true })
    .fill('A'.repeat(21));
  await page
    .getByLabel('Marque et modèle', { exact: true })
    .fill('M'.repeat(81));
  await page.getByLabel('Couleur', { exact: true }).fill('C'.repeat(81));
  await page.getByLabel('Notes', { exact: true }).fill('N'.repeat(501));
  await page.getByLabel('Kilométrage actuel', { exact: true }).fill('-1');
  await page
    .getByLabel('Niveau de carburant (0 à 8)', { exact: true })
    .fill('9');
  await save.click();
  await expect(page.getByText(required, { exact: true })).toHaveCount(4);
  await expect(
    page.getByText('Saisissez un nombre entier entre 0 et 8.', { exact: true }),
  ).toBeVisible();
  expect(posts).toEqual([]);

  // Valid values within the limits are sent once, with the default fuel type
  // and the plate exactly as typed.
  await page.getByLabel('Immatriculation', { exact: true }).fill('zz 059 tt');
  await page
    .getByLabel('Marque et modèle', { exact: true })
    .fill('M'.repeat(80));
  await page.getByLabel('Couleur', { exact: true }).fill('');
  await page.getByLabel('Notes', { exact: true }).fill('N'.repeat(500));
  await page.getByLabel('Kilométrage actuel', { exact: true }).fill('0');
  await page
    .getByLabel('Niveau de carburant (0 à 8)', { exact: true })
    .fill('8');
  for (const invalid of ['12 345', '12.5', '2147483648']) {
    await page.getByLabel('Kilométrage actuel', { exact: true }).fill(invalid);
    await save.click();
    await expect(
      page.getByText(
        'Saisissez un kilométrage en nombre entier, sans espace ni décimale.',
        { exact: true },
      ),
    ).toBeVisible();
    expect(posts).toEqual([]);
  }

  await page.getByLabel('Kilométrage actuel', { exact: true }).fill('0');
  await save.click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({
    plate: 'zz 059 tt',
    fuelType: 'unleaded_95',
    currentKm: 0,
    currentFuel: 8,
  });
  await expect(page.getByText(required, { exact: true })).toHaveCount(0);
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('Restore: confirmation first, a refused restore shows the reason and refreshes', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  let reads = 0;
  await page.route(`**/api/vehicles/${vehicleId}`, (route) => {
    reads++;
    return route.fulfill({
      json: { ...detail, status: reads > 1 ? 'available' : 'archived' },
    });
  });
  let restores = 0;
  await page.route(`**/api/vehicles/${vehicleId}/restore`, (route) => {
    restores++;
    return route.fulfill({
      status: 409,
      json: { error: 'vehicle_status_conflict' },
    });
  });
  await page.goto(`/vehicles/${vehicleId}`);
  const pane = page.getByTestId('vehicle-detail');
  await pane.getByRole('button', { name: 'Restaurer', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'Restaurer ce véhicule ?', exact: true }),
  ).toBeVisible();
  expect(restores).toBe(0);
  const before = reads;
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Restaurer', exact: true })
    .click();
  await expect(pane.getByText(/Le statut du véhicule a changé/)).toBeVisible();
  expect(restores).toBe(1);
  expect(reads).toBeGreaterThan(before);
  await expect(pane.getByText('Disponible', { exact: true })).toBeVisible();
});
