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
