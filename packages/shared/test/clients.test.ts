import { afterEach, expect, test, vi } from 'vitest';
import {
  createClientSchema,
  editClientSchema,
  clientSchema,
  clientListQuerySchema,
  clientIdSchema,
  clientEmptyQuerySchema,
  clientDetailSchema,
  clientDuplicateWarningSchema,
} from '../src/index.js';

afterEach(() => vi.useRealTimers());
const id = '11111111-1111-4111-8111-111111111111';
const fields = {
  title: 'mme',
  firstName: 'Alex',
  lastName: 'Invented',
  email: 'alex@example.test',
  phone: 'SYN-PHONE',
  street: '1 Imaginary Street',
  line2: 'Apartment 2',
  postcode: '00000',
  city: 'Fictionville',
  stateRegion: 'Imaginary region',
  country: 'Imaginary country',
  localAddress: '2 Imaginary Street',
  localPhone: 'SYN-LOCAL',
  birthDate: '2000-02-29',
  birthPlaceOrCountry: 'Fictionland',
  licenceNumber: 'SYN-LICENCE',
  licenceIssuedOn: '2020-01-01',
  licenceExpiresOn: '2035-01-01',
  idDocType: 'passport',
  idDocNumber: 'SYN-ID',
  idDocCountry: 'Fictionland',
  idDocIssuedOn: '2021-01-01',
  idDocExpiresOn: '2031-01-01',
};
test('only a nonblank last name is required and optional fields can be cleared', () => {
  expect(createClientSchema.parse({ lastName: ' Invented ' })).toEqual({
    lastName: ' Invented ',
    confirmDuplicates: false,
  });
  expect(createClientSchema.parse(fields)).toEqual({
    ...fields,
    confirmDuplicates: false,
  });
  for (const [key] of Object.entries(fields).filter(
    ([key]) => key !== 'lastName',
  ))
    expect(editClientSchema.parse({ [key]: null })).toEqual({ [key]: null });
  for (const input of [
    {},
    { lastName: null },
    { lastName: '' },
    { lastName: ' \t' },
    { lastName: 'Invented', extra: 'private' },
  ])
    expect(createClientSchema.safeParse(input).success).toBe(false);
  for (const input of [
    {},
    { lastName: undefined },
    { confirmDuplicates: true },
    { createdBy: id },
  ])
    expect(editClientSchema.safeParse(input).success).toBe(false);
});
test('every string length matches the database on create and edit', () => {
  const email254 = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(56)}.test`;
  expect(email254.length).toBe(254);
  for (const key of [
    'firstName',
    'lastName',
    'street',
    'line2',
    'postcode',
    'city',
    'stateRegion',
    'country',
    'localAddress',
    'birthPlaceOrCountry',
    'licenceNumber',
    'idDocNumber',
    'idDocCountry',
    'phone',
    'localPhone',
    'email',
  ]) {
    const limit =
      key === 'email' ? 254 : key === 'phone' || key === 'localPhone' ? 40 : 80;
    const atLimit = key === 'email' ? email254 : 'é'.repeat(limit);
    for (const schema of [createClientSchema, editClientSchema]) {
      expect(
        schema.safeParse({ lastName: 'Invented', [key]: atLimit }).success,
        key,
      ).toBe(true);
      expect(
        schema.safeParse({ lastName: 'Invented', [key]: atLimit + 'x' })
          .success,
        key,
      ).toBe(false);
    }
  }
});
test('real ISO calendar dates and enums are validated; future births are rejected only on input', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-03-01T10:00:00Z'));
  for (const schema of [createClientSchema, editClientSchema]) {
    for (const value of [
      '2026-03-02',
      '0000-01-01',
      '2025-02-29',
      '2000-02-30',
      '2000-13-01',
      '01/01/2000',
    ])
      expect(
        schema.safeParse({ lastName: 'Invented', birthDate: value }).success,
      ).toBe(false);
    expect(
      schema.safeParse({ lastName: 'Invented', birthDate: '2026-03-01' })
        .success,
    ).toBe(true);
    expect(
      schema.safeParse({ lastName: 'Invented', birthDate: '2000-02-29' })
        .success,
    ).toBe(true);
    for (const key of [
      'licenceIssuedOn',
      'licenceExpiresOn',
      'idDocIssuedOn',
      'idDocExpiresOn',
    ])
      for (const value of ['2025-02-29', '0000-01-01'])
        expect(
          schema.safeParse({ lastName: 'Invented', [key]: value }).success,
        ).toBe(false);
    for (const input of [
      { title: 'mr' },
      { idDocType: 'licence' },
      { email: 'invalid' },
      { lastName: 123 },
    ])
      expect(schema.safeParse({ lastName: 'Invented', ...input }).success).toBe(
        false,
      );
  }
  expect(
    clientSchema.safeParse({
      ...fields,
      id,
      createdBy: id,
      createdAt: '2026-01-01T00:00:00Z',
      birthDate: '2026-03-02',
    }).success,
  ).toBe(true);
  expect(
    createClientSchema.safeParse({
      lastName: 'Invented',
      confirmDuplicates: 'true',
    }).success,
  ).toBe(false);
});
test('query defaults, bounds, UUIDs and strict empty queries', () => {
  expect(clientListQuerySchema.parse({})).toEqual({
    search: '',
    page: 1,
    pageSize: 25,
  });
  expect(
    clientListQuerySchema.parse({
      search: ' Alex ',
      page: '2',
      pageSize: '100',
    }),
  ).toEqual({ search: 'Alex', page: 2, pageSize: 100 });
  for (const input of [
    { page: 0 },
    { page: 1000001 },
    { page: 1.5 },
    { pageSize: 0 },
    { pageSize: 101 },
    { search: ['a', 'b'] },
    { search: 'x'.repeat(162) },
    { other: 'x' },
  ])
    expect(clientListQuerySchema.safeParse(input).success).toBe(false);
  expect(clientIdSchema.safeParse({ id }).success).toBe(true);
  expect(clientIdSchema.safeParse({ id: 'invalid' }).success).toBe(false);
  expect(clientEmptyQuerySchema.safeParse({ extra: 'x' }).success).toBe(false);
});
test('future document/history collections have concrete usable item contracts', () => {
  const detail = {
    ...fields,
    id,
    createdBy: id,
    createdAt: '2026-01-01T00:00:00Z',
    missingDepartFields: [],
    documents: [
      {
        id,
        type: 'passport',
        label: null,
        createdAt: '2026-01-01T00:00:00Z',
        sizeBytes: 120,
      },
    ],
    rentalHistory: [
      {
        id,
        number: 'MCR-2026-0001',
        vehicle: { id, plate: 'SYN-001', makeModel: 'Synthetic vehicle' },
        departureAt: '2026-01-01T10:00:00Z',
        plannedReturn: '2026-01-02T10:00:00Z',
        returnedAt: null,
        status: 'active',
      },
    ],
  };
  expect(clientDetailSchema.parse(detail)).toEqual(detail);
  expect(
    clientDetailSchema.safeParse({
      ...detail,
      documents: [{ ...detail.documents[0], storagePath: 'private' }],
    }).success,
  ).toBe(false);
  expect(
    clientDetailSchema.safeParse({ ...detail, rentalHistory: [{}] }).success,
  ).toBe(false);
  expect(
    clientDuplicateWarningSchema.safeParse({
      outcome: 'duplicates',
      candidates: [],
    }).success,
  ).toBe(false);
});
