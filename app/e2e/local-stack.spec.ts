import { readFileSync } from 'node:fs';
import process from 'node:process';
import { expect, test } from './test';
import { mockFleet, vehicleId } from './vehicle-fixtures';
import { mockSession, pace } from './auth-fixtures';

test('static CSP renders the app and refuses injected scripts and frames', async ({
  page,
}) => {
  await mockSession(page);
  await mockFleet(page);
  const violations: string[] = [];
  const fontTypes: string[] = [];
  page.on('response', (response) => {
    if (response.url().includes('.ttf'))
      fontTypes.push(response.headers()['content-type'] ?? '');
  });
  page.on('console', (message) => {
    if (/content security policy/i.test(message.text()))
      violations.push(message.text());
  });
  const response = await page.goto(`/vehicles/${vehicleId}`);
  const csp = response!.headers()['content-security-policy']!;
  expect(csp).toContain("script-src 'self';");
  expect(/unsafe-inline|unsafe-eval/.test(csp)).toBe(false);
  await expect(
    page.getByRole('heading', { name: 'Fiche véhicule' }),
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const fonts = await page.evaluate(() =>
    [...document.fonts].map((font) => ({
      family: font.family,
      status: font.status,
    })),
  );
  expect(fonts).toContainEqual({ family: 'Manrope400', status: 'loaded' });
  expect(fonts).toContainEqual({
    family: 'CormorantGaramond600',
    status: 'loaded',
  });
  expect(fontTypes.length).toBeGreaterThanOrEqual(2);
  for (const type of fontTypes) expect(type).toContain('font/ttf');
  expect(violations).toEqual([]);
  expect(await page.locator('script:not([src])').count()).toBe(0);
  const blocked = await page.evaluate(async () => {
    const directives: string[] = [];
    const listener = (event: SecurityPolicyViolationEvent) =>
      directives.push(event.effectiveDirective);
    document.addEventListener('securitypolicyviolation', listener);
    const inline = document.createElement('script');
    inline.textContent = 'window.inlineProbeRan = true';
    document.body.append(inline);
    const external = document.createElement('script');
    external.src = 'https://third-party.example.invalid/probe.js';
    document.body.append(external);
    const frame = document.createElement('iframe');
    frame.src = 'https://third-party.example.invalid/frame';
    document.body.append(frame);
    await new Promise((resolve) => setTimeout(resolve, 200));
    document.removeEventListener('securitypolicyviolation', listener);
    inline.remove();
    external.remove();
    frame.remove();
    return { directives, ran: 'inlineProbeRan' in window };
  });
  expect(blocked.ran).toBe(false);
  expect(
    blocked.directives.filter((directive) => directive === 'script-src-elem'),
  ).toHaveLength(2);
  expect(blocked.directives).toContain('frame-src');
});

test('real password step sets only a restricted secure flow cookie and preserves Origin checks', async ({
  page,
  context,
  baseURL,
}, info) => {
  // One shared source IP has a three-request budget. Keep this synthetic
  // account check serial and run it once, while both projects render the app.
  test.skip(info.project.name !== 'laptop', 'Shared source IP password budget');
  await pace(page);
  const password = readFileSync(process.env.STACK_PASSWORD_FILE!, 'utf8');
  await page.goto('/sign-in');
  const result = await page.evaluate(
    async ({ password }) => {
      const response = await fetch('/api/auth/web/sign-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'stack-agent@example.invalid',
          password,
        }),
      });
      return {
        status: response.status,
        body: await response.json(),
        cache: response.headers.get('cache-control'),
      };
    },
    { password },
  );
  expect(result).toEqual({
    status: 200,
    body: { next: 'enrollment' },
    cache: 'no-store',
  });
  const cookies = await context.cookies();
  const cookie = cookies.find((value) => value.name === '__Host-mcr-flow');
  // Assert only metadata: no credentials in assertion messages or traces.
  expect(!!cookie).toBe(true);
  expect(
    cookie && {
      secure: cookie.secure,
      httpOnly: cookie.httpOnly,
      sameSite: cookie.sameSite,
      domain: cookie.domain,
      path: cookie.path,
    },
  ).toEqual({
    secure: true,
    httpOnly: true,
    sameSite: 'Strict',
    domain: 'localhost',
    path: '/',
  });
  expect(cookies.some((value) => value.name === '__Host-mcr-session')).toBe(
    false,
  );
  expect(
    await page.evaluate(() => document.cookie.includes('__Host-mcr-flow')),
  ).toBe(false);
  const session = await context.request.get('/api/auth/session');
  expect(session.status()).toBe(401);
  expect(session.headers()['cache-control']).toBe('no-store');
  const headers: Record<string, string>[] = [
    {},
    { Origin: 'https://foreign.example.invalid' },
    { Origin: baseURL!, 'Sec-Fetch-Site': 'cross-site' },
  ];
  for (const extra of headers) {
    const response = await context.request.post('/api/auth/web/sign-in', {
      headers: extra,
      data: { email: 'stack-agent@example.invalid', password },
    });
    expect(response.status()).toBe(401);
    expect(response.headers()['cache-control']).toBe('no-store');
    expect(!!response.headers()['set-cookie']).toBe(false);
  }
  // Also inspect the HTTP Set-Cookie attributes, including absence of Domain.
  const response = await context.request.post('/api/auth/web/sign-in', {
    headers: { Origin: baseURL! },
    data: { email: 'stack-agent@example.invalid', password },
  });
  expect(response.status()).toBe(200);
  const flow =
    response
      .headersArray()
      .find(
        (header) =>
          header.name.toLowerCase() === 'set-cookie' &&
          header.value.startsWith('__Host-mcr-flow='),
      )?.value ?? '';
  for (const attribute of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Strict'])
    expect(flow.includes(attribute)).toBe(true);
  expect(/Domain=/i.test(flow)).toBe(false);
});
