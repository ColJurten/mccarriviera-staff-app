import { expect, test } from 'vitest';
import {
  createVehicleSchema,
  editVehicleSchema,
  vehicleListQuerySchema,
} from '../src/vehicles.js';

const valid = {
  plate: ' AB-123-CD ',
  makeModel: 'Synthetic car',
  currentKm: 0,
  currentFuel: 8,
};
test('create preserves entered plate separators, capitalizes and defaults only fuel type', () => {
  expect(createVehicleSchema.parse({ ...valid, plate: ' ab-123-cd ' })).toEqual(
    {
      ...valid,
      fuelType: 'unleaded_95',
    },
  );
  expect(editVehicleSchema.parse({ notes: null })).toEqual({ notes: null });
  for (const currentFuel of [0, 8])
    expect(
      createVehicleSchema.safeParse({ ...valid, currentFuel }).success,
    ).toBe(true);
  expect(
    createVehicleSchema.safeParse({
      ...valid,
      plate: 'X'.repeat(20),
      makeModel: 'X'.repeat(80),
      colour: 'X'.repeat(80),
      notes: 'X'.repeat(500),
      currentKm: 2147483647,
    }).success,
  ).toBe(true);
});
test('create and edit reject unknown fields, blanks and invalid numbers or lengths', () => {
  for (const replacement of [
    { plate: '' },
    { plate: ' - ' },
    { plate: 'X'.repeat(21) },
    { makeModel: '' },
    { makeModel: '  ' },
    { makeModel: 'X'.repeat(81) },
    { colour: 'X'.repeat(81) },
    { notes: 'X'.repeat(501) },
    { fuelType: 'petrol' },
    { fuelType: null },
    { currentKm: -1 },
    { currentKm: 1.1 },
    { currentKm: 2147483648 },
    { currentKm: null },
    { currentKm: '1' },
    { currentFuel: -1 },
    { currentFuel: 9 },
    { currentFuel: 0.5 },
    { currentFuel: null },
    { status: 'available' },
    { createdBy: 'synthetic' },
  ]) {
    expect(
      createVehicleSchema.safeParse({ ...valid, ...replacement }).success,
      JSON.stringify(replacement),
    ).toBe(false);
    expect(
      editVehicleSchema.safeParse(replacement).success,
      JSON.stringify(replacement),
    ).toBe(false);
  }
  for (const field of [
    'plate',
    'makeModel',
    'currentKm',
    'currentFuel',
  ] as const) {
    const partial: Record<string, unknown> = { ...valid };
    delete partial[field];
    expect(createVehicleSchema.safeParse(partial).success).toBe(false);
  }
  expect(editVehicleSchema.safeParse({}).success).toBe(false);
  expect(editVehicleSchema.safeParse({ notes: undefined }).success).toBe(false);
});
test('list query has bounded pagination, explicit enums and strict keys', () => {
  expect(vehicleListQuerySchema.parse({})).toEqual({
    search: '',
    status: 'all',
    sort: 'default',
    direction: 'asc',
    page: 1,
    pageSize: 25,
  });
  expect(
    vehicleListQuerySchema.parse({ page: '2', pageSize: '100' }).page,
  ).toBe(2);
  for (const query of [
    { page: '0' },
    { page: '-1' },
    { page: '1.1' },
    { page: '1000001' },
    { pageSize: '0' },
    { pageSize: '101' },
    { page: 'abc' },
    { status: 'unknown' },
    { sort: 'unknown' },
    { direction: 'up' },
    { search: 'X'.repeat(81) },
    { extra: 'unknown' },
  ])
    expect(vehicleListQuerySchema.safeParse(query).success).toBe(false);
});
