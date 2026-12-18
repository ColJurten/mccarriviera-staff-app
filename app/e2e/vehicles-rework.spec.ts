// Regression coverage for ticket #59 review findings. Synthetic data only.
import process from 'node:process';
import { join } from 'node:path';
import type { Page, Route } from '@playwright/test';
import { test, expect } from './test';
import {
  emptyStorage,
  mockSession,
  storageState,
  watchStorage,
} from './auth-fixtures';
import {
  detail,
  vehicle,
  fleet,
  mockFleet,
  vehicleId,
  expandCriteria,
} from './vehicle-fixtures';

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
  await page
    .getByRole('button', { name: 'Page suivante', exact: true })
    .click();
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
  await expandCriteria(page);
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
    () =>
      page.getByRole('button', { name: 'Page suivante', exact: true }).click(),
  ];
  for (const [index, change] of changes.entries()) {
    pending = undefined;
    await change();
    await expect.poll(() => !!pending).toBe(true);
    await expect(list.getByTestId(`vehicle-row-${vehicleId}`)).toBeVisible();
    await expect(page.getByText('Chargement…', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Page suivante', exact: true }),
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

// Ticket #62: compact controls, phone criteria and request timing.
test('Home fleet actions are compact, aligned with the title and still open the add menu', async ({
  page,
}) => {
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
  const heading = page.getByRole('heading', {
    name: 'Votre flotte',
    exact: true,
  });
  const add = page.getByRole('button', { name: 'Ajouter', exact: true });
  const refresh = page.getByRole('button', { name: 'Actualiser', exact: true });
  const titleBox = (await heading.boundingBox())!;
  const addBox = (await add.boundingBox())!;
  const refreshBox = (await refresh.boundingBox())!;
  const contentBox = (await page.getByTestId('shell-scroll').boundingBox())!;
  for (const box of [addBox, refreshBox]) {
    expect(box.height).toBe(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeLessThan(160);
    expect(
      Math.abs(box.y + box.height / 2 - titleBox.y - titleBox.height / 2),
    ).toBeLessThan(2);
    expect(box.x + box.width).toBeLessThanOrEqual(
      contentBox.x + contentBox.width,
    );
  }
  expect(addBox.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width);
  expect(refreshBox.x).toBeGreaterThan(addBox.x + addBox.width);
  await expect(add.getByText('Ajouter', { exact: true })).toBeVisible();
  // The decorative plus icon is present without changing the accessible name.
  await expect(add.locator('[aria-hidden="true"]')).toBeVisible();
  for (const name of ['Départ', 'Retour']) {
    const action = page
      .getByTestId('shell-scroll')
      .getByRole('link', { name, exact: true });
    expect((await action.boundingBox())!.width).toBeGreaterThan(200);
  }
  const before = reads;
  await refresh.click();
  await expect.poll(() => reads).toBe(before + 1);
  await add.click();
  await expect(add).toHaveAttribute('aria-expanded', 'true');
  await expect(
    page.getByRole('button', { name: 'Nouveau client', exact: true }),
  ).toBeDisabled();
  await page
    .getByRole('button', { name: 'Nouveau véhicule', exact: true })
    .click();
  await expect(page).toHaveURL(/vehicles\/new$/);
  expect(
    (await page
      .getByRole('button', { name: 'Enregistrer', exact: true })
      .boundingBox())!.width,
  ).toBeGreaterThan(200);
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('vehicle title and wide record actions are compact', async ({
  page,
}, info) => {
  await mockSession(page);
  await mockFleet(page);
  await page.goto('/vehicles');
  const row = page.getByTestId(`vehicle-row-${vehicleId}`);
  await expect(row).toBeVisible();
  const title = (await page
    .getByRole('heading', { name: 'Véhicules', exact: true })
    .boundingBox())!;
  const add = (await page
    .getByRole('button', { name: 'Nouveau véhicule', exact: true })
    .boundingBox())!;
  const overline = (await page
    .getByText('GESTION DU PARC', { exact: true })
    .boundingBox())!;
  expect(add.height).toBe(44);
  expect(add.width).toBeLessThan(200);
  expect(add.x).toBeGreaterThan(title.x + title.width);
  expect(add.x + add.width).toBeCloseTo(overline.x + overline.width, 0);
  expect(add.y + add.height / 2).toBeCloseTo(title.y + title.height / 2, 0);
  await row.click();
  const pane = page.getByTestId('vehicle-detail');
  await expect(pane).toBeVisible();
  const back = pane.getByRole('link', {
    name: 'Revenir à la liste',
    exact: true,
  });
  if (info.project.name === 'laptop') {
    const refresh = pane.getByRole('button', {
      name: 'Actualiser',
      exact: true,
    });
    for (const control of [back, refresh]) {
      const box = (await control.boundingBox())!;
      expect(box.height).toBe(44);
      expect(box.width).toBeLessThan(200);
    }
  }
  await back.click();
  await expect(row).toBeVisible();
});

test('phone criteria start folded with the first row in view; count, selections and wide controls survive resizing', async ({
  page,
}, info) => {
  await mockSession(page);
  await mockFleet(page);
  await watchStorage(page);
  const requests: URLSearchParams[] = [];
  await page.route('**/api/vehicles?*', (route) => {
    requests.push(new URL(route.request().url()).searchParams);
    return route.fulfill({ json: fleet });
  });
  await page.goto('/vehicles');
  const row = page.getByTestId(`vehicle-row-${vehicleId}`);
  await expect(row).toBeVisible();
  const search = page.getByLabel('Rechercher par immatriculation ou modèle', {
    exact: true,
  });
  await expect(search).toHaveAttribute(
    'placeholder',
    'Ex. AB-123-CD ou modèle',
  );
  expect(
    await search.evaluate(
      (element) => getComputedStyle(element, '::placeholder').color,
    ),
  ).toBe('rgb(145, 138, 125)');
  const refresh = page.getByRole('button', { name: 'Actualiser', exact: true });
  expect((await refresh.boundingBox())!.height).toBe(44);
  expect((await refresh.boundingBox())!.width).toBeLessThan(160);
  if (process.env.CEZ_ARTIFACTS_DIR)
    await page.screenshot({
      path: join(
        process.env.CEZ_ARTIFACTS_DIR,
        `fleet-list-${info.project.name}.png`,
      ),
    });
  const toggle = page.getByRole('button', { name: /^Filtres et tri/ });
  if (info.project.name === 'phone') {
    const scroll = page.getByTestId('shell-scroll');
    expect(await scroll.evaluate((element) => element.scrollTop)).toBe(0);
    const box = (await row.boundingBox())!;
    const viewport = (await scroll.boundingBox())!;
    const tabs = (await page.getByTestId('tab-bar').boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(viewport.y);
    expect(box.y + box.height).toBeLessThanOrEqual(
      Math.min(viewport.y + viewport.height, tabs.y),
    );
    await expect(toggle).toHaveText('Filtres et tri');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect((await toggle.boundingBox())!.height).toBe(44);
    await expect(
      page.getByRole('button', { name: 'Tous', exact: true }),
    ).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  } else {
    await expect(toggle).toHaveCount(0);
  }
  for (const [label, key, value, count] of [
    ['Disponible', 'status', 'available', 1],
    ['Modèle', 'sort', 'model', 2],
    ['Ordre croissant', 'direction', 'desc', 3],
  ] as const) {
    const before = requests.length;
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect.poll(() => requests.length).toBe(before + 1);
    expect(requests.at(-1)!.get(key)).toBe(value);
    if (info.project.name === 'phone')
      await expect(toggle).toHaveText(`Filtres et tri · ${count}`);
  }
  // Collapse and cross the breakpoint; selected criteria stay applied.
  if (info.project.name === 'phone') await toggle.click();
  await width(page, 900);
  await expect(
    page.getByRole('button', { name: 'Disponible', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Modèle', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Ordre décroissant', exact: true }),
  ).toBeVisible();
  await width(page, 390);
  await expect(toggle).toHaveText('Filtres et tri · 3');
  if ((await toggle.getAttribute('aria-expanded')) === 'false')
    await toggle.click();
  for (const name of ['Tous', 'En cours en premier', 'Ordre décroissant'])
    await page.getByRole('button', { name, exact: true }).click();
  await expect(toggle).toHaveText('Filtres et tri');
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('search waits 300 ms, keeps old rows, and cannot overwrite immediate filters or sorts', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  await watchStorage(page);
  await page.clock.install();
  const requests: URLSearchParams[] = [];
  let pending: Route | undefined;
  let hold = false;
  await page.route('**/api/vehicles?*', (route) => {
    requests.push(new URL(route.request().url()).searchParams);
    if (hold) {
      pending = route;
      return;
    }
    return route.fulfill({ json: fleet });
  });
  await page.goto('/vehicles');
  const row = page.getByTestId(`vehicle-row-${vehicleId}`);
  await expect(row).toBeVisible();
  await expandCriteria(page);
  const search = page.getByLabel('Rechercher par immatriculation ou modèle', {
    exact: true,
  });
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  requests.length = 0;
  hold = true;
  for (const character of 'AB-123') {
    await search.pressSequentially(character);
    await page.clock.runFor(40);
    expect(requests).toHaveLength(0);
  }
  await expect(search).toHaveValue('AB-123');
  await page.clock.runFor(259);
  expect(requests).toHaveLength(0);
  await page.clock.runFor(1);
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0]!.get('search')).toBe('AB-123');
  await expect(row).toBeVisible();
  await expect(page.getByText('Chargement…', { exact: true })).toBeVisible();
  hold = false;
  await pending!.fulfill({ json: fleet });
  // Query notifications also use timers; flush them while the clock is paused.
  await expect
    .poll(async () => {
      await page.clock.runFor(1);
      return page.getByText('Chargement…', { exact: true }).count();
    })
    .toBe(0);
  await search.fill('XY-456');
  await page.getByRole('button', { name: 'Disponible', exact: true }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]!.get('status')).toBe('available');
  expect(requests[1]!.get('search')).toBe('AB-123');
  await page.getByRole('button', { name: 'Modèle', exact: true }).click();
  await expect.poll(() => requests.length).toBe(3);
  expect(requests[2]!.get('sort')).toBe('model');
  await page.clock.runFor(300);
  await expect.poll(() => requests.length).toBe(4);
  expect(Object.fromEntries(requests[3]!)).toMatchObject({
    search: 'XY-456',
    status: 'available',
    sort: 'model',
    page: '1',
  });
  const toggle = page.getByRole('button', { name: /^Filtres et tri/ });
  if (await toggle.count())
    await expect(toggle).toHaveText('Filtres et tri · 2');
  // Unmounting the screen cancels uncommitted typing; the applied search returns.
  await search.fill('abandoned');
  await page
    .getByRole('button', { name: 'Nouveau véhicule', exact: true })
    .click();
  await page.clock.runFor(500);
  expect(requests.some((params) => params.get('search') === 'abandoned')).toBe(
    false,
  );
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(search).toHaveValue('XY-456');
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('pager is hidden for zero to 25 vehicles and names both directions with 26 vehicles', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  let total = 0;
  const rows = Array.from({ length: 26 }, (_, index) => ({
    ...fleet.items[0]!,
    id: `00000000-0000-4000-9000-${String(index + 300).padStart(12, '0')}`,
    plate: `TEST-${index + 1}`,
  }));
  const pages: number[] = [];
  await page.route('**/api/vehicles?*', (route) => {
    const page = Number(
      new URL(route.request().url()).searchParams.get('page'),
    );
    pages.push(page);
    return route.fulfill({
      json: {
        ...fleet,
        total,
        page,
        items: rows.slice((page - 1) * 25, Math.min(page * 25, total)),
      },
    });
  });
  for (total of [0, 1, 25]) {
    await page.goto('/vehicles');
    if (total === 0)
      await expect(
        page.getByText('Aucun véhicule ne correspond à cette recherche.', {
          exact: true,
        }),
      ).toBeVisible();
    await expect(
      page.getByTestId('fleet-list').locator('[data-testid^="vehicle-row-"]'),
    ).toHaveCount(total);
    for (const name of ['Page précédente', 'Page suivante'])
      await expect(page.getByRole('button', { name, exact: true })).toHaveCount(
        0,
      );
    await expect(page.getByText('Page 1 sur 1', { exact: true })).toHaveCount(
      0,
    );
  }
  total = 26;
  await page.goto('/vehicles');
  const next = page.getByRole('button', { name: 'Page suivante', exact: true });
  const previous = page.getByRole('button', {
    name: 'Page précédente',
    exact: true,
  });
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(page.getByText('Page 2 sur 2', { exact: true })).toBeVisible();
  await expect(page.getByTestId(`vehicle-row-${rows[25]!.id}`)).toBeVisible();
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(page.getByText('Page 1 sur 2', { exact: true })).toBeVisible();
  expect(pages.slice(-2)).toEqual([2, 1]);
});

test('archive and restore windows cover the visible page with a translucent scrim and keep modal interactions', async ({
  page,
  context,
}, info) => {
  await mockSession(page);
  await mockFleet(page);
  await watchStorage(page);
  let archived = false;
  await page.route(`**/api/vehicles/${vehicleId}`, (route) =>
    route.fulfill({
      json: { ...detail, status: archived ? 'archived' : 'available' },
    }),
  );
  await page.route(`**/api/vehicles/${vehicleId}/archive`, (route) => {
    archived = true;
    return route.fulfill({ json: { ...vehicle, status: 'archived' } });
  });
  await page.goto(`/vehicles/${vehicleId}`);
  const pane = page.getByTestId('vehicle-detail');
  for (const action of ['Archiver', 'Restaurer']) {
    await pane.getByRole('button', { name: action, exact: true }).click();
    const dialog = page.getByRole('dialog', {
      name: `${action} ce véhicule ?`,
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: action, exact: true }),
    ).toBeVisible();
    await expect(pane).toBeVisible();
    const scrim = page.getByTestId('vehicle-confirmation-scrim');
    await expect(scrim).toHaveCSS('background-color', 'rgba(12, 11, 10, 0.75)');
    await expect(
      page.getByTestId('vehicle-confirmation-panel').locator(':scope > div'),
    ).toHaveCSS('background-color', 'rgb(21, 20, 18)');
    const viewport = page.viewportSize()!;
    expect(await scrim.boundingBox()).toEqual({
      x: 0,
      y: 0,
      width: viewport.width,
      height: viewport.height,
    });
    // Visibility beneath the scrim is visual; modal accessibility hides the page.
    const underlying = await pane.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        display: getComputedStyle(element).display,
        top: rect.top,
        bottom: rect.bottom,
        height: window.innerHeight,
      };
    });
    expect(underlying.display).not.toBe('none');
    expect(underlying.top).toBeLessThan(underlying.height);
    expect(underlying.bottom).toBeGreaterThan(0);
    if (action === 'Archiver' && process.env.CEZ_ARTIFACTS_DIR)
      await page.screenshot({
        path: join(
          process.env.CEZ_ARTIFACTS_DIR,
          `fleet-archive-${info.project.name}.png`,
        ),
      });
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(
        () => !!document.activeElement?.closest('[role="dialog"]'),
      ),
    ).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await pane.getByRole('button', { name: action, exact: true }).click();
    await dialog.getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await pane.getByRole('button', { name: action, exact: true }).click();
    await context.setOffline(true);
    await expect(
      dialog.getByText(
        'Une connexion est nécessaire. Les modifications sont désactivées.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: action, exact: true }),
    ).toBeDisabled();
    await context.setOffline(false);
    await expect(
      dialog.getByRole('button', { name: action, exact: true }),
    ).toBeEnabled();
    if (action === 'Archiver') {
      await dialog.getByRole('button', { name: action, exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(pane.getByText('Archivé', { exact: true })).toBeVisible();
    } else
      await dialog
        .getByRole('button', { name: 'Annuler', exact: true })
        .click();
  }
  expect(await storageState(page)).toEqual(emptyStorage);
});
