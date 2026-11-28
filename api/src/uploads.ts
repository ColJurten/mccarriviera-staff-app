import { randomUUID } from 'node:crypto';
import { sql, type Kysely, type Transaction, type Selectable } from 'kysely';
import {
  requestUploadSchema,
  uploadLimit,
  type RequestUpload,
  type UploadKind,
  type FileType,
  type ErrorCode,
} from '@mccarriviera/shared';
import type { DB, Uploads as UploadRow } from './db/generated.js';
import { withActor } from './db.js';
import { InvalidStoredFile, LINK_SECONDS, type Storage } from './storage.js';

export class FileFailure extends Error {
  constructor(
    public readonly status: 400 | 404 | 409 | 503,
    public readonly code: ErrorCode,
  ) {
    super(code);
  }
}
export async function lockUpload(
  trx: Transaction<DB>,
  id: string,
  staffId: string,
) {
  const row = (
    await sql<
      Selectable<UploadRow>
    >`select * from lock_upload(${id}::uuid)`.execute(trx)
  ).rows[0];
  if (!row || row.created_by !== staffId)
    throw new FileFailure(404, 'not_found');
  const { rows } = await sql<{
    expired: boolean;
  }>`select ${row.created_at}::timestamptz <= clock_timestamp() - interval '24 hours' as expired`.execute(
    trx,
  );
  if (row.rejected_at || row.used_at || rows[0]!.expired)
    throw new FileFailure(409, 'upload_unavailable');
  return row;
}
export function createUploads(db: Kysely<DB>, storage: Storage) {
  return {
    async request(staffId: string, input: RequestUpload) {
      const parsed = requestUploadSchema.safeParse(input);
      if (!parsed.success) throw new FileFailure(400, 'invalid_request');
      const id = randomUUID();
      // Sign before the transaction so a signing failure leaves no unusable row.
      const url = await storage.signIncomingPut(id, parsed.data.contentType);
      await withActor(db, staffId, (trx) =>
        trx
          .insertInto('uploads')
          .values({
            id,
            created_by: staffId,
            kind: parsed.data.kind,
            declared_type: parsed.data.contentType,
            declared_size: parsed.data.size,
            incoming_key: id,
          })
          .execute(),
      );
      return {
        id,
        url,
        contentType: parsed.data.contentType,
        expiresIn: LINK_SECONDS,
      };
    },
    async confirm(staffId: string, id: string) {
      const result = await withActor(db, staffId, async (trx) => {
        const row = await lockUpload(trx, id, staffId);
        if (row.verified_at) throw new FileFailure(409, 'upload_unavailable');
        let metadata;
        try {
          metadata = await storage.inspectIncoming(
            row.incoming_key,
            uploadLimit(row.kind as UploadKind),
          );
        } catch (error) {
          if (!(error instanceof InvalidStoredFile)) {
            if (
              (error as { $metadata?: { httpStatusCode?: number } }).$metadata
                ?.httpStatusCode === 404
            )
              throw new FileFailure(409, 'upload_missing');
            throw error;
          }
        }
        if (
          !metadata ||
          metadata.size !== row.declared_size ||
          metadata.contentType !== row.declared_type
        ) {
          await sql`select reject_upload(${id}::uuid)`.execute(trx);
          return null;
        }
        await sql`select verify_upload(${id}::uuid, ${metadata.size}::integer, ${metadata.contentType}::text, ${metadata.sha256}::text)`.execute(
          trx,
        );
        return {
          id,
          size: metadata.size,
          contentType: metadata.contentType as FileType,
          sha256: metadata.sha256,
        };
      });
      if (!result) {
        // Rejection must commit before throwing the HTTP refusal. Failed deletion
        // is retried by incoming's lifecycle; the upload remains unusable.
        await storage.deleteIncoming(id).catch(() => {});
        throw new FileFailure(400, 'upload_rejected');
      }
      return result;
    },
  };
}
export type Uploads = ReturnType<typeof createUploads>;
