import { expect, test } from '@playwright/test';

test('responsive shell, route inventory and flow navigation', async ({
  page,
}, info) => {
  await page.goto('/');
  const wide = info.project.name === 'laptop';
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('home.png'), fullPage: true });
  const navigation = page.getByTestId(wide ? 'sidebar' : 'tab-bar');
  await expect(navigation).toBeVisible();
  await expect(page.getByTestId(wide ? 'tab-bar' : 'sidebar')).toHaveCount(0);
  const labels = ['Accueil', 'Véhicules', 'Clients', 'Contrats'];
  const hrefs = ['/', '/vehicles', '/clients', '/contracts'];
  for (const [index, label] of labels.entries()) {
    const link = navigation.getByRole('link', { name: label, exact: true });
    await expect(link).toHaveAttribute('href', hrefs[index]!);
  }
  for (const [index, area] of ['vehicles', 'clients', 'contracts'].entries()) {
    await navigation
      .getByRole('link', { name: labels[index + 1]!, exact: true })
      .click();
    await page
      .getByRole('link', { name: 'Ouvrir une fiche de démonstration' })
      .click();
    await expect(page).toHaveURL(new RegExp(`/${area}/demo$`));
    await expect(
      navigation.getByRole('link', { name: labels[index + 1]!, exact: true }),
    ).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('link', { name: 'Revenir à la liste' }).click();
  }
  await navigation.getByRole('link', { name: 'Accueil', exact: true }).click();
  for (const [flow, label, count] of [
    ['depart', 'Départ', 5],
    ['retour', 'Retour', 4],
  ] as const) {
    // Sidebar actions are available on wide screens; home cards on phones.
    const scope = wide ? navigation : page;
    await scope.getByRole('link', { name: label, exact: true }).click();
    // Native stacks retain previous screens in the DOM; flows hide every shell.
    await expect(
      page.getByTestId('sidebar').filter({ visible: true }),
    ).toHaveCount(0);
    await expect(
      page.getByTestId('tab-bar').filter({ visible: true }),
    ).toHaveCount(0);
    for (let step = 1; step < count; step++)
      await page.getByRole('link', { name: 'Continuer', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/${flow}/${count}$`));
    await page.getByRole('link', { name: 'Précédent', exact: true }).click();
    await page.getByRole('link', { name: 'Quitter', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
  }
  await page.getByRole('link', { name: 'Paramètres', exact: true }).click();
  await page.getByRole('link', { name: 'Connexion', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Connexion', exact: true }),
  ).toBeVisible();
  await expect(page.locator('input')).toHaveCount(0);
  await page.goto('/vehicles/demo');
  await expect(
    page.getByRole('heading', { name: 'Fiche véhicule' }),
  ).toBeVisible();
  await page.setViewportSize({ width: 799, height: 1000 });
  await expect(page.getByTestId('tab-bar')).toBeVisible();
  await page.setViewportSize({ width: 800, height: 1000 });
  await expect(page.getByTestId('sidebar')).toBeVisible();
  await expect(page).toHaveURL(/vehicles\/demo$/);
});

test('local fonts and no browser persistence through a real API request', async ({
  page,
  baseURL,
}) => {
  const external: string[] = [];
  const fontRequests: string[] = [];
  page.on('request', (request) => {
    if (
      request.url().startsWith('http') &&
      new URL(request.url()).origin !== new URL(baseURL!).origin
    )
      external.push(request.url());
    if (request.url().includes('.ttf')) fontRequests.push(request.url());
  });
  await page.addInitScript(() => {
    const writes: string[] = [];
    Object.assign(window, { storageWrites: writes });
    Storage.prototype.setItem = function () {
      writes.push('storage');
    };
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = function (...args: Parameters<IDBFactory['open']>) {
      writes.push('indexedDB');
      return open(...args);
    };
  });
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: {
        staffId: '123e4567-e89b-42d3-a456-426614174000',
        displayName: 'Agent fictif',
        mode: 'web',
        expiresAt: '2026-12-01T00:00:00.000Z',
      },
    }),
  );
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Vérifier la connexion' }).click();
  await expect(
    page.getByText('Connexion vérifiée.', { exact: true }),
  ).toBeVisible();
  expect(external).toEqual([]);
  expect(fontRequests.some((url) => url.includes('Manrope'))).toBe(true);
  expect(fontRequests.some((url) => url.includes('Cormorant'))).toBe(true);
  const storage = await page.evaluate(async () => ({
    writes: (window as unknown as { storageWrites: string[] }).storageWrites,
    local: localStorage.length,
    session: sessionStorage.length,
    databases: await indexedDB.databases(),
    caches: await caches.keys(),
    workers: (await navigator.serviceWorker.getRegistrations()).length,
  }));
  expect(storage).toEqual({
    writes: [],
    local: 0,
    session: 0,
    databases: [],
    caches: [],
    workers: 0,
  });
});

test('401 redirects through the client to a generic French sign-in screen', async ({
  page,
}) => {
  let requests = 0;
  await page.route('**/api/auth/session', (route) => {
    requests++;
    return route.fulfill({ status: 401, body: 'PRIVATE SYNTHETIC 401' });
  });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Vérifier la connexion' }).click();
  await expect(page).toHaveURL(/sign-in\?reason=session-ended/);
  await expect(
    page.getByText('Votre session est terminée. Veuillez vous reconnecter.'),
  ).toBeVisible();
  await expect(page.getByText('PRIVATE SYNTHETIC 401')).toHaveCount(0);
  expect(requests).toBe(1);
});

test('route error boundary hides server text and stack and can retry', async ({
  page,
}) => {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      status: 500,
      body: 'PRIVATE SYNTHETIC NAME\nError: private stack',
    }),
  );
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Vérifier la connexion' }).click();
  await expect(page.getByTestId('safe-error')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Une erreur est survenue' }),
  ).toBeVisible();
  await expect(page.locator('body')).not.toContainText('PRIVATE');
  await expect(page.locator('body')).not.toContainText('stack');
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(
    page.getByRole('heading', { name: 'Paramètres', exact: true }),
  ).toBeVisible();
});

test('keyboard navigation and enlarged catalogue text keep targets usable', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveAttribute('href', '/depart');
  await page.evaluate(() => {
    const text = Array.from(document.querySelectorAll<HTMLElement>('*'))
      .map((element) => ({ element, style: getComputedStyle(element) }))
      .filter(({ style }) => /Manrope|Cormorant/.test(style.fontFamily))
      .map(({ element, style }) => ({
        element,
        size: parseFloat(style.fontSize),
        line: parseFloat(style.lineHeight),
      }));
    for (const { element, size, line } of text) {
      element.style.fontSize = `${size * 2}px`;
      if (Number.isFinite(line)) element.style.lineHeight = `${line * 2}px`;
    }
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  for (const link of await page.getByRole('link').all()) {
    const box = await link.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
});

test('invalid flow and unknown routes have French recovery links', async ({
  page,
}) => {
  await page.goto('/depart/99');
  await expect(
    page.getByRole('heading', { name: 'Page introuvable' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Départ', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Véhicule', exact: true }),
  ).toBeVisible();
  await page.goto('/_sitemap');
  await expect(
    page.getByRole('heading', { name: 'Page introuvable' }),
  ).toBeVisible();
  await page.goto('/route-inconnue');
  await expect(
    page.getByRole('heading', { name: 'Page introuvable' }),
  ).toBeVisible();
  await page
    .getByRole('link', { name: 'Revenir à l’accueil', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toBeVisible();
});

test('a later 401 redirects again after browser Back', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/auth/session', (route) => {
    requests++;
    return route.fulfill({ status: 401, body: 'PRIVATE SYNTHETIC 401' });
  });
  await page.goto('/');
  await page.getByRole('link', { name: 'Paramètres', exact: true }).click();
  await page.getByRole('button', { name: 'Vérifier la connexion' }).click();
  await expect(page).toHaveURL(/sign-in\?reason=session-ended/);
  await expect(
    page.getByRole('heading', { name: 'Connexion', exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Paramètres', exact: true }).click();
  await page.getByRole('button', { name: 'Vérifier la connexion' }).click();
  await expect(page).toHaveURL(/sign-in\?reason=session-ended/);
  await expect(
    page.getByRole('heading', { name: 'Connexion', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Votre session est terminée. Veuillez vous reconnecter.'),
  ).toBeVisible();
  await expect(
    page.getByTestId('safe-error').filter({ visible: true }),
  ).toHaveCount(0);
  expect(requests).toBe(2);
});

test('a malformed URL returns 400 and leaves the SPA server running', async ({
  page,
  request,
}) => {
  const response = await request.get('/%E0%A4%A');
  expect(response.status()).toBe(400);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toBeVisible();
});
