// R-03: the original home address is street, postcode and city. Model-template
// additions (including country) remain optional under US-031.
export const departRequiredClientFields = [
  'firstName',
  'lastName',
  'street',
  'postcode',
  'city',
  'licenceNumber',
  'birthDate',
  'idDocNumber',
] as const;

export type DepartRequiredClientField =
  (typeof departRequiredClientFields)[number];

export function missingDepartClientFields(
  client: Partial<Record<DepartRequiredClientField, string | null>>,
): DepartRequiredClientField[] {
  return departRequiredClientFields.filter((field) => !client[field]?.trim());
}
