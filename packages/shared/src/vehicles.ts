import { z } from 'zod';

export const vehicleStatusSchema = z.enum([
  'available',
  'rented',
  'maintenance',
  'archived',
]);
export const vehicleFuelTypeSchema = z.enum([
  'unleaded_95',
  'unleaded_98',
  'diesel',
  'electric',
  'hybrid',
  'lpg',
  'other',
]);
const km = z.number().int().min(0).max(2147483647);
const fuel = z.number().int().min(0).max(8);
const plate = z
  .string()
  .toUpperCase()
  .min(1)
  .max(20)
  .refine((value) => value.replace(/[ -]/g, '').trim().length > 0);
const fields = {
  plate,
  makeModel: z
    .string()
    .min(1)
    .max(80)
    .refine((value) => !!value.trim()),
  colour: z.string().max(80).nullable(),
  fuelType: vehicleFuelTypeSchema,
  currentKm: km,
  currentFuel: fuel,
  notes: z.string().max(500).nullable(),
};
export const createVehicleSchema = z.strictObject({
  ...fields,
  colour: fields.colour.optional(),
  notes: fields.notes.optional(),
  fuelType: fields.fuelType.default('unleaded_95'),
});
export const editVehicleSchema = z
  .strictObject(fields)
  .partial()
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined),
    {
      message: 'At least one vehicle field is required',
    },
  );
export const vehicleIdSchema = z.strictObject({ id: z.uuid() });
export const vehicleEmptyQuerySchema = z.strictObject({});
export const vehicleListQuerySchema = z.strictObject({
  search: z.string().trim().max(80).default(''),
  status: z.enum(['all', ...vehicleStatusSchema.options]).default('all'),
  sort: z
    .enum(['default', 'plate', 'model', 'status', 'plannedReturn'])
    .default('default'),
  direction: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export const vehicleSchema = z.strictObject({
  ...fields,
  id: z.uuid(),
  status: vehicleStatusSchema,
  createdAt: z.iso.datetime(),
  createdBy: z.uuid(),
});
export const vehicleListItemSchema = z.strictObject({
  id: z.uuid(),
  plate,
  makeModel: fields.makeModel,
  currentKm: km,
  status: vehicleStatusSchema,
  hasReferenceSet: z.boolean(),
  renterName: z.string().nullable(),
  plannedReturn: z.iso.datetime().nullable(),
});
export const vehicleListSchema = z.strictObject({
  items: z.array(vehicleListItemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive().max(100),
});
export const vehicleReferenceSchema = z.strictObject({
  id: z.uuid(),
  takenAt: z.iso.datetime(),
  author: z.strictObject({ id: z.uuid(), displayName: z.string() }),
});
export const vehicleDamageSchema = z.strictObject({
  id: z.uuid(),
  status: z.enum(['open', 'repaired']),
  comment: z.string().max(500),
  foundAt: z.iso.datetime(),
  foundStage: z.enum(['departure', 'return', 'vehicle_file']),
  contractId: z.uuid().nullable(),
  photoIds: z.array(z.uuid()),
  estimateAmount: z
    .string()
    .regex(/^\d+\.\d{2}$/)
    .nullable(),
  estimateMode: z.enum(['indicative', 'billed']).nullable(),
  repairedOn: z.iso.date().nullable(),
  maintenanceId: z.uuid().nullable(),
});
export const vehicleContractSchema = z.strictObject({
  id: z.uuid(),
  number: z.string().nullable(),
  status: z.enum(['draft', 'awaiting_signature', 'active', 'closed', 'void']),
  renterName: z.string().nullable(),
  departureAt: z.iso.datetime().nullable(),
  plannedReturn: z.iso.datetime().nullable(),
  returnedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export const vehicleMaintenanceSchema = z.strictObject({
  id: z.uuid(),
  kind: z.enum(['routine', 'damage_repair', 'other']),
  description: z.string().max(500),
  startedOn: z.iso.date(),
  finishedOn: z.iso.date().nullable(),
  odometerKm: km.nullable(),
  createdAt: z.iso.datetime(),
});
export const vehicleDetailSchema = vehicleSchema.extend({
  currentReference: vehicleReferenceSchema.nullable(),
  openDamages: z.array(vehicleDamageSchema),
  repairedDamages: z.array(vehicleDamageSchema),
  activeContract: vehicleContractSchema.nullable(),
  contractHistory: z.array(vehicleContractSchema),
  maintenanceHistory: z.array(vehicleMaintenanceSchema),
});
export type CreateVehicle = z.infer<typeof createVehicleSchema>;
export type EditVehicle = z.infer<typeof editVehicleSchema>;
export type VehicleListQuery = z.infer<typeof vehicleListQuerySchema>;
export type Vehicle = z.infer<typeof vehicleSchema>;
export type VehicleList = z.infer<typeof vehicleListSchema>;
export type VehicleDetail = z.infer<typeof vehicleDetailSchema>;
