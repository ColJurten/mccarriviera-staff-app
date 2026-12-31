// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ClientForm } from '../src/clients/ClientForm';
import {
  createApiEnvironment,
  type ApiEnvironment,
} from '../src/api/query-client';
import { client } from './client-fixture';
import { ApiError } from '../src/api/client';
const api = vi.hoisted(() => ({ createClient: vi.fn(), editClient: vi.fn() }));
const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
const refresh = vi.hoisted(() => vi.fn(async () => {}));
const disconnected = vi.hoisted(() => vi.fn());
let environment: ApiEnvironment;
vi.mock('../src/api/ApiProvider', () => ({
  useApi: () => api,
  useApiEnvironment: () => ({ environment }),
}));
vi.mock('../src/clients/ClientProvider', () => ({
  useClients: () => ({ online: true, refresh, disconnected }),
}));
vi.mock('expo-router', () => ({
  useRouter: () => navigation,
  Link: () => null,
}));
let root: Root;
let container: HTMLDivElement;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  environment = createApiEnvironment(vi.fn());
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<ClientForm />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  environment.clearMemory();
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
  await act(async () =>
    Array.from(document.querySelectorAll<HTMLElement>('[role="button"]'))
      .find((button) => button.textContent === text)!
      .click(),
  );
}
test('checks validation before sending; a network failure keeps the draft and reports lost connectivity', async () => {
  await press('Enregistrer');
  expect(api.createClient).not.toHaveBeenCalled();
  await input('Nom', 'Soleil');
  await input('Date de naissance', '01/01/9999');
  await press('Enregistrer');
  expect(container.textContent).toContain(
    'La date de naissance ne peut pas être dans le futur.',
  );
  expect(api.createClient).not.toHaveBeenCalled();
  await input('Date de naissance', '');
  api.createClient.mockRejectedValue(new ApiError('network'));
  await press('Enregistrer');
  expect(disconnected).toHaveBeenCalledOnce();
  expect(
    container.querySelector<HTMLInputElement>('input[aria-label="Nom"]')!.value,
  ).toBe('Soleil');
  expect(navigation.replace).not.toHaveBeenCalled();
});
test('duplicate return preserves input, explicit confirmation sends again and opens the saved record', async () => {
  api.createClient
    .mockResolvedValueOnce({ outcome: 'duplicates', candidates: [client] })
    .mockResolvedValueOnce({ outcome: 'duplicates', candidates: [client] })
    .mockResolvedValueOnce(client);
  await input('Nom', 'Soleil');
  await press('Enregistrer');
  expect(document.body.textContent).toContain('Clients similaires');
  await press('Revenir au formulaire');
  expect(
    container.querySelector<HTMLInputElement>('input[aria-label="Nom"]')!.value,
  ).toBe('Soleil');
  await press('Enregistrer');
  await press('Créer quand même');
  expect(api.createClient).toHaveBeenLastCalledWith(
    { lastName: 'Soleil', confirmDuplicates: true },
    expect.any(AbortSignal),
  );
  expect(navigation.replace).toHaveBeenCalledWith(`/clients/${client.id}`);
});
test('edit preserves mounted baseline across server refresh and sends only changed fields with null clears', async () => {
  await act(async () => root.render(<ClientForm client={client} />));
  // The route mounts a new form on entry; remount to imitate it.
  await act(async () => root.render(<ClientForm key="edit" client={client} />));
  await input('E-mail', '');
  await input('Ville', 'Nouvelle ville');
  await act(async () =>
    root.render(
      <ClientForm
        key="edit"
        client={{ ...client, phone: 'OTHER SERVER VALUE' }}
      />,
    ),
  );
  api.editClient.mockResolvedValue({
    ...client,
    city: 'Nouvelle ville',
    email: null,
  });
  await press('Enregistrer');
  expect(api.editClient).toHaveBeenCalledWith(
    client.id,
    { email: null, city: 'Nouvelle ville' },
    expect.any(AbortSignal),
  );
  expect(container.textContent).toContain('Les contrats signés conservent');
});
test('saving an unchanged edit avoids an empty PATCH', async () => {
  await act(async () => root.render(<ClientForm key="edit" client={client} />));
  await press('Enregistrer');
  expect(api.editClient).not.toHaveBeenCalled();
  expect(navigation.replace).toHaveBeenCalledWith(`/clients/${client.id}`);
});
test('session disposal clears current/baseline draft and ignores late duplicate responses', async () => {
  let finish!: (value: unknown) => void;
  let signal!: AbortSignal;
  api.createClient.mockImplementation((_input, requestSignal) => {
    signal = requestSignal;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  await input('Nom', 'Soleil');
  await press('Enregistrer');
  await act(async () => environment.clearMemory());
  expect(signal.aborted).toBe(true);
  expect(
    container.querySelector<HTMLInputElement>('input[aria-label="Nom"]')!.value,
  ).toBe('');
  await act(async () =>
    finish({ outcome: 'duplicates', candidates: [client] }),
  );
  expect(document.body.textContent).not.toContain('Clients similaires');
  expect(navigation.replace).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});

test('a rejected create-anyway confirmation shows an alert inside the window and keeps the draft', async () => {
  api.createClient
    .mockResolvedValueOnce({ outcome: 'duplicates', candidates: [client] })
    .mockRejectedValueOnce(new ApiError('request'));
  await input('Nom', 'Soleil');
  await press('Enregistrer');
  await press('Créer quand même');
  const modal = document.querySelector<HTMLElement>(
    '[data-testid="client-duplicates-scrim"]',
  )!;
  expect(modal.querySelector('[role="alert"]')!.textContent).toBe(
    'Impossible de charger ou d’enregistrer le client. Réessayez.',
  );
  expect(navigation.replace).not.toHaveBeenCalled();
  await press('Revenir au formulaire');
  expect(
    container.querySelector<HTMLInputElement>('input[aria-label="Nom"]')!.value,
  ).toBe('Soleil');
});
test('numeric dates are formatted on input, prefilled dates can be replaced and cleared to null', async () => {
  await act(async () => root.render(<ClientForm key="edit" client={client} />));
  await input('Date de naissance', '01011990');
  expect(
    container.querySelector<HTMLInputElement>(
      'input[aria-label="Date de naissance"]',
    )!.value,
  ).toBe('01/01/1990');
  await input('Permis délivré le', '');
  api.editClient.mockResolvedValue({
    ...client,
    birthDate: '1990-01-01',
    licenceIssuedOn: null,
  });
  await press('Enregistrer');
  expect(api.editClient).toHaveBeenCalledWith(
    client.id,
    { birthDate: '1990-01-01', licenceIssuedOn: null },
    expect.any(AbortSignal),
  );
});
