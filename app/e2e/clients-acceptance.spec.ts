import { test, expect } from './test';
import {
  mockSession,
  watchStorage,
  emptyStorage,
  storageState,
} from './auth-fixtures';
import {
  mockClients,
  clientId,
  record,
  button,
  field,
} from './client-fixtures';

test.beforeEach(async ({ page }) => {
  await watchStorage(page);
  await mockSession(page);
  await mockClients(page);
});

test('manual and foreground refresh retrieve the latest client and offline blocks edits', async ({
  page,
  context,
}) => {
  let city = 'Lunaville';
  await page.route('**/api/clients/' + clientId, (route) =>
    route.fulfill({ json: { ...record, city } }),
  );
  await page.goto('/clients/' + clientId);
  const detail = page.getByTestId('client-detail');
  await expect(detail.getByText(city, { exact: true })).toBeVisible();
  city = 'Orbite';
  await detail.getByRole('button', { name: 'Actualiser' }).click();
  await expect(detail.getByText(city, { exact: true })).toBeVisible();
  city = 'Solbourg';
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange')),
  );
  await expect(detail.getByText(city, { exact: true })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText(/Une connexion est nécessaire/)).toBeVisible();
  await expect(button(page, 'Modifier')).toBeDisabled();
  await expect(button(page, 'Nouveau client')).toBeDisabled();
  city = 'Reconnexion';
  await context.setOffline(false);
  await expect(detail.getByText(city, { exact: true })).toBeVisible();
  await expect(button(page, 'Modifier')).toBeEnabled();
});

test('compact « Nouveau client » sits right on the title row; missing Départ fields use the attention colour', async ({
  page,
}) => {
  await page.goto('/clients/' + clientId);
  const detail = page.getByTestId('client-detail');
  const missing = detail.getByTestId('client-missing');
  await expect(missing).toBeVisible();
  for (const label of [
    'À compléter avant un départ',
    'Rue',
    'Code postal',
    'Numéro de permis',
    'Numéro de pièce d’identité',
  ])
    expect(
      await missing
        .getByText(label, { exact: true })
        .evaluate((node) => getComputedStyle(node).color),
    ).toBe('rgb(224, 137, 74)');
  // Age is plain text beside the birth date, with no warning attached.
  await expect(
    detail.getByText(
      '01/01/1990 · ' + (new Date().getUTCFullYear() - 1990) + ' ans',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(detail.getByText('—', { exact: true }).first()).toBeVisible();
  const title = (await page
    .getByRole('heading', { name: 'Clients', exact: true })
    .boundingBox())!;
  const add = (await button(page, 'Nouveau client').boundingBox())!;
  const content = (await page.getByTestId('shell-scroll').boundingBox())!;
  const panel = (await detail.boundingBox())!;
  expect(add.height).toBe(44);
  expect(add.width).toBeLessThan(230);
  expect(add.x).toBeGreaterThanOrEqual(title.x + title.width);
  expect(
    Math.abs(add.y + add.height / 2 - title.y - title.height / 2),
  ).toBeLessThan(5);
  expect(add.x + add.width).toBeLessThanOrEqual(content.x + content.width);
  // Right edge lines up with the page content (the record's right edge).
  expect(Math.abs(add.x + add.width - (panel.x + panel.width))).toBeLessThan(2);
  await page.route('**/api/clients/' + clientId, (route) =>
    route.fulfill({
      json: {
        ...record,
        firstName: 'Éloïse',
        street: '1 rue Fictive',
        postcode: '00000',
        licenceNumber: 'TEST-LIC-301',
        idDocNumber: 'TEST-ID-301',
        missingDepartFields: [],
      },
    }),
  );
  await detail.getByRole('button', { name: 'Actualiser' }).click();
  await expect(detail.getByText('TEST-LIC-301', { exact: true })).toBeVisible();
  await expect(missing).toHaveCount(0);
  await expect(detail.getByText('À compléter avant un départ')).toHaveCount(0);
});

test('network loss preserves the draft until a mutation 401 disposes the session', async ({
  page,
  context,
}) => {
  await page.goto('/clients');
  await expect(page.getByTestId('client-row-' + clientId)).toBeVisible();
  await button(page, 'Nouveau client').click();
  await field(page, 'Nom').fill('DraftSynthetic65');
  const save = button(page, 'Enregistrer');
  await page.route('**/api/clients', (route) => route.abort('failed'), {
    times: 1,
  });
  await save.click();
  await expect(page.getByText(/Une connexion est nécessaire/)).toBeVisible();
  await expect(save).toBeDisabled();
  await context.setOffline(true);
  await context.setOffline(false);
  await expect(save).toBeEnabled();
  await expect(field(page, 'Nom')).toHaveValue('DraftSynthetic65');
  await page.route('**/api/clients', (route) =>
    route.fulfill({ status: 401, json: { error: 'unauthorized' } }),
  );
  await save.click();
  await expect(page).toHaveURL(/sign-in/);
  await expect(page.locator('input[value="DraftSynthetic65"]')).toHaveCount(0);
  await expect(page.getByTestId('client-list')).toHaveCount(0);
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('sign-out discards an in-flight creation and its late duplicate warning', async ({
  page,
}) => {
  let release!: () => Promise<void>;
  await page.route('**/api/clients', (route) => {
    release = () =>
      route
        .fulfill({
          json: {
            outcome: 'duplicates',
            candidates: [
              {
                id: clientId,
                lastName: 'LateSynthetic',
                firstName: null,
                birthDate: null,
                city: null,
              },
            ],
          },
        })
        .catch(() => {});
  });
  await page.goto('/clients/new');
  await field(page, 'Nom').fill('DraftSynthetic65');
  await button(page, 'Enregistrer').click();
  await expect.poll(() => !!release).toBe(true);
  await page.getByRole('link', { name: 'Paramètres', exact: true }).click();
  await button(page, 'Se déconnecter').click();
  await expect(page).toHaveURL(/sign-in/);
  await release();
  await expect(page.getByRole('heading', { name: 'Connexion' })).toBeVisible();
  await expect(page.locator('input[value="DraftSynthetic65"]')).toHaveCount(0);
  await expect(page.getByTestId('client-duplicates-scrim')).toHaveCount(0);
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('client draft and its input nodes survive layout changes; fields declare input modes', async ({
  page,
}) => {
  await page.goto('/clients/new');
  await field(page, 'Nom').fill('ResizeSynthetic65');
  await field(page, 'E-mail').fill('resize@example.test');
  const name = await field(page, 'Nom').elementHandle();
  for (const width of [390, 900, 799, 800]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(field(page, 'Nom')).toHaveValue('ResizeSynthetic65');
    expect(
      await name!.evaluate(
        (node) => node === document.querySelector('input[aria-label="Nom"]'),
      ),
    ).toBe(true);
    await expect(field(page, 'E-mail')).toHaveValue('resize@example.test');
  }
  await expect(field(page, 'Téléphone')).toHaveAttribute('inputmode', 'tel');
  await expect(field(page, 'Date de naissance')).toHaveAttribute(
    'inputmode',
    'numeric',
  );
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('duplicate window retains the page, traps focus, supports Escape and disables confirmation offline', async ({
  page,
  context,
}) => {
  await page.route('**/api/clients', (route) =>
    route.fulfill({
      json: {
        outcome: 'duplicates',
        candidates: [
          {
            id: clientId,
            firstName: record.firstName,
            lastName: record.lastName,
            city: record.city,
            birthDate: record.birthDate,
          },
        ],
      },
    }),
  );
  await page.goto('/clients/new');
  await field(page, 'Nom').fill('ModalSynthetic65');
  await button(page, 'Enregistrer').click();
  const modal = page.getByRole('dialog', {
    name: 'Clients similaires',
    exact: true,
  });
  await expect(modal).toBeVisible();
  expect(
    await page
      .getByTestId('client-duplicates-scrim')
      .evaluate((node) => getComputedStyle(node).backgroundColor),
  ).toMatch(/^rgba\(/);
  await button(page, 'Revenir au formulaire').focus();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Créer quand même')).toBeFocused();
  await context.setOffline(true);
  await expect(modal.getByText(/Une connexion est nécessaire/)).toBeVisible();
  await expect(button(page, 'Créer quand même')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(field(page, 'Nom')).toHaveValue('ModalSynthetic65');
  await expect(button(page, 'Enregistrer')).toBeDisabled();
  await context.setOffline(false);
  await expect(button(page, 'Enregistrer')).toBeEnabled();
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('failed create-anyway confirmation shows its error inside the duplicate window and can retry', async ({
  page,
}) => {
  let submissions = 0;
  await page.route('**/api/clients', (route) => {
    submissions++;
    if (submissions === 2)
      return route.fulfill({
        status: 500,
        json: { error: 'clients_unavailable' },
      });
    return route.fulfill({
      json: {
        outcome: 'duplicates',
        candidates: [
          {
            id: clientId,
            firstName: record.firstName,
            lastName: record.lastName,
            city: record.city,
            birthDate: record.birthDate,
          },
        ],
      },
    });
  });
  await page.goto('/clients/new');
  await field(page, 'Nom').fill('RetrySynthetic65');
  await button(page, 'Enregistrer').click();
  const modal = page.getByRole('dialog', {
    name: 'Clients similaires',
    exact: true,
  });
  await expect(modal).toBeVisible();
  await button(page, 'Créer quand même').click();
  await expect(modal.getByRole('alert')).toHaveText(
    'Impossible de charger ou d’enregistrer le client. Réessayez.',
  );
  await expect(button(page, 'Créer quand même')).toBeEnabled();
  await button(page, 'Créer quand même').click();
  await expect.poll(() => submissions).toBe(3);
  await expect(modal.getByRole('alert')).toHaveCount(0);
  await button(page, 'Revenir au formulaire').click();
  await expect(field(page, 'Nom')).toHaveValue('RetrySynthetic65');
  expect(await storageState(page)).toEqual(emptyStorage);
});
