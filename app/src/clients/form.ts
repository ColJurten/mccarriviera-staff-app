import {
  createClientSchema,
  editClientSchema,
  type Client,
  type EditClient,
} from '@mccarriviera/shared';
import type { TranslationKey } from '../i18n';

export const groups = [
  {
    title: 'client.identity',
    fields: [
      'title',
      'lastName',
      'firstName',
      'birthDate',
      'birthPlaceOrCountry',
    ],
  },
  { title: 'client.contact', fields: ['email', 'phone'] },
  {
    title: 'client.address',
    fields: ['street', 'line2', 'postcode', 'city', 'stateRegion', 'country'],
  },
  { title: 'client.local', fields: ['localAddress', 'localPhone'] },
  {
    title: 'client.licence',
    fields: ['licenceNumber', 'licenceIssuedOn', 'licenceExpiresOn'],
  },
  {
    title: 'client.document',
    fields: [
      'idDocType',
      'idDocNumber',
      'idDocCountry',
      'idDocIssuedOn',
      'idDocExpiresOn',
    ],
  },
] as const;
export type ClientField = (typeof groups)[number]['fields'][number];
export type FormFields = Record<ClientField, string>;
export const fieldLabels = Object.fromEntries(
  groups.flatMap((group) => group.fields.map((key) => [key, `client.${key}`])),
) as Record<ClientField, TranslationKey>;
export const dateFields: readonly ClientField[] = [
  'birthDate',
  'licenceIssuedOn',
  'licenceExpiresOn',
  'idDocIssuedOn',
  'idDocExpiresOn',
];
export const titleChoices = {
  '': 'client.blank',
  m: 'client.m',
  mme: 'client.mme',
} as const;
export const documentChoices = {
  '': 'client.blank',
  passport: 'client.passport',
  id_card: 'client.idCard',
} as const;
export const formatDate = (value: string | null) =>
  value ? value.split('-').reverse().join('/') : '';
// Shared by web and native numeric keypads; keep partial values editable.
export function maskDate(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)]
    .filter(Boolean)
    .join('/');
}
export function parseDate(value: string) {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return null;
  const iso = value.split('/').reverse().join('-');
  const date = new Date(`${iso}T00:00:00Z`);
  return !iso.startsWith('0000-') &&
    !Number.isNaN(date.valueOf()) &&
    date.toISOString().slice(0, 10) === iso
    ? iso
    : null;
}
export function age(
  birthDate: string,
  today = new Date().toISOString().slice(0, 10),
) {
  return (
    Number(today.slice(0, 4)) -
    Number(birthDate.slice(0, 4)) -
    Number(today.slice(5) < birthDate.slice(5))
  );
}
export function initialFields(client?: Client): FormFields {
  return Object.fromEntries(
    groups.flatMap((group) =>
      group.fields.map((key) => [
        key,
        dateFields.includes(key)
          ? formatDate(client?.[key] ?? null)
          : (client?.[key] ?? ''),
      ]),
    ),
  ) as FormFields;
}
export function validateClientForm(fields: FormFields, baseline?: FormFields) {
  const errors: Partial<Record<ClientField, TranslationKey>> = {};
  const input: Record<string, string | null> = {};
  for (const group of groups)
    for (const key of group.fields) {
      const value = key === 'email' ? fields[key].trim() : fields[key];
      if (
        baseline &&
        value === (key === 'email' ? baseline[key].trim() : baseline[key])
      )
        continue;
      if (dateFields.includes(key) && value && !parseDate(value))
        errors[key] = 'client.invalidDate';
      const converted = dateFields.includes(key)
        ? parseDate(value)
        : value.trim()
          ? value
          : null;
      if (!baseline && key !== 'lastName' && converted === null) continue;
      input[key] = converted;
    }
  const unchanged = !!baseline && !Object.keys(input).length;
  const parsed = (baseline ? editClientSchema : createClientSchema).safeParse(
    input,
  );
  if (!parsed.success && !unchanged)
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as ClientField;
      if (key in fields && (!errors[key] || issue.code === 'too_big')) {
        const limits: Record<string, TranslationKey> = {
          '40': 'client.maxPhone',
          '80': 'client.maxText',
          '254': 'client.maxEmail',
        };
        errors[key] =
          key === 'lastName' && !fields.lastName.trim()
            ? 'client.nameRequired'
            : issue.code === 'too_big'
              ? (limits[String(issue.maximum)] ?? 'client.invalidField')
              : key === 'email'
                ? 'client.invalidEmail'
                : key === 'birthDate' &&
                    input[key] &&
                    input[key] > new Date().toISOString().slice(0, 10)
                  ? 'client.futureBirth'
                  : 'client.invalidField';
      }
    }
  return { errors, input: input as EditClient, unchanged };
}
