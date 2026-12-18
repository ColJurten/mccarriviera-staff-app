import { z } from 'zod';

export const healthQuerySchema = z.strictObject({});
export const dependencyStatusSchema = z.enum(['ok', 'error']);
export const healthResponseSchema = z.strictObject({
  database: dependencyStatusSchema,
  storage: dependencyStatusSchema,
});
export const errorResponseSchema = z.strictObject({
  error: z.enum([
    'invalid_request',
    'unauthorized',
    'not_found',
    'internal_error',
    'invalid_credentials',
    'invalid_factor',
    'rate_limited',
    'files_unavailable',
    'upload_unavailable',
    'upload_missing',
    'upload_rejected',
    'upload_changed',
    'upload_not_committed',
    'invalid_file_key',
    'vehicles_unavailable',
    'clients_unavailable',
    'vehicle_plate_exists',
    'vehicle_rented',
    'vehicle_status_conflict',
  ]),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type ErrorCode = z.infer<typeof errorResponseSchema>['error'];
