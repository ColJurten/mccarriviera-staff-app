import { expect, test, vi } from 'vitest';
import {
  age,
  formatDate,
  initialFields,
  parseDate,
  validateClientForm,
} from '../src/clients/form';
import { client } from './client-fixture';

test('minimal client requires only last name and rejects blank names', () => {
  expect(validateClientForm(initialFields()).errors).toHaveProperty('lastName');
  const fields = { ...initialFields(), lastName: 'Soleil' };
  expect(validateClientForm(fields)).toEqual({
    errors: {},
    input: { lastName: 'Soleil' },
    unchanged: false,
  });
  expect(
    validateClientForm({ ...fields, lastName: '  ' }).errors,
  ).toHaveProperty('lastName');
});
test.each([
  '29/02/2023',
  '31/04/2020',
  '00/12/2020',
  '01/13/2020',
  '1/01/2020',
  '01/01/0000',
  '2020-01-01',
])('rejects invalid calendar input %s', (value) => {
  expect(parseDate(value)).toBeNull();
  expect(
    validateClientForm({ ...initialFields(client), licenceIssuedOn: value })
      .errors.licenceIssuedOn,
  ).toBe('client.invalidDate');
});
test('calendar-only dates preserve leap day and low years independently of timezone', () => {
  for (const [typed, iso] of [
    ['29/02/2000', '2000-02-29'],
    ['01/01/0001', '0001-01-01'],
    ['31/12/2020', '2020-12-31'],
  ]) {
    expect(parseDate(typed!)).toBe(iso);
    expect(formatDate(iso!)).toBe(typed);
  }
  const fields = initialFields(client);
  expect(fields.birthDate).toBe('29/02/2000');
  expect(validateClientForm(fields).input).toMatchObject({
    birthDate: client.birthDate,
    idDocExpiresOn: client.idDocExpiresOn,
  });
});
test('birth validation uses UTC today; age has no licence or young-driver rule', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-18T23:59:59Z'));
  try {
    const fields = {
      ...initialFields(),
      lastName: 'Soleil',
      birthDate: '18/12/2026',
    };
    expect(validateClientForm(fields).errors).toEqual({});
    expect(
      validateClientForm({ ...fields, birthDate: '19/12/2026' }).errors
        .birthDate,
    ).toBe('client.futureBirth');
    expect(age('2000-12-18')).toBe(26);
    expect(age('2000-12-19')).toBe(25);
    expect(age('2026-12-18')).toBe(0);
    expect(age('2000-02-29', '2025-02-28')).toBe(24);
    expect(age('2000-02-29', '2025-03-01')).toBe(25);
  } finally {
    vi.useRealTimers();
  }
});
test.each([
  ['lastName', 81],
  ['firstName', 81],
  ['phone', 41],
  ['localPhone', 41],
  ['street', 81],
  ['idDocNumber', 81],
  ['licenceNumber', 81],
  ['localAddress', 81],
] as const)('checks shared %s length boundary', (key, over) => {
  const fields = {
    ...initialFields(),
    lastName: 'Soleil',
    [key]: 'a'.repeat(over - 1),
  };
  expect(validateClientForm(fields).errors).toEqual({});
  expect(
    validateClientForm({ ...fields, [key]: 'a'.repeat(over) }).errors[key],
  ).toBe('client.invalidField');
});
test('validates e-mail, choices, and sends only changed values including explicit null clears', () => {
  const baseline = initialFields(client);
  expect(validateClientForm({ ...baseline, email: 'bad' }).errors.email).toBe(
    'client.invalidField',
  );
  expect(
    validateClientForm({ ...baseline, title: 'invalid' }).errors.title,
  ).toBe('client.invalidField');
  expect(
    validateClientForm({ ...baseline, idDocType: 'invalid' }).errors.idDocType,
  ).toBe('client.invalidField');
  expect(validateClientForm(baseline, baseline).unchanged).toBe(true);
  expect(
    validateClientForm(
      {
        ...baseline,
        email: '',
        birthDate: '',
        title: '',
        city: 'Nouvelle ville',
      },
      baseline,
    ),
  ).toEqual({
    errors: {},
    unchanged: false,
    input: {
      email: null,
      birthDate: null,
      title: null,
      city: 'Nouvelle ville',
    },
  });
});
