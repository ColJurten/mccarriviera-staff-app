import { expect, test } from 'vitest';
import {
  departRequiredClientFields,
  missingDepartClientFields,
} from '../src/index.js';

const complete = {
  firstName: 'Alex',
  lastName: 'Invented',
  street: '1 Imaginary Street',
  postcode: '00000',
  city: 'Fictionville',
  licenceNumber: 'SYN-LICENCE',
  birthDate: '2000-02-29',
  idDocNumber: 'SYN-ID',
};
test('R-03 reports each missing required field in stable order without requiring model additions', () => {
  expect(missingDepartClientFields(complete)).toEqual([]);
  expect(missingDepartClientFields({})).toEqual(departRequiredClientFields);
  for (const field of departRequiredClientFields) {
    for (const value of [null, undefined, '', ' \t\n']) {
      const input = { ...complete };
      if (value === undefined)
        delete (input as Partial<typeof complete>)[field];
      else Object.assign(input, { [field]: value });
      expect(missingDepartClientFields(input)).toEqual([field]);
    }
  }
  expect(
    missingDepartClientFields({ ...complete, firstName: ' Alex ' }),
  ).toEqual([]);
});
