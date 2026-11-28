import { sql, type Kysely, type Transaction } from 'kysely';
import {
  fileIdSchema,
  uploadLimit,
  type UploadKind,
} from '@mccarriviera/shared';
import type { DB } from './db/generated.js';
import type { Storage, FileBucket } from './storage.js';
import { FileFailure, lockUpload } from './uploads.js';

export interface FileUpload {
  uploadId: string;
  expectedKind: UploadKind;
  finalKey: string;
  recordId: string;
}
export interface FiledUpload {
  uploadId: string;
  recordId: string;
  table: 'photos' | 'client_documents' | 'vehicle_documents';
  bucket: FileBucket;
  storagePath: string;
  size: number;
  sha256: string;
  contentType: string;
}
function validFinalKey(input: FileUpload, contentType: string) {
  if (!fileIdSchema.safeParse({ id: input.recordId }).success) return false;
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  const extension =
    contentType === 'image/jpeg'
      ? 'jpg'
      : contentType === 'image/png'
        ? 'png'
        : 'pdf';
  const parent = {
    reference_photo: `vehicles/${uuid}/baselines/${uuid}`,
    damage_photo: `damages/${uuid}`,
    dashboard_photo: `inspections/${uuid}`,
    client_document: `clients/${uuid}`,
    vehicle_document: `vehicles/${uuid}/documents`,
  }[input.expectedKind];
  return new RegExp(`^${parent}/${input.recordId}\\.${extension}$`).test(
    input.finalKey,
  );
}
function destination(kind: UploadKind): {
  bucket: FileBucket;
  table: 'photos' | 'client_documents' | 'vehicle_documents';
} {
  if (kind === 'client_document')
    return { bucket: 'client-documents', table: 'client_documents' };
  if (kind === 'vehicle_document')
    return { bucket: 'vehicle-documents', table: 'vehicle_documents' };
  return { bucket: 'condition-photos', table: 'photos' };
}

// Feature routes call this inside their actor-attributed transaction, then write
// the consumer rows from the returned metadata. Keys/record IDs are server-owned
// and fresh on each attempt. Never pass request-provided paths into this module.
export function createUploadFiler(db: Kysely<DB>, storage: Storage) {
  return async (
    trx: Transaction<DB>,
    staffId: string,
    inputs: FileUpload[],
  ) => {
    const { rows } = await sql<{
      actor: string;
    }>`select nullif(current_setting('app.actor_id', true), '') as actor`.execute(
      trx,
    );
    if (rows[0]?.actor !== staffId)
      throw new FileFailure(409, 'upload_unavailable');
    if (new Set(inputs.map((input) => input.uploadId)).size !== inputs.length)
      throw new FileFailure(409, 'upload_unavailable');
    const sorted = [...inputs].sort((a, b) =>
      a.uploadId.localeCompare(b.uploadId),
    );
    const locked = [];
    for (const input of sorted) {
      const upload = await lockUpload(trx, input.uploadId, staffId);
      if (
        !upload.verified_at ||
        upload.kind !== input.expectedKind ||
        !upload.sha256 ||
        !upload.verified_size
      )
        throw new FileFailure(409, 'upload_unavailable');
      if (!validFinalKey(input, upload.verified_type!))
        throw new FileFailure(400, 'invalid_file_key');
      locked.push({ input, upload, ...destination(input.expectedKind) });
    }
    // Serialize attempts to the same destination, including attempts that later
    // roll back. The storage existence check also refuses an orphan's key.
    for (const key of locked
      .map(({ bucket, input }) => `${bucket}/${input.finalKey}`)
      .sort())
      await sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`.execute(
        trx,
      );
    const files: FiledUpload[] = [];
    for (const { input, upload, bucket, table } of locked) {
      const source = await storage.inspectIncoming(
        upload.incoming_key,
        uploadLimit(input.expectedKind),
      );
      if (
        source.sha256 !== upload.sha256 ||
        source.size !== upload.verified_size ||
        source.contentType !== upload.verified_type
      )
        throw new FileFailure(409, 'upload_changed');
      await storage.copyIncoming(
        upload.incoming_key,
        bucket,
        input.finalKey,
        source.etag,
        source.contentType!,
      );
      // Verify the copied snapshot as well: even a store ignoring the ETag
      // precondition cannot turn a concurrently replayed PUT into evidence.
      const filed = await storage.inspectFiled(
        bucket,
        input.finalKey,
        uploadLimit(input.expectedKind),
      );
      if (
        filed.sha256 !== upload.sha256 ||
        filed.size !== upload.verified_size ||
        filed.contentType !== upload.verified_type
      )
        throw new FileFailure(409, 'upload_changed');
      await sql`select use_upload(${input.uploadId}::uuid, ${input.expectedKind}::text, ${table}::text, ${input.recordId}::uuid)`.execute(
        trx,
      );
      files.push({
        uploadId: input.uploadId,
        recordId: input.recordId,
        table,
        bucket,
        storagePath: input.finalKey,
        size: upload.verified_size,
        sha256: upload.sha256,
        contentType: upload.verified_type!,
      });
    }
    return {
      files,
      async cleanup() {
        // Read through the outer pool, not trx: this sees use markers only after
        // commit and cannot delete the source when a caller rolls back.
        for (const file of files) {
          const committed = await db
            .selectFrom('uploads')
            .select('incoming_key')
            .where('id', '=', file.uploadId)
            .where('used_by_id', '=', file.recordId)
            .where('used_by_table', '=', file.table)
            .where('used_at', 'is not', null)
            .executeTakeFirst();
          if (!committed) throw new FileFailure(409, 'upload_not_committed');
        }
        const outcomes = await Promise.allSettled(
          files.map((file) => storage.deleteIncoming(file.uploadId)),
        );
        return {
          pending: outcomes.filter((outcome) => outcome.status === 'rejected')
            .length,
        };
      },
    };
  };
}
