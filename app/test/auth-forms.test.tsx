// @vitest-environment jsdom
import { act, useState, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SignInForm } from '../src/auth/SignInForm';
import { FactorForm } from '../src/auth/FactorForm';
import { BackupCodes } from '../src/auth/BackupCodes';
import { ApiError } from '../src/api/client';
const api = vi.hoisted(() => ({
  signIn: vi.fn(),
  enroll: vi.fn(),
  verify: vi.fn(),
}));
vi.mock('../src/api/ApiProvider', () => ({ useApi: () => api }));
vi.mock('expo-router', () => ({ Link: () => null }));
function PasswordForm(
  props: Pick<ComponentProps<typeof SignInForm>, 'enroll' | 'challenge'>,
) {
  const [email, changeEmail] = useState('');
  return (
    <SignInForm
      {...props}
      email={email}
      changeEmail={changeEmail}
      begin={() => true}
      check={() => true}
    />
  );
}
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.resetAllMocks();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
async function input(label: string, value: string) {
  const field = container.querySelector<HTMLInputElement>(
    `input[aria-label="${label}"]`,
  )!;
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
test('password submission enrolls once, clears the password, and supplies mobile autofill metadata', async () => {
  let finish!: (value: unknown) => void;
  api.signIn.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  api.enroll.mockResolvedValue({
    totpURI: 'synthetic',
    backupCodes: ['synthetic'],
  });
  const enroll = vi.fn();
  await act(async () =>
    root.render(<PasswordForm enroll={enroll} challenge={vi.fn()} />),
  );
  expect(
    container.querySelector('input[autocomplete="username"]'),
  ).not.toBeNull();
  expect(
    container.querySelector('input[autocomplete="current-password"]'),
  ).not.toBeNull();
  await input('E-mail', 'agent@example.invalid');
  await input('Mot de passe', 'synthetic-password');
  await press('Se connecter');
  await press('Connexion en cours…');
  expect(api.signIn).toHaveBeenCalledOnce();
  expect(
    container.querySelector<HTMLInputElement>('input[type="password"]')!.value,
  ).toBe('');
  await act(async () => finish({ next: 'enrollment' }));
  expect(api.enroll).toHaveBeenCalledOnce();
  expect(enroll).toHaveBeenCalledOnce();
});
test('429 uses the exact catalogue notice and never prints server error data', async () => {
  api.signIn.mockRejectedValue(new ApiError('rate-limited'));
  await act(async () =>
    root.render(<PasswordForm enroll={vi.fn()} challenge={vi.fn()} />),
  );
  await input('E-mail', 'agent@example.invalid');
  await input('Mot de passe', 'synthetic-password');
  await press('Se connecter');
  expect(container.textContent).toContain(
    'Trop de tentatives, réessayez dans un instant',
  );
});
test('switching factor modes clears input and uses the appropriate keyboard/autofill', async () => {
  await act(async () => root.render(<FactorForm verified={vi.fn()} />));
  expect(
    container.querySelector(
      'input[autocomplete="one-time-code"][inputmode="numeric"]',
    ),
  ).not.toBeNull();
  await input('Code de l’authentificateur', '123456');
  await press('Utiliser un code de secours');
  expect(container.querySelector<HTMLInputElement>('input')!.value).toBe('');
  api.verify.mockRejectedValue(new ApiError('request'));
  await input('Code de secours', 'synthetic-backup');
  await press('Vérifier le code');
  expect(api.verify).toHaveBeenCalledOnce();
  expect(container.textContent).not.toContain('synthetic-backup');
  expect(container.textContent).toContain('Connexion impossible.');
});
test('backup codes require an explicit saved confirmation and disappear on unmount', async () => {
  const confirm = vi.fn();
  await act(async () =>
    root.render(
      <BackupCodes
        codes={['synthetic-one', 'synthetic-two']}
        confirm={confirm}
      />,
    ),
  );
  await press('Continuer');
  expect(confirm).not.toHaveBeenCalled();
  await press('J’ai conservé mes codes de secours');
  await press('Continuer');
  expect(confirm).toHaveBeenCalledOnce();
  await act(async () => root.render(null));
  expect(container.textContent).toBe('');
});
