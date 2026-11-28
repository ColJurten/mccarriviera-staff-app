import type { Kysely } from 'kysely';
import type { DB } from './db/generated.js';
import { LINK_SECONDS, type Storage, type FileBucket } from './storage.js';
import { FileFailure } from './uploads.js';

// Trusted callers resolve keys from database records after session/access checks.
export async function downloadLink(
  storage: Storage,
  bucket: FileBucket,
  key: string,
) {
  return { url: await storage.signGet(bucket, key), expiresIn: LINK_SECONDS };
}
export function createFileDownloads(db: Kysely<DB>, storage: Storage) {
  async function byId(table: 'photos' | 'client_documents', id: string) {
    const row = await db
      .selectFrom(table)
      .select('storage_path')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row) throw new FileFailure(404, 'not_found');
    return downloadLink(
      storage,
      table === 'photos' ? 'condition-photos' : 'client-documents',
      row.storage_path,
    );
  }
  return {
    photo: (id: string) => byId('photos', id),
    clientDocument: (id: string) => byId('client_documents', id),
  };
}
export type FileDownloads = ReturnType<typeof createFileDownloads>;
