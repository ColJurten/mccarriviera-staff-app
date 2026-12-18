import { expect, test } from 'vitest';
import { initialFields, validateVehicleForm } from '../src/vehicles/form';
import type { Vehicle } from '@mccarriviera/shared';
const fields = () => ({
  ...initialFields(),
  plate: ' ab-123-cd ',
  makeModel: 'Évasion synthétique',
  currentKm: '0',
  currentFuel: '8',
});
test('validates without transforming plate spelling and supplies the default fuel type', () => {
  const result = validateVehicleForm(fields());
  expect(result.errors).toEqual({});
  expect(result.input).toMatchObject({
    plate: ' ab-123-cd ',
    currentKm: 0,
    currentFuel: 8,
    fuelType: 'unleaded_95',
    colour: null,
    notes: null,
  });
});
test.each([
  ['plate', ''],
  ['plate', ' - '],
  ['plate', 'A'.repeat(21)],
  ['makeModel', '  '],
  ['makeModel', 'A'.repeat(81)],
  ['colour', 'A'.repeat(81)],
  ['notes', 'A'.repeat(501)],
  ['currentKm', ''],
  ['currentKm', '-1'],
  ['currentKm', '0.5'],
  ['currentKm', '1e3'],
  ['currentKm', '2147483648'],
  ['currentFuel', ''],
  ['currentFuel', '-1'],
  ['currentFuel', '9'],
  ['currentFuel', '2.5'],
] as const)('rejects invalid %s value %#', (key, value) => {
  expect(
    validateVehicleForm({ ...fields(), [key]: value }).errors[key],
  ).toBeDefined();
});
test('accepts each maximum and both fuel boundaries', () => {
  for (const fuel of ['0', '8'])
    expect(
      validateVehicleForm({
        ...fields(),
        plate: 'A'.repeat(20),
        makeModel: 'A'.repeat(80),
        colour: 'A'.repeat(80),
        notes: 'A'.repeat(500),
        currentKm: '2147483647',
        currentFuel: fuel,
      }).errors,
    ).toEqual({});
});
test('rented edits omit km/fuel entirely even if stale fields are invalid', () => {
  const vehicle = { status: 'rented' } as Vehicle;
  const result = validateVehicleForm(
    { ...fields(), currentKm: '', currentFuel: '99' },
    vehicle,
  );
  expect(result.errors).toEqual({});
  expect(result.input).not.toHaveProperty('currentKm');
  expect(result.input).not.toHaveProperty('currentFuel');
});

test('new fuel level requires an explicit value while edits retain the recorded level', () => {
  expect(initialFields()).toMatchObject({
    fuelType: 'unleaded_95',
    currentFuel: '',
  });
  expect(
    validateVehicleForm({
      ...fields(),
      currentFuel: initialFields().currentFuel,
    }).errors.currentFuel,
  ).toBe('vehicle.invalidFuel');
  expect(initialFields({ currentFuel: 0 } as Vehicle).currentFuel).toBe('0');
});
