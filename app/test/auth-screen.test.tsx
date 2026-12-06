// @vitest-environment jsdom
// Ticket #41 acceptance: wrong credentials and wrong codes show ONE generic
// error on the Sign-in card (US-010 AC: "sign-in on a deactivated account
// fails with the generic error"); « Session terminée » is for sessions that end,
// not for a refused password or code on the Sign-in card itself.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiProvider } from '../src/api/ApiProvider';
import { SessionProvider } from '../src/auth/SessionProvider';
import SignIn from '../src/app/sign-in';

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
let routes: Record<string, () => Response>;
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
  vi.unstubAllGlobals();
});
async function render(children: ReactNode) {
  await act(async () =>
    root.render(
      <ApiProvider>
        <SessionProvider>{children}</SessionProvider>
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

test.each([
  ['wrong password', 'stack-phone@example.invalid'],
  ['unknown account', 'unknown@example.invalid'],
])(
  '%s on a fresh Sign-in card shows exactly one generic error',
  async (_case, email) => {
    routes['/api/auth/web/sign-in'] = () =>
      Response.json({ error: 'invalid_credentials' }, { status: 401 });
    await render(<SignIn />);
    // Startup without a cookie is a 401 too; its notice is not asserted here.
    await input('E-mail', email);
    await input('Mot de passe', 'synthetic-wrong-password');
    await press('Se connecter');
    expect(alerts()).toEqual([invalid]);
    expect(container.textContent).not.toContain(ended);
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
  expect(
    container.querySelector<HTMLInputElement>('input[type="password"]')!.value,
  ).toBe('');
});

test('a wrong first code clears setup material and shows one generic error', async () => {
  routes['/api/auth/web/sign-in'] = () => Response.json({ next: 'enrollment' });
  routes['/api/auth/web/enroll'] = () =>
    Response.json({
      totpURI: 'otpauth://totp/Synthetic?secret=JBSWY3DPEHPK3PXP',
      backupCodes: ['synthetic-backup'],
    });
  routes['/api/auth/web/verify'] = () =>
    Response.json({ error: 'invalid_factor' }, { status: 401 });
  await render(<SignIn />);
  await input('E-mail', 'stack-phone@example.invalid');
  await input('Mot de passe', 'synthetic-password');
  await press('Se connecter');
  expect(container.querySelector('[data-testid="auth-key"]')).not.toBeNull();
  await input('Code de l’authentificateur', '000000');
  await press('Vérifier le code');
  expect(alerts()).toEqual([invalid]);
  expect(container.querySelector('[data-testid="auth-key"]')).toBeNull();
  expect(container.querySelector('[data-testid="auth-qr"]')).toBeNull();
  expect(container.textContent).not.toContain('synthetic-backup');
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
  expect(
    container.querySelector('input[aria-label="Code de secours"]'),
  ).toBeNull();
});
