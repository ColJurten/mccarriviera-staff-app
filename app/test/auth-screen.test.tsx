// @vitest-environment jsdom
// Ticket #41 acceptance: wrong credentials and wrong codes show ONE generic
// error on the Sign-in card (US-010 AC: "sign-in on a deactivated account
// fails with the generic error"); « Session terminée » is for sessions that end,
// not for a refused password or code on the Sign-in card itself.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiProvider } from '../src/api/ApiProvider';
import { SessionProvider, useSession } from '../src/auth/SessionProvider';
import type { SessionController } from '../src/auth/session-controller';
import SignIn from '../src/app/sign-in';
import { FLOW_MS } from '../src/auth/flow-clock';
import { fr } from '../src/i18n/fr';

vi.mock('expo-router', () => ({ Link: () => null }));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('react-native-safe-area-context', async () => {
  const { View } = await import('react-native');
  return { SafeAreaView: View };
});

const ended = 'Session terminée. Reconnectez-vous.';
const invalid = 'Connexion refusée. Vérifiez vos identifiants et recommencez.';
let root: Root;
let container: HTMLDivElement;
let routes: Record<string, () => Response | Promise<Response>>;
let controller: SessionController;
function CaptureSession() {
  controller = useSession().controller;
  return null;
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  routes = {
    '/api/auth/session': () =>
      Response.json({ error: 'unauthorized' }, { status: 401 }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      const route = routes[path];
      if (!route) throw new Error(`unexpected request ${path}`);
      return route();
    }),
  );
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
async function render(children: ReactNode) {
  await act(async () =>
    root.render(
      <ApiProvider>
        <SessionProvider>
          <CaptureSession />
          {children}
        </SessionProvider>
      </ApiProvider>,
    ),
  );
}
async function input(label: string, value: string) {
  const field = container.querySelector<HTMLInputElement>(
    `input[aria-label="${label}"]`,
  )!;
  expect(field).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function press(text: string) {
  await act(async () => {
    Array.from(container.querySelectorAll<HTMLElement>('[role="button"]'))
      .find((button) => button.textContent === text)!
      .click();
  });
}
const alerts = () =>
  Array.from(container.querySelectorAll('[role="alert"]')).map(
    (alert) => alert.textContent,
  );

const value = (label: string) =>
  container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)
    ?.value;
const key = () =>
  container.querySelector('[data-testid="auth-key"]')?.textContent;
const session = () =>
  Response.json({
    staffId: '123e4567-e89b-42d3-a456-426614174000',
    displayName: 'Agent fictif',
    mode: 'web',
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
  });
function setupEnrollment() {
  routes['/api/auth/web/sign-in'] = () => Response.json({ next: 'enrollment' });
  routes['/api/auth/web/enroll'] = () =>
    Response.json({
      totpURI: 'otpauth://totp/Synthetic?secret=JBSWY3DPEHPK3PXP',
      backupCodes: ['synthetic-backup'],
    });
}
async function password() {
  await input('E-mail', 'stack-phone@example.invalid');
  await input('Mot de passe', 'synthetic-password');
  await press('Se connecter');
}

test('a first load without a session shows Sign-in with no error or ended-session notice', async () => {
  await render(<SignIn />);
  expect(alerts()).toEqual([]);
  expect(value('E-mail')).toBe('');
  expect(container.textContent).not.toContain(ended);
});

test('starting another sign-in dismisses the prior ended-session notice before a refused password', async () => {
  routes['/api/auth/web/sign-in'] = () => new Response(null, { status: 401 });
  await render(<SignIn />);
  await act(async () => controller.reset(true));
  expect(alerts()).toEqual([ended]);
  await password();
  expect(alerts()).toEqual([invalid]);
  expect(value('E-mail')).toBe('stack-phone@example.invalid');
});

test.each([
  ['wrong password', 'stack-phone@example.invalid'],
  ['unknown account', 'unknown@example.invalid'],
])(
  '%s on a fresh Sign-in card shows exactly one generic error',
  async (_case, email) => {
    routes['/api/auth/web/sign-in'] = () =>
      Response.json({ error: 'invalid_credentials' }, { status: 401 });
    await render(<SignIn />);
    await input('E-mail', email);
    await input('Mot de passe', 'synthetic-wrong-password');
    await press('Se connecter');
    expect(alerts()).toEqual([invalid]);
    expect(container.textContent).not.toContain(ended);
    expect(value('E-mail')).toBe(email);
    expect(value('Mot de passe')).toBe('');
  },
);

test('a wrong authenticator code shows the generic error, not « Session terminée »', async () => {
  routes['/api/auth/web/sign-in'] = () => Response.json({ next: 'challenge' });
  routes['/api/auth/web/verify'] = () =>
    Response.json({ error: 'invalid_factor' }, { status: 401 });
  await render(<SignIn />);
  await input('E-mail', 'stack-phone@example.invalid');
  await input('Mot de passe', 'synthetic-password');
  await press('Se connecter');
  await input('Code de l’authentificateur', '000000');
  await press('Vérifier le code');
  expect(alerts()).toEqual([invalid]);
  expect(container.textContent).not.toContain(ended);
  expect(value('Code de l’authentificateur')).toBe('');
  routes['/api/auth/web/verify'] = session;
  await input('Code de l’authentificateur', '123456');
  await press('Vérifier le code');
  expect(alerts()).toEqual([]);
});

test('an enrollment password refusal shows one generic error and clears the password', async () => {
  routes['/api/auth/web/sign-in'] = () => Response.json({ next: 'enrollment' });
  routes['/api/auth/web/enroll'] = () =>
    Response.json({ error: 'invalid_credentials' }, { status: 401 });
  await render(<SignIn />);
  await input('E-mail', 'stack-phone@example.invalid');
  await input('Mot de passe', 'synthetic-password');
  await press('Se connecter');
  expect(alerts()).toEqual([invalid]);
  expect(value('E-mail')).toBe('stack-phone@example.invalid');
  expect(
    container.querySelector<HTMLInputElement>('input[type="password"]')!.value,
  ).toBe('');
});

test('a wrong first code keeps the same setup key/QR and hidden backup codes, then retries successfully', async () => {
  setupEnrollment();
  routes['/api/auth/web/verify'] = () =>
    Response.json({ error: 'invalid_factor' }, { status: 401 });
  await render(<SignIn />);
  await input('E-mail', 'stack-phone@example.invalid');
  await input('Mot de passe', 'synthetic-password');
  await press('Se connecter');
  expect(container.querySelector('[data-testid="auth-key"]')).not.toBeNull();
  const original = key();
  const qr = container.querySelector('[data-testid="auth-qr"]')!.innerHTML;
  await input('Code de l’authentificateur', '000000');
  await press('Vérifier le code');
  expect(alerts()).toEqual([invalid]);
  expect(key() === original).toBe(true);
  expect(
    container.querySelector('[data-testid="auth-qr"]')!.innerHTML === qr,
  ).toBe(true);
  expect(value('Code de l’authentificateur')).toBe('');
  expect(container.textContent).not.toContain('synthetic-backup');
  routes['/api/auth/web/verify'] = session;
  await input('Code de l’authentificateur', '123456');
  await press('Vérifier le code');
  expect(container.querySelector('[data-testid="auth-key"]')).toBeNull();
  expect(container.querySelector('[data-testid="auth-qr"]')).toBeNull();
  expect(container.textContent).toContain('synthetic-backup');
  expect(
    vi
      .mocked(fetch)
      .mock.calls.filter(([path]) => path === '/api/auth/web/enroll'),
  ).toHaveLength(1);
  expect(
    vi
      .mocked(fetch)
      .mock.calls.filter(([path]) => path === '/api/auth/web/sign-in'),
  ).toHaveLength(1);
});

test('a wrong backup code shows one generic error and clears the code field', async () => {
  routes['/api/auth/web/sign-in'] = () => Response.json({ next: 'challenge' });
  routes['/api/auth/web/verify'] = () =>
    Response.json({ error: 'invalid_factor' }, { status: 401 });
  await render(<SignIn />);
  await input('E-mail', 'stack-phone@example.invalid');
  await input('Mot de passe', 'synthetic-password');
  await press('Se connecter');
  await press('Utiliser un code de secours');
  await input('Code de secours', 'synthetic-backup');
  await press('Vérifier le code');
  expect(alerts()).toEqual([invalid]);
  expect(value('Code de secours')).toBe('');
  routes['/api/auth/web/verify'] = session;
  await input('Code de secours', 'synthetic-valid-backup');
  await press('Vérifier le code');
  expect(alerts()).toEqual([]);
});

test.each(['timer', 'resume', 'submission'] as const)(
  'expired enrollment clears its material on %s and keeps e-mail and replacement guidance',
  async (trigger) => {
    vi.useFakeTimers();
    setupEnrollment();
    await render(<SignIn />);
    await password();
    await input('Code de l’authentificateur', '123456');
    if (trigger === 'timer')
      await act(async () => vi.advanceTimersByTimeAsync(FLOW_MS));
    else {
      vi.setSystemTime(Date.now() + FLOW_MS);
      if (trigger === 'resume')
        await act(async () => window.dispatchEvent(new Event('focus')));
      else await press('Vérifier le code');
    }
    expect(value('E-mail')).toBe('stack-phone@example.invalid');
    expect(value('Mot de passe')).toBe('');
    expect(key()).toBeUndefined();
    expect(container.querySelector('[data-testid="auth-qr"]')).toBeNull();
    expect(container.textContent).not.toContain('synthetic-backup');
    expect(alerts()).toEqual([fr['auth.flowExpired']]);
    expect(container.textContent).toContain(fr['auth.replaceEnrollment']);
    expect(
      vi
        .mocked(fetch)
        .mock.calls.filter(([path]) => path === '/api/auth/web/verify'),
    ).toHaveLength(0);
    await input('Mot de passe', 'synthetic-password');
    await press('Se connecter');
    expect(key()).toBeDefined();
    expect(container.textContent).toContain(fr['auth.replaceEnrollment']);
  },
);

test.each(['enroll', 'verify'] as const)(
  'expiry cancels late %s replies without restoring keys, codes or a session',
  async (method) => {
    vi.useFakeTimers();
    setupEnrollment();
    let finish!: (response: Response) => void;
    const original = routes[`/api/auth/web/${method}`] ?? session;
    routes[`/api/auth/web/${method}`] = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    await render(<SignIn />);
    await password();
    if (method === 'verify') {
      await input('Code de l’authentificateur', '123456');
      await press('Vérifier le code');
    }
    await act(async () => vi.advanceTimersByTimeAsync(FLOW_MS));
    await act(async () => finish(await original()));
    expect(key()).toBeUndefined();
    expect(container.textContent).not.toContain('synthetic-backup');
    expect(value('E-mail')).toBe('stack-phone@example.invalid');
    expect(alerts()).toEqual([fr['auth.flowExpired']]);
  },
);

test('wrong codes, 429s and network failures never extend the original flow deadline', async () => {
  vi.useFakeTimers();
  setupEnrollment();
  await render(<SignIn />);
  await password();
  for (const status of [401, 429, 'network'] as const) {
    await act(async () => vi.advanceTimersByTimeAsync(3 * 60_000));
    routes['/api/auth/web/verify'] = () => {
      if (status === 'network') throw new Error('PRIVATE');
      return new Response(null, { status });
    };
    await input('Code de l’authentificateur', '123456');
    await press('Vérifier le code');
    expect(key()).toBeDefined();
  }
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(key()).toBeUndefined();
  expect(alerts()).toEqual([fr['auth.flowExpired']]);
});

test('expiry of a later challenge drops its code/mode and keeps e-mail without setup replacement guidance', async () => {
  vi.useFakeTimers();
  routes['/api/auth/web/sign-in'] = () => Response.json({ next: 'challenge' });
  await render(<SignIn />);
  await password();
  await press('Utiliser un code de secours');
  await input('Code de secours', 'synthetic-backup');
  await act(async () => vi.advanceTimersByTimeAsync(FLOW_MS));
  expect(value('Code de secours')).toBeUndefined();
  expect(value('E-mail')).toBe('stack-phone@example.invalid');
  expect(alerts()).toEqual([fr['auth.flowExpired']]);
  expect(container.textContent).not.toContain(fr['auth.replaceEnrollment']);
  await input('Mot de passe', 'synthetic-password');
  await press('Se connecter');
  expect(value('Code de l’authentificateur')).toBe('');
});

test('a password reply after ten minutes cannot issue an enrollment secret', async () => {
  vi.useFakeTimers();
  let finish!: (response: Response) => void;
  routes['/api/auth/web/sign-in'] = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  await render(<SignIn />);
  await password();
  await act(async () => vi.advanceTimersByTimeAsync(FLOW_MS));
  await act(async () => finish(Response.json({ next: 'enrollment' })));
  expect(key()).toBeUndefined();
  expect(value('E-mail')).toBe('stack-phone@example.invalid');
  expect(alerts()).toEqual([fr['auth.flowExpired']]);
  expect(
    vi
      .mocked(fetch)
      .mock.calls.filter(([path]) => path === '/api/auth/web/enroll'),
  ).toHaveLength(0);
});
