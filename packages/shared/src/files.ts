import { z } from 'zod';

export const uploadKindSchema = z.enum([
  'reference_photo',
  'damage_photo',
  'dashboard_photo',
  'client_document',
  'vehicle_document',
]);
export type UploadKind = z.infer<typeof uploadKindSchema>;
export const fileTypeSchema = z.enum([
  'image/jpeg',
  'image/png',
  'application/pdf',
]);
export type FileType = z.infer<typeof fileTypeSchema>;
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export function uploadLimit(kind: UploadKind) {
  return kind.endsWith('_photo') ? PHOTO_MAX_BYTES : DOCUMENT_MAX_BYTES;
}
const photoDeclaration = {
  contentType: z.literal('image/jpeg'),
  size: z.number().int().positive().max(PHOTO_MAX_BYTES),
};
const documentDeclaration = {
  contentType: fileTypeSchema,
  size: z.number().int().positive().max(DOCUMENT_MAX_BYTES),
};
export const requestUploadSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('reference_photo'), ...photoDeclaration }),
  z.strictObject({ kind: z.literal('damage_photo'), ...photoDeclaration }),
  z.strictObject({ kind: z.literal('dashboard_photo'), ...photoDeclaration }),
  z.strictObject({
    kind: z.literal('client_document'),
    ...documentDeclaration,
  }),
  z.strictObject({
    kind: z.literal('vehicle_document'),
    ...documentDeclaration,
  }),
]);
export type RequestUpload = z.infer<typeof requestUploadSchema>;
export const fileIdSchema = z.strictObject({ id: z.uuid() });
export const fileQuerySchema = z.strictObject({});
export const uploadLinkSchema = z.strictObject({
  id: z.uuid(),
  url: z.url(),
  contentType: fileTypeSchema,
  expiresIn: z.number().int().positive().max(300),
});
export const verifiedUploadSchema = z.strictObject({
  id: z.uuid(),
  size: z.number().int().positive().max(DOCUMENT_MAX_BYTES),
  contentType: fileTypeSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export const downloadLinkSchema = z.strictObject({
  url: z.url(),
  expiresIn: z.number().int().positive().max(300),
});
