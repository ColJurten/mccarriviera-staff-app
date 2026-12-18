import { z } from 'zod';
import { departRequiredClientFields } from './client-readiness.js';

const text = z.string().max(80).nullable();
// PostgreSQL has no year zero, although the ISO string validator accepts it.
const date = z.iso
  .date()
  .refine((value) => !value.startsWith('0000-'), {
    message: 'Date year must be at least 0001',
  })
  .nullable();
const fields = {
  title: z.enum(['m', 'mme']).nullable(),
  firstName: text,
  lastName: z
    .string()
    .min(1)
    .max(80)
    .refine((value) => !!value.trim()),
  email: z.email().max(254).nullable(),
  phone: z.string().max(40).nullable(),
  street: text,
  line2: text,
  postcode: text,
  city: text,
  stateRegion: text,
  country: text,
  localAddress: text,
  localPhone: z.string().max(40).nullable(),
  birthDate: date,
  birthPlaceOrCountry: text,
  licenceNumber: text,
  licenceIssuedOn: date,
  licenceExpiresOn: date,
  idDocType: z.enum(['passport', 'id_card']).nullable(),
  idDocNumber: text,
  idDocCountry: text,
  idDocIssuedOn: date,
  idDocExpiresOn: date,
};
// Evaluate on each parse using the server's UTC calendar date. Stored records
// deliberately use the calendar-only schema, independent of the current time.
const birthDate = date.refine(
  (value) => value === null || value <= new Date().toISOString().slice(0, 10),
  { message: 'Birth date cannot be in the future' },
);
export const createClientSchema = z.strictObject({
  ...z.strictObject(fields).partial().shape,
  lastName: fields.lastName,
  birthDate: birthDate.optional(),
  confirmDuplicates: z.boolean().default(false),
});
export const editClientSchema = z
  .strictObject({ ...fields, birthDate })
  .partial()
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined),
    {
      message: 'At least one client field is required',
    },
  );
export const clientIdSchema = z.strictObject({ id: z.uuid() });
export const clientEmptyQuerySchema = z.strictObject({});
export const clientListQuerySchema = z.strictObject({
  search: z.string().trim().max(161).default(''),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export const clientSchema = z.strictObject({
  ...fields,
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  createdBy: z.uuid(),
});
export const clientListItemSchema = clientSchema.pick({
  id: true,
  firstName: true,
  lastName: true,
  birthDate: true,
  city: true,
});
export const clientListSchema = z.strictObject({
  items: z.array(clientListItemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive().max(100),
});
export const clientDuplicateWarningSchema = z.strictObject({
  outcome: z.literal('duplicates'),
  candidates: z.array(clientListItemSchema).min(1),
});
export const clientDocumentSchema = z.strictObject({
  id: z.uuid(),
  type: z.enum(['licence', 'id_card', 'passport', 'other']),
  label: text,
  createdAt: z.iso.datetime(),
  sizeBytes: z.number().int().min(1).max(10485760),
});
export const clientRentalHistoryItemSchema = z.strictObject({
  id: z.uuid(),
  number: z.string().nullable(),
  vehicle: z.strictObject({
    id: z.uuid(),
    plate: z.string(),
    makeModel: z.string(),
  }),
  departureAt: z.iso.datetime().nullable(),
  plannedReturn: z.iso.datetime().nullable(),
  returnedAt: z.iso.datetime().nullable(),
  status: z.enum(['draft', 'awaiting_signature', 'active', 'closed', 'void']),
});
export const clientDetailSchema = clientSchema.extend({
  missingDepartFields: z.array(z.enum(departRequiredClientFields)),
  documents: z.array(clientDocumentSchema),
  rentalHistory: z.array(clientRentalHistoryItemSchema),
});
export type CreateClient = z.infer<typeof createClientSchema>;
export type EditClient = z.infer<typeof editClientSchema>;
export type ClientListQuery = z.infer<typeof clientListQuerySchema>;
export type Client = z.infer<typeof clientSchema>;
export type ClientList = z.infer<typeof clientListSchema>;
export type ClientDetail = z.infer<typeof clientDetailSchema>;
export type ClientDuplicateWarning = z.infer<
  typeof clientDuplicateWarningSchema
>;
