import { expect, test } from 'vitest';
import {
  requestUploadSchema,
  PHOTO_MAX_BYTES,
  DOCUMENT_MAX_BYTES,
  uploadKindSchema,
  fileTypeSchema,
} from './files.js';

test('kind/type matrix and exact byte limits', () => {
  for (const kind of uploadKindSchema.options)
    for (const contentType of fileTypeSchema.options) {
      const photo = kind.endsWith('_photo');
      const limit = photo ? PHOTO_MAX_BYTES : DOCUMENT_MAX_BYTES;
      expect(
        requestUploadSchema.safeParse({ kind, contentType, size: limit })
          .success,
      ).toBe(!photo || contentType === 'image/jpeg');
      expect(
        requestUploadSchema.safeParse({ kind, contentType, size: limit + 1 })
          .success,
      ).toBe(false);
      expect(
        requestUploadSchema.safeParse({ kind, contentType, size: 0 }).success,
      ).toBe(false);
    }
});
test('request never accepts caller keys, buckets, names or unsupported types', () => {
  const input = {
    kind: 'client_document',
    contentType: 'application/pdf',
    size: 12,
  };
  for (const field of ['bucket', 'key', 'filename', 'id'])
    expect(
      requestUploadSchema.safeParse({ ...input, [field]: 'synthetic' }).success,
    ).toBe(false);
  for (const contentType of [
    'image/heic',
    'text/html',
    'IMAGE/JPEG',
    'image/jpeg; charset=utf-8',
  ])
    expect(
      requestUploadSchema.safeParse({ ...input, contentType }).success,
    ).toBe(false);
});
