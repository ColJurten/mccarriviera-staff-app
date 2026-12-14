import { expect, test } from './test';
import {
  account,
  changeServerSession,
  emptyStorage,
  fillSecret,
  ended,
  invalid,
  flowExpired,
  replaceEnrollment,
  mockSession,
  pace,
  passwordStep,
  storageState,
  totp,
  watchStorage,
} from './auth-fixtures';

test('real cookie authentication: enrollment, TOTP, backup, refusals, sign-out and server revocation', async ({
  page,
  context,
  baseURL,
}, info) => {
  test.setTimeout(150_000);
  await watchStorage(page);
  await page.clock.install();
  const external: string[] = [];
  let enrollments = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/auth/web/enroll')
      enrollments++;
    if (new URL(request.url()).origin !== new URL(baseURL!).origin)
      external.push('external request');
  });
  await page.goto('/vehicles/demo');
  await expect(
    page.getByRole('heading', { name: 'Connexion', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(ended, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Fiche véhicule', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText(/mot de passe oublié|inscription/i)).toHaveCount(
    0,
  );
  await expect(page.getByLabel('E-mail', { exact: true })).toHaveAttribute(
    'autocomplete',
    'username',
  );
  await expect(
    page.getByLabel('Mot de passe', { exact: true }),
  ).toHaveAttribute('autocomplete', 'current-password');
  await passwordStep(page, info.project.name);
  await expect(
    page.getByRole('heading', {
      name: 'Configurer l’authentificateur',
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByTestId('auth-qr')).toBeVisible();
  const secret = (await page.getByTestId('auth-key').textContent())!;
  const originalQr = await page.getByTestId('auth-qr').innerHTML();
  // Check same-phone explicit copy without including the secret in assertions.
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copier la clé' }).click();
  expect(
    await page.evaluate(
      async (key) => (await navigator.clipboard.readText()) === key,
      secret,
    ),
  ).toBe(true);
  const pending = await context.request.get('/api/auth/session');
  expect(pending.status()).toBe(401);
  await expect(
    page.getByLabel('Code de l’authentificateur', { exact: true }),
  ).toHaveAttribute('autocomplete', 'one-time-code');
  await pace(page);
  await fillSecret(
    page,
    'Code de l’authentificateur',
    totp(secret) === '000000' ? '999999' : '000000',
  );
  await page
    .getByRole('button', { name: 'Vérifier le code', exact: true })
    .click();
  await expect(page.getByText(invalid, { exact: true })).toBeVisible();
  expect((await page.getByTestId('auth-key').textContent()) === secret).toBe(
    true,
  );
  expect((await page.getByTestId('auth-qr').innerHTML()) === originalQr).toBe(
    true,
  );
  await expect(
    page.getByLabel('Code de l’authentificateur', { exact: true }),
  ).toHaveValue('');
  await expect(page.getByTestId('backup-codes')).toHaveCount(0);
  expect(enrollments).toBe(1);
  await pace(page);
  await fillSecret(page, 'Code de l’authentificateur', totp(secret));
  await page
    .getByRole('button', { name: 'Vérifier le code', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Codes de secours', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Continuer', exact: true }),
  ).toBeDisabled();
  const backup = (
    await page.getByTestId('backup-codes').locator('div').allTextContents()
  ).filter(Boolean)[0]!;
  // RN Text renders div; retain only a single one-use synthetic code in runner memory.
  const backupCode = backup.trim();
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toHaveCount(0);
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
  await expect(page.getByTestId('backup-codes')).toHaveCount(0);
  await expect(page.getByTestId('auth-key')).toHaveCount(0);
  const sessionCookie = (await context.cookies()).find(
    (cookie) => cookie.name === '__Host-mcr-session',
  );
  expect(
    sessionCookie && {
      secure: sessionCookie.secure,
      httpOnly: sessionCookie.httpOnly,
      sameSite: sessionCookie.sameSite,
      path: sessionCookie.path,
    },
  ).toEqual({ secure: true, httpOnly: true, sameSite: 'Strict', path: '/' });
  expect(
    await page.evaluate(() => document.cookie.includes('__Host-mcr-session')),
  ).toBe(false);
  const current = await context.request.get('/api/auth/session');
  expect(Object.keys(await current.json()).sort()).toEqual([
    'displayName',
    'expiresAt',
    'mode',
    'staffId',
  ]);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toBeVisible();
  async function signOut() {
    await page.getByRole('link', { name: 'Paramètres', exact: true }).click();
    await expect(
      page.getByText('Agent navigateur fictif', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText('0.1.0', { exact: true })).toBeVisible();
    await page
      .getByRole('button', { name: 'Se déconnecter', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Se connecter', exact: true }),
    ).toBeVisible();
    expect((await context.request.get('/api/auth/session')).status()).toBe(401);
    expect(await storageState(page)).toEqual(emptyStorage);
  }
  await signOut();
  const newTab = await context.newPage();
  await newTab.goto('/settings');
  await expect(
    newTab.getByRole('heading', { name: 'Connexion', exact: true }),
  ).toBeVisible();
  await expect(newTab.getByText(ended, { exact: true })).toHaveCount(0);
  await expect(newTab.getByRole('alert')).toHaveCount(0);
  await newTab.close();
  await passwordStep(page, info.project.name);
  await pace(page);
  await fillSecret(page, 'Code de l’authentificateur', totp(secret));
  await page
    .getByRole('button', { name: 'Vérifier le code', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toBeVisible();
  await signOut();
  await passwordStep(page, info.project.name);
  await page
    .getByRole('button', { name: 'Utiliser un code de secours', exact: true })
    .click();
  await pace(page);
  await fillSecret(page, 'Code de secours', backupCode);
  await page
    .getByRole('button', { name: 'Vérifier le code', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toBeVisible();
  changeServerSession(info.project.name, 'revoke');
  // Actual input triggers the real API while the protected screen is open.
  await page.clock.runFor(60_000);
  await page.keyboard.press('Tab');
  await expect(page.getByText(ended, { exact: true })).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toHaveCount(0);
  await page.goto('/depart/3');
  await expect(
    page.getByRole('heading', { name: 'Connexion', exact: true }),
  ).toBeVisible();
  expect(await storageState(page)).toEqual(emptyStorage);
  await passwordStep(page, info.project.name);
  await page
    .getByRole('button', { name: 'Utiliser un code de secours', exact: true })
    .click();
  await pace(page);
  await fillSecret(page, 'Code de secours', backupCode);
  await page
    .getByRole('button', { name: 'Vérifier le code', exact: true })
    .click();
  await expect(page.getByText(invalid, { exact: true })).toBeVisible();
  await expect(page.getByLabel('Code de secours', { exact: true })).toHaveValue(
    '',
  );
  // Both retries use this same challenge, including switching factor modes.
  await page
    .getByRole('button', { name: 'Utiliser l’authentificateur', exact: true })
    .click();
  await pace(page);
  await page
    .getByLabel('Code de l’authentificateur', { exact: true })
    .fill('abcdef');
  // Numeric input validation refuses malformed codes locally.
  await expect(
    page.getByRole('button', { name: 'Vérifier le code', exact: true }),
  ).toBeDisabled();
  let wrong = '000000';
  if (wrong === totp(secret)) wrong = '999999';
  await page
    .getByLabel('Code de l’authentificateur', { exact: true })
    .fill(wrong);
  await page
    .getByRole('button', { name: 'Vérifier le code', exact: true })
    .click();
  await expect(page.getByText(invalid, { exact: true })).toBeVisible();
  await expect(page.getByText(ended, { exact: true })).toHaveCount(0);
  await pace(page);
  await fillSecret(page, 'Code de l’authentificateur', totp(secret));
  await page
    .getByRole('button', { name: 'Vérifier le code', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Bienvenue à bord' }),
  ).toBeVisible();
  await signOut();
  for (const email of [
    account(info.project.name).email,
    'unknown@example.invalid',
  ]) {
    await pace(page);
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page
      .getByLabel('Mot de passe', { exact: true })
      .fill('synthetic-wrong-password');
    await page
      .getByRole('button', { name: 'Se connecter', exact: true })
      .click();
    await expect(page.getByText(invalid, { exact: true })).toBeVisible();
    // Ticket #41: wrong credentials show ONE generic error, no session notice.
    await expect(page.getByText(ended, { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('E-mail', { exact: true })).toHaveValue(email);
    await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveValue(
      '',
    );
  }
  // Timestamp fixtures verify actual API policy without waiting 12 hours.
  for (const action of ['idle', 'absolute'] as const) {
    await passwordStep(page, info.project.name);
    await pace(page);
    await fillSecret(page, 'Code de l’authentificateur', totp(secret));
    await page
      .getByRole('button', { name: 'Vérifier le code', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Bienvenue à bord' }),
    ).toBeVisible();
    changeServerSession(info.project.name, action);
    await page.clock.runFor(60_000);
    await page.keyboard.press('Tab');
    await expect(page.getByText(ended, { exact: true })).toBeVisible();
  }
  expect(external).toEqual([]);
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('expired pending enrollment clears secrets, preserves e-mail and explains replacement before a new QR', async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  await watchStorage(page);
  await page.clock.install();
  await page.goto('/sign-in');
  await passwordStep(page, info.project.name, 'expiry');
  await expect(page.getByTestId('auth-qr')).toBeVisible();
  const oldKey = (await page.getByTestId('auth-key').textContent())!;
  changeServerSession(info.project.name, 'flow', 'expiry');
  await page.clock.runFor(10 * 60_000);
  await expect(page.getByText(flowExpired, { exact: true })).toBeVisible();
  await expect(
    page.getByText(replaceEnrollment, { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId('auth-key')).toHaveCount(0);
  await expect(page.getByTestId('auth-qr')).toHaveCount(0);
  await expect(page.getByTestId('backup-codes')).toHaveCount(0);
  await expect(page.getByLabel('E-mail', { exact: true })).toHaveValue(
    account(info.project.name, 'expiry').email,
  );
  await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveValue(
    '',
  );
  expect(await storageState(page)).toEqual(emptyStorage);
  await passwordStep(page, info.project.name, 'expiry');
  await expect(page.getByTestId('auth-qr')).toBeVisible();
  await expect(
    page.getByText(replaceEnrollment, { exact: true }),
  ).toBeVisible();
  const newKey = (await page.getByTestId('auth-key').textContent())!;
  expect(newKey !== oldKey).toBe(true);
  await pace(page);
  await fillSecret(page, 'Code de l’authentificateur', totp(newKey));
  await page
    .getByRole('button', { name: 'Vérifier le code', exact: true })
    .click();
  await expect(page.getByTestId('backup-codes')).toBeVisible();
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
  await page.getByRole('link', { name: 'Paramètres', exact: true }).click();
  await page
    .getByRole('button', { name: 'Se déconnecter', exact: true })
    .click();
  await expect(page.getByLabel('E-mail', { exact: true })).toBeVisible();
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('activity keeps forms alive without polling idle screens; idle warning and expiry', async ({
  page,
}, info) => {
  await watchStorage(page);
  await page.clock.install();
  await mockSession(page);
  const renewSession = async (activity: () => Promise<unknown>) => {
    const responsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/auth/session' &&
        response.request().method() === 'GET' &&
        response.status() === 200,
    );
    await activity();
    const response = await responsePromise;
    await response.finished();
    // Let fetch/JSON continuations apply the deadline before fake time moves.
    // MessageChannel yields a browser task without relying on mocked timers.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = () => {
            port1.close();
            port2.close();
            resolve();
          };
          port2.postMessage(null);
        }),
    );
  };
  let requests = 0;
  await page.route('**/api/auth/session', async (route) => {
    requests++;
    const now = await page.evaluate(() => Date.now());
    return route.fulfill({
      json: {
        staffId: '123e4567-e89b-42d3-a456-426614174000',
        displayName: 'Agent fictif',
        mode: 'web',
        expiresAt: new Date(now + 30 * 60_000).toISOString(),
      },
    });
  });
  await page.goto('/settings');
  await expect(page.getByText('Agent fictif', { exact: true })).toBeVisible();
  expect(requests).toBe(1);
  await page.clock.runFor(60_000);
  await renewSession(() => page.keyboard.press('Tab'));
  await expect.poll(() => requests).toBe(2);
  await page.keyboard.press('Tab');
  expect(requests).toBe(2);
  // A synthetic long field lives inside the protected React subtree.
  await page.getByText('Agent fictif', { exact: true }).evaluate((element) => {
    const field = document.createElement('textarea');
    field.setAttribute('aria-label', 'Champ fictif long');
    const spacer = document.createElement('div');
    spacer.style.minHeight = '1800px';
    element.parentElement!.append(field, spacer);
  });
  await page.clock.runFor(60_000);
  await renewSession(() =>
    page
      .getByLabel('Champ fictif long', { exact: true })
      .pressSequentially('brouillon fictif'),
  );
  await expect.poll(() => requests).toBe(3);
  await page.clock.runFor(60_000);
  await renewSession(async () => {
    await page.getByLabel('Champ fictif long', { exact: true }).hover();
    await page.mouse.wheel(0, 500);
  });
  await expect.poll(() => requests).toBe(4);
  await page.clock.runFor(60_000);
  await renewSession(async () => {
    if (info.project.name === 'phone') {
      await page.touchscreen.tap(page.viewportSize()!.width / 2, 300);
    } else await page.mouse.click(page.viewportSize()!.width / 2, 300);
  });
  await expect.poll(() => requests).toBe(5);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect(requests).toBe(5);
  // No input means no additional request, even with focus/visibility events.
  await page.clock.runFor(29 * 60_000);
  await expect(
    page.getByText(/Votre session se termine dans une minute/),
  ).toBeVisible();
  expect(requests).toBe(5);
  await page.clock.runFor(60_000);
  await expect(page.getByText(ended, { exact: true })).toBeVisible();
  await expect(page.getByText('Agent fictif', { exact: true })).toHaveCount(0);
  await expect(
    page.getByLabel('Champ fictif long', { exact: true }),
  ).toHaveCount(0);
  expect(await storageState(page)).toEqual(emptyStorage);
});

test('429 and failed server sign-out have generic French feedback and explicit retry', async ({
  page,
}) => {
  await mockSession(page);
  await page.route('**/api/auth/sign-out', (route) =>
    route.fulfill({ status: 503, body: 'PRIVATE' }),
  );
  await page.goto('/settings');
  await page
    .getByRole('button', { name: 'Se déconnecter', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Réessayer la déconnexion', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Agent fictif', { exact: true })).toHaveCount(0);
  await page.route('**/api/auth/sign-out', (route) =>
    route.fulfill({ json: { success: true } }),
  );
  await page
    .getByRole('button', { name: 'Réessayer la déconnexion', exact: true })
    .click();
  await page.route('**/api/auth/web/sign-in', (route) =>
    route.fulfill({ status: 429, body: 'PRIVATE' }),
  );
  await page
    .getByLabel('E-mail', { exact: true })
    .fill('synthetic@example.invalid');
  await page
    .getByLabel('Mot de passe', { exact: true })
    .fill('synthetic-password');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await expect(
    page.getByText('Trop de tentatives, réessayez dans un instant', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('body')).not.toContainText('PRIVATE');
});

test('sign-in keyboard, target sizes and enlarged text fit both layouts', async ({
  page,
}) => {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ status: 401 }),
  );
  await page.goto('/sign-in');
  await expect(page.getByLabel('E-mail', { exact: true })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('E-mail', { exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Mot de passe', { exact: true })).toBeFocused();
  for (const field of await page.locator('input, [role="button"]').all()) {
    const box = await field.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
  await page.evaluate(() => {
    for (const element of document.querySelectorAll<HTMLElement>('*')) {
      const style = getComputedStyle(element);
      if (/Manrope|Cormorant/.test(style.fontFamily)) {
        element.style.fontSize = `${parseFloat(style.fontSize) * 2}px`;
      }
    }
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test('sleep and Back/forward restoration recheck deadlines before revealing protected content', async ({
  page,
}) => {
  await page.clock.install();
  await mockSession(page);
  await page.goto('/settings');
  await expect(page.getByText('Agent fictif', { exact: true })).toBeVisible();
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pagehide', { persisted: true }),
    ),
  );
  expect(await page.evaluate(() => document.body.style.visibility)).toBe(
    'hidden',
  );
  const now = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(new Date(now + 31 * 60_000));
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  await expect(page.getByText(ended, { exact: true })).toBeVisible();
  await expect(page.getByText('Agent fictif', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.visibility)).toBe('');
});
