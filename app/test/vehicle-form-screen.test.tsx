// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { VehicleForm } from '../src/vehicles/VehicleForm';
import {
  createApiEnvironment,
  type ApiEnvironment,
} from '../src/api/query-client';
import { ApiError } from '../src/api/client';
const api = vi.hoisted(() => ({
  createVehicle: vi.fn(),
  editVehicle: vi.fn(),
}));
const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
const refresh = vi.hoisted(() => vi.fn(async () => {}));
let environment: ApiEnvironment;
vi.mock('../src/api/ApiProvider', () => ({
  useApi: () => api,
  useApiEnvironment: () => ({ environment }),
}));
vi.mock('../src/vehicles/VehicleProvider', () => ({
  useFleet: () => ({ online: true, refresh }),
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
  await act(async () => root.render(<VehicleForm />));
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
async function save() {
  await act(async () => {
    Array.from(container.querySelectorAll<HTMLElement>('[role="button"]'))
      .find((button) => button.textContent === 'Enregistrer')!
      .click();
  });
}
async function valid() {
  await input('Immatriculation', 'ab 123 cd');
  await input('Marque et modèle', 'Synthétique');
  await input('Kilométrage actuel', '12');
  await input('Niveau de carburant (0 à 8)', '6');
}
test('form validates before sending and attaches a duplicate to the plate field', async () => {
  await save();
  expect(api.createVehicle).not.toHaveBeenCalled();
  expect(container.textContent).toContain('Vérifiez ce champ');
  await valid();
  api.createVehicle.mockRejectedValue(
    new ApiError('request', 'session', 409, 'vehicle_plate_exists'),
  );
  await save();
  expect(api.createVehicle).toHaveBeenCalledWith(
    expect.objectContaining({ plate: 'ab 123 cd', fuelType: 'unleaded_95' }),
    expect.any(AbortSignal),
  );
  expect(
    container.querySelector('input[aria-label="Immatriculation"]')!
      .parentElement!.parentElement!.textContent,
  ).toContain('Cette immatriculation existe déjà.');
  expect(navigation.replace).not.toHaveBeenCalled();
});
test('session disposal clears form values and rejects a late creation without navigation', async () => {
  let finish!: (value: { id: string }) => void;
  let signal!: AbortSignal;
  api.createVehicle.mockImplementation((_input, requestSignal) => {
    signal = requestSignal;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  await valid();
  await save();
  expect(api.createVehicle).toHaveBeenCalledOnce();
  await act(async () => environment.clearMemory());
  expect(signal.aborted).toBe(true);
  expect(
    container.querySelector<HTMLInputElement>(
      'input[aria-label="Immatriculation"]',
    )!.value,
  ).toBe('');
  await act(async () => finish({ id: '00000000-0000-4000-9000-000000000100' }));
  expect(navigation.replace).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
  expect(environment.queryClient.getMutationCache().getAll()).toHaveLength(0);
});
