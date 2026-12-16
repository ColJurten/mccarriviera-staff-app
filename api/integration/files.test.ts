import { createHash, randomUUID } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  PHOTO_MAX_BYTES,
  type UploadKind,
  type FileType,
} from '@mccarriviera/shared';
import { authFixture } from './auth-fixture.js';
import { withActor } from '../src/db.js';
import { createUploadFiler, type FileUpload } from '../src/file-uploads.js';
import type { DB } from '../src/db/generated.js';

const jpeg = Buffer.from([255, 216, 255, 224, 0, 4, 77, 67, 255, 217]);
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]);
const pdf = Buffer.from('%PDF-1.7\nSynthetic document\n%%EOF');
const digest = (data: Buffer) =>
  createHash('sha256').update(data).digest('hex');
let f: Awaited<ReturnType<typeof authFixture>>;
let other: Awaited<ReturnType<typeof authFixture>>;
let token: string, otherToken: string;
const headers = () => ({ authorization: `Bearer ${token}` });
beforeAll(async () => {
  f = await authFixture();
  token = await f.native();
  other = await authFixture();
  otherToken = await other.native();
}, 30000);
afterAll(async () => {
  await other?.close();
  await f?.close();
});
async function issue(
  kind: UploadKind = 'reference_photo',
  data = jpeg,
  contentType: FileType = 'image/jpeg',
  size = data.length,
) {
  const response = await f.inject({
    method: 'POST',
    url: '/api/uploads',
    headers: headers(),
    payload: { kind, contentType, size },
  });
  expect(response.statusCode).toBe(201);
  const link = response.json() as { id: string; url: string };
  expect(new URL(link.url).pathname).toBe(`/incoming/${link.id}`);
  const put = await fetch(link.url, {
    method: 'PUT',
    headers: { 'content-type': contentType },
    body: new Uint8Array(data),
    signal: AbortSignal.timeout(5000),
  });
  expect(put.status).toBe(200);
  await put.arrayBuffer();
  return link;
}
const confirm = (id: string, auth = headers()) =>
  f.inject({
    method: 'POST',
    url: `/api/uploads/${id}/confirm`,
    headers: auth,
  });
async function verified(
  kind: UploadKind = 'reference_photo',
  data = jpeg,
  type: FileType = 'image/jpeg',
) {
  const link = await issue(kind, data, type);
  const response = await confirm(link.id);
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({
    id: link.id,
    size: data.length,
    contentType: type,
    sha256: digest(data),
  });
  return link;
}
function item(
  uploadId: string,
  expectedKind: UploadKind = 'reference_photo',
): FileUpload {
  const recordId = randomUUID();
  return {
    uploadId,
    expectedKind,
    recordId,
    finalKey: `vehicles/${randomUUID()}/baselines/${randomUUID()}/${recordId}.jpg`,
  };
}
const file = (inputs: FileUpload[], actor = f.staffId) =>
  withActor(f.runtime, actor, (trx) =>
    createUploadFiler(f.runtime, f.storage)(trx, actor, inputs),
  );
async function existsIncoming(id: string) {
  try {
    await f.storage.inspectIncoming(id, PHOTO_MAX_BYTES);
    return true;
  } catch (error) {
    if (
      (error as { $metadata?: { httpStatusCode?: number } }).$metadata
        ?.httpStatusCode === 404
    )
      return false;
    throw error;
  }
}
async function insertPhoto(
  trx: Transaction<DB>,
  recordId: string,
  path: string,
  sha256: string,
) {
  const vehicleId = randomUUID(),
    baselineId = randomUUID();
  await trx
    .insertInto('vehicles')
    .values({
      current_fuel: 8,
      id: vehicleId,
      created_by: f.staffId,
      plate: `S-${vehicleId.slice(0, 8).toUpperCase()}`,
      make_model: 'Synthetic car',
    })
    .execute();
  await trx
    .insertInto('condition_baselines')
    .values({
      id: baselineId,
      created_by: f.staffId,
      vehicle_id: vehicleId,
      reason: 'initial',
      taken_at: new Date(),
      taken_by: f.staffId,
    })
    .execute();
  await trx
    .insertInto('photos')
    .values({
      id: recordId,
      created_by: f.staffId,
      baseline_id: baselineId,
      kind: 'reference',
      angle: 'front',
      storage_path: path,
      sha256,
      size_bytes: jpeg.length,
      taken_at: new Date(),
      taken_by: f.staffId,
    })
    .execute();
}

test('upload → verify → transactional file → row-ID download; replay cannot replace evidence', async () => {
  const link = await verified();
  // Native clients can add unsigned object headers even to a type-bound PUT.
  // Filing must not preserve an encoding/disposition supplied by that client.
  const metadataReplay = await fetch(link.url, {
    method: 'PUT',
    headers: {
      'content-type': 'image/jpeg',
      'content-encoding': 'gzip',
      'content-disposition': 'attachment; filename="synthetic-secret.jpg"',
      'cache-control': 'public, max-age=31536000',
    },
    body: new Uint8Array(jpeg),
    signal: AbortSignal.timeout(5000),
  });
  expect(metadataReplay.status).toBe(200);
  await metadataReplay.arrayBuffer();
  const input = item(link.id);
  await expect(
    file([
      { ...input, finalKey: `clients/synthetic-name/${input.recordId}.jpg` },
    ]),
  ).rejects.toMatchObject({ code: 'invalid_file_key' });
  const result = await withActor(f.runtime, f.staffId, async (trx) => {
    const filed = await createUploadFiler(f.runtime, f.storage)(
      trx,
      f.staffId,
      [input],
    );
    expect(await existsIncoming(link.id)).toBe(true);
    await expect(filed.cleanup()).rejects.toMatchObject({
      code: 'upload_not_committed',
    });
    const metadata = filed.files[0]!;
    expect(metadata).toMatchObject({
      size: jpeg.length,
      sha256: digest(jpeg),
      bucket: 'condition-photos',
    });
    await insertPhoto(trx, input.recordId, input.finalKey, metadata.sha256);
    return filed;
  });
  expect(await result.cleanup()).toEqual({ pending: 0 });
  expect(await existsIncoming(link.id)).toBe(false);
  const response = await f.inject({
    url: `/api/photos/${input.recordId}/download`,
    headers: headers(),
  });
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toContain('no-store');
  const get = await fetch(response.json().url as string, {
    signal: AbortSignal.timeout(5000),
  });
  expect(get.status).toBe(200);
  expect(get.headers.get('cache-control')).toContain('no-store');
  expect(get.headers.get('content-type')).toBe('image/jpeg');
  expect(get.headers.get('content-encoding')).toBeNull();
  expect(get.headers.get('content-disposition')).toBeNull();
  expect(new Date(get.headers.get('expires')!).getTime()).toBe(0);
  expect(Buffer.from(await get.arrayBuffer())).toEqual(jpeg);
  const replay = await fetch(link.url, {
    method: 'PUT',
    headers: { 'content-type': 'image/jpeg' },
    body: new Uint8Array(Buffer.from([255, 216, 255, 0, 0, 0, 0, 0, 0, 0])),
    signal: AbortSignal.timeout(5000),
  });
  expect(replay.status).toBe(200);
  await replay.arrayBuffer();
  expect(
    (
      await f.storage.inspectFiled(
        'condition-photos',
        input.finalKey,
        PHOTO_MAX_BYTES,
      )
    ).sha256,
  ).toBe(digest(jpeg));
  expect((await confirm(link.id)).statusCode).toBe(409);
  await expect(file([item(link.id)])).rejects.toMatchObject({
    code: 'upload_unavailable',
  });
});

// Tester (ticket #8): route-issued links, not only the storage helper, must be
// short-lived, type-bound, ID-addressed, and read-only for evidence buckets.
test('route-issued links expire within 5 minutes and evidence links cannot write or delete', async () => {
  const issued = await f.inject({
    method: 'POST',
    url: '/api/uploads',
    headers: headers(),
    payload: {
      kind: 'damage_photo',
      contentType: 'image/jpeg',
      size: jpeg.length,
    },
  });
  expect(issued.statusCode).toBe(201);
  const link = issued.json() as {
    id: string;
    url: string;
    contentType: string;
    expiresIn: number;
  };
  expect(link.expiresIn).toBeLessThanOrEqual(300);
  expect(link.contentType).toBe('image/jpeg');
  const put = new URL(link.url);
  expect(put.pathname).toBe(`/incoming/${link.id}`);
  expect(Number(put.searchParams.get('X-Amz-Expires'))).toBeGreaterThan(0);
  expect(Number(put.searchParams.get('X-Amz-Expires'))).toBeLessThanOrEqual(
    300,
  );
  expect(put.searchParams.get('X-Amz-SignedHeaders')).toContain('content-type');
  const uploaded = await fetch(link.url, {
    method: 'PUT',
    headers: { 'content-type': 'image/jpeg' },
    body: new Uint8Array(jpeg),
    signal: AbortSignal.timeout(5000),
  });
  expect(uploaded.status).toBe(200);
  await uploaded.arrayBuffer();
  expect((await confirm(link.id)).statusCode).toBe(200);
  const recordId = randomUUID();
  const input: FileUpload = {
    uploadId: link.id,
    expectedKind: 'damage_photo',
    recordId,
    finalKey: `damages/${randomUUID()}/${recordId}.jpg`,
  };
  const filed = await withActor(f.runtime, f.staffId, async (trx) => {
    const result = await createUploadFiler(f.runtime, f.storage)(
      trx,
      f.staffId,
      [input],
    );
    await insertPhoto(trx, recordId, input.finalKey, result.files[0]!.sha256);
    return result;
  });
  expect(await filed.cleanup()).toEqual({ pending: 0 });
  const response = await f.inject({
    url: `/api/photos/${recordId}/download`,
    headers: headers(),
  });
  expect(response.statusCode).toBe(200);
  const download = response.json() as { url: string; expiresIn: number };
  expect(download.expiresIn).toBeLessThanOrEqual(300);
  const get = new URL(download.url);
  expect(get.pathname).toBe(`/condition-photos/${input.finalKey}`);
  expect(Number(get.searchParams.get('X-Amz-Expires'))).toBeGreaterThan(0);
  expect(Number(get.searchParams.get('X-Amz-Expires'))).toBeLessThanOrEqual(
    300,
  );
  expect(get.searchParams.get('response-cache-control')).toContain('no-store');
  // The GET signature must not authorize writing or deleting the evidence.
  const overwrite = await fetch(download.url, {
    method: 'PUT',
    headers: { 'content-type': 'image/jpeg' },
    body: new Uint8Array(Buffer.from([255, 216, 255, 1, 2, 3, 4, 5, 6, 7])),
    signal: AbortSignal.timeout(5000),
  });
  expect(overwrite.status).toBe(403);
  await overwrite.arrayBuffer();
  const remove = await fetch(download.url, {
    method: 'DELETE',
    signal: AbortSignal.timeout(5000),
  });
  expect(remove.status).toBe(403);
  await remove.arrayBuffer();
  expect(
    (
      await f.storage.inspectFiled(
        'condition-photos',
        input.finalKey,
        PHOTO_MAX_BYTES,
      )
    ).sha256,
  ).toBe(digest(jpeg));
  // The upload link is for incoming/{id} only: it cannot address a final key.
  const redirected = new URL(link.url);
  redirected.pathname = `/condition-photos/${input.finalKey}`;
  const forged = await fetch(redirected, {
    method: 'PUT',
    headers: { 'content-type': 'image/jpeg' },
    body: new Uint8Array(jpeg),
    signal: AbortSignal.timeout(5000),
  });
  expect(forged.status).toBe(403);
  await forged.arrayBuffer();
});

test('client documents file and download by ID, vehicle documents use their own bucket', async () => {
  const link = await verified('client_document', pdf, 'application/pdf');
  const input = item(link.id, 'client_document');
  input.finalKey = `clients/${randomUUID()}/${input.recordId}.pdf`;
  const result = await withActor(f.runtime, f.staffId, async (trx) => {
    const filed = await createUploadFiler(f.runtime, f.storage)(
      trx,
      f.staffId,
      [input],
    );
    const clientId = randomUUID();
    await trx
      .insertInto('clients')
      .values({
        id: clientId,
        created_by: f.staffId,
        last_name: 'Synthetic client',
      })
      .execute();
    await trx
      .insertInto('client_documents')
      .values({
        id: input.recordId,
        created_by: f.staffId,
        client_id: clientId,
        type: 'other',
        storage_path: input.finalKey,
        size_bytes: pdf.length,
        sha256: filed.files[0]!.sha256,
      })
      .execute();
    return filed;
  });
  await result.cleanup();
  const response = await f.inject({
    url: `/api/client-documents/${input.recordId}/download`,
    headers: headers(),
  });
  expect(response.statusCode).toBe(200);
  const download = await fetch(response.json().url as string, {
    signal: AbortSignal.timeout(5000),
  });
  expect(Buffer.from(await download.arrayBuffer())).toEqual(pdf);
  const vehicle = await verified('vehicle_document', png, 'image/png');
  const vehicleInput = item(vehicle.id, 'vehicle_document');
  vehicleInput.finalKey = `vehicles/${randomUUID()}/documents/${vehicleInput.recordId}.png`;
  const vehicleFiled = await file([vehicleInput]);
  expect(vehicleFiled.files[0]!.bucket).toBe('vehicle-documents');
  expect(
    (
      await f.storage.inspectFiled(
        'vehicle-documents',
        vehicleInput.finalKey,
        100,
      )
    ).sha256,
  ).toBe(digest(png));
  await vehicleFiled.cleanup();
});

test('all photo kinds and allowed document formats confirm; disallowed types and excessive declarations fail', async () => {
  for (const kind of ['damage_photo', 'dashboard_photo'] as const)
    await verified(kind);
  for (const kind of ['client_document', 'vehicle_document'] as const)
    for (const [data, type] of [
      [jpeg, 'image/jpeg'],
      [png, 'image/png'],
      [pdf, 'application/pdf'],
    ] as const)
      await verified(kind, data, type);
  for (const payload of [
    { kind: 'reference_photo', contentType: 'image/png', size: 10 },
    { kind: 'client_document', contentType: 'text/html', size: 10 },
    { kind: 'reference_photo', contentType: 'image/jpeg', size: 5242881 },
    { kind: 'client_document', contentType: 'application/pdf', size: 10485761 },
    { kind: 'signature', contentType: 'image/png', size: 10 },
    {
      kind: 'reference_photo',
      contentType: 'image/jpeg',
      size: 10,
      key: 'synthetic.jpg',
    },
  ])
    expect(
      (
        await f.inject({
          method: 'POST',
          url: '/api/uploads',
          headers: headers(),
          payload,
        })
      ).statusCode,
    ).toBe(400);
});

test('PNG declared JPEG, bad magic, wrong size and actual oversized objects are rejected, audited and deleted', async () => {
  for (const [data, size] of [
    [png, png.length],
    [Buffer.from('synthetic!!'), 11],
    [jpeg, jpeg.length - 1],
    [Buffer.concat([jpeg, Buffer.alloc(PHOTO_MAX_BYTES)]), jpeg.length],
  ] as const) {
    const link = await issue('reference_photo', data, 'image/jpeg', size);
    expect((await confirm(link.id)).statusCode).toBe(400);
    const row = await f.runtime
      .selectFrom('uploads')
      .selectAll()
      .where('id', '=', link.id)
      .executeTakeFirstOrThrow();
    expect(row.rejected_at).not.toBeNull();
    expect(row.verified_at).toBeNull();
    expect(await existsIncoming(link.id)).toBe(false);
    expect((await confirm(link.id)).statusCode).toBe(409);
    await expect(file([item(link.id)])).rejects.toMatchObject({
      code: 'upload_unavailable',
    });
  }
});

test('link binds Content-Type and expired PUT/GET links are refused without waiting', async () => {
  const id = randomUUID();
  const url = await f.storage.signIncomingPut(id, 'image/jpeg');
  const wrong = await fetch(url, {
    method: 'PUT',
    headers: { 'content-type': 'image/png' },
    body: new Uint8Array(png),
    signal: AbortSignal.timeout(5000),
  });
  expect(wrong.status).toBe(403);
  await wrong.arrayBuffer();
  const past = new Date(Date.now() - 60000);
  const expiredPut = await f.storage.signIncomingPut(id, 'image/jpeg', 1, past);
  const put = await fetch(expiredPut, {
    method: 'PUT',
    headers: { 'content-type': 'image/jpeg' },
    body: new Uint8Array(jpeg),
    signal: AbortSignal.timeout(5000),
  });
  expect([400, 403]).toContain(put.status);
  await put.arrayBuffer();
  const expiredGet = await f.storage.signGet(
    'condition-photos',
    'synthetic',
    1,
    past,
  );
  const get = await fetch(expiredGet, { signal: AbortSignal.timeout(5000) });
  expect([400, 403]).toContain(get.status);
  await get.arrayBuffer();
});

test('confirmation and filing refuse other staff, missing files, unconfirmed, wrong-kind and old uploads', async () => {
  const link = await issue();
  expect(
    (await confirm(link.id, { authorization: `Bearer ${otherToken}` }))
      .statusCode,
  ).toBe(404);
  await expect(file([item(link.id)])).rejects.toMatchObject({
    code: 'upload_unavailable',
  });
  expect((await confirm(link.id)).statusCode).toBe(200);
  expect((await confirm(link.id)).statusCode).toBe(409);
  await expect(file([item(link.id)], other.staffId)).rejects.toMatchObject({
    code: 'not_found',
  });
  await expect(file([item(link.id, 'damage_photo')])).rejects.toMatchObject({
    code: 'upload_unavailable',
  });
  await withActor(f.owner, f.actorId, (trx) =>
    sql`update uploads set created_at=clock_timestamp()-interval '24 hours' where id=${link.id}::uuid`.execute(
      trx,
    ),
  );
  await expect(file([item(link.id)])).rejects.toMatchObject({
    code: 'upload_unavailable',
  });
  const missing = await f.uploads.request(f.staffId, {
    kind: 'reference_photo',
    contentType: 'image/jpeg',
    size: jpeg.length,
  });
  expect((await confirm(missing.id)).statusCode).toBe(409);
  expect((await confirm(randomUUID())).statusCode).toBe(404);
});

test('changed temporary bytes and a concurrent replacement during copy never become accepted evidence', async () => {
  const link = await verified();
  const replacement = Buffer.from(jpeg);
  replacement[7] = 17;
  const replay = await fetch(link.url, {
    method: 'PUT',
    headers: { 'content-type': 'image/jpeg' },
    body: new Uint8Array(replacement),
    signal: AbortSignal.timeout(5000),
  });
  expect(replay.status).toBe(200);
  await replay.arrayBuffer();
  await expect(file([item(link.id)])).rejects.toMatchObject({
    code: 'upload_changed',
  });
  const concurrent = await verified();
  const input = item(concurrent.id);
  const racingStorage = {
    ...f.storage,
    copyIncoming: async (
      id: string,
      bucket: Parameters<typeof f.storage.copyIncoming>[1],
      key: string,
    ) => {
      const changed = await fetch(concurrent.url, {
        method: 'PUT',
        headers: { 'content-type': 'image/jpeg' },
        body: new Uint8Array(replacement),
        signal: AbortSignal.timeout(5000),
      });
      expect(changed.status).toBe(200);
      await changed.arrayBuffer();
      // Simulate an S3-compatible store ignoring CopySourceIfMatch.
      const current = await f.storage.inspectIncoming(id, PHOTO_MAX_BYTES);
      await f.storage.copyIncoming(
        id,
        bucket,
        key,
        current.etag,
        current.contentType!,
      );
    },
  };
  await expect(
    withActor(f.runtime, f.staffId, (trx) =>
      createUploadFiler(f.runtime, racingStorage)(trx, f.staffId, [input]),
    ),
  ).rejects.toMatchObject({ code: 'upload_changed' });
  expect(
    (
      await f.runtime
        .selectFrom('uploads')
        .select('used_at')
        .where('id', '=', concurrent.id)
        .executeTakeFirstOrThrow()
    ).used_at,
  ).toBeNull();
});

test('caller rollback keeps incoming and orphan copies; retries require fresh keys', async () => {
  const link = await verified();
  const input = item(link.id);
  let pending:
    Awaited<ReturnType<ReturnType<typeof createUploadFiler>>> | undefined;
  await expect(
    withActor(f.runtime, f.staffId, async (trx) => {
      pending = await createUploadFiler(f.runtime, f.storage)(trx, f.staffId, [
        input,
      ]);
      await insertPhoto(trx, input.recordId, input.finalKey, digest(jpeg));
      throw new Error('Synthetic transaction rollback');
    }),
  ).rejects.toThrow('Synthetic transaction rollback');
  expect(await existsIncoming(link.id)).toBe(true);
  expect(
    await f.runtime
      .selectFrom('photos')
      .select('id')
      .where('id', '=', input.recordId)
      .executeTakeFirst(),
  ).toBeUndefined();
  expect(
    (await f.storage.inspectFiled('condition-photos', input.finalKey, 100))
      .sha256,
  ).toBe(digest(jpeg));
  await expect(pending!.cleanup()).rejects.toMatchObject({
    code: 'upload_not_committed',
  });
  await expect(file([input])).rejects.toThrow('File key already exists');
  const retry = await file([item(link.id)]);
  await retry.cleanup();
});

test('concurrent uses have one winner; a multi-upload failure rolls back all use markers', async () => {
  const one = await verified();
  const outcomes = await Promise.allSettled([
    file([item(one.id)]),
    file([item(one.id)]),
  ]);
  expect(outcomes.map((outcome) => outcome.status).sort()).toEqual([
    'fulfilled',
    'rejected',
  ]);
  const winner = outcomes.find((outcome) => outcome.status === 'fulfilled');
  if (winner?.status === 'fulfilled') await winner.value.cleanup();
  const first = await verified(),
    second = await verified();
  const inputs = [item(first.id), item(second.id)].sort((a, b) =>
    a.uploadId.localeCompare(b.uploadId),
  );
  const broken = {
    ...f.storage,
    copyIncoming: async (
      ...args: Parameters<typeof f.storage.copyIncoming>
    ) => {
      if (args[0] === inputs[1]!.uploadId)
        throw new Error('Synthetic copy failure');
      return f.storage.copyIncoming(...args);
    },
  };
  await expect(
    withActor(f.runtime, f.staffId, (trx) =>
      createUploadFiler(f.runtime, broken)(trx, f.staffId, inputs),
    ),
  ).rejects.toThrow('Synthetic copy failure');
  for (const input of inputs) {
    expect(
      (
        await f.runtime
          .selectFrom('uploads')
          .select('used_at')
          .where('id', '=', input.uploadId)
          .executeTakeFirstOrThrow()
      ).used_at,
    ).toBeNull();
    expect(await existsIncoming(input.uploadId)).toBe(true);
  }
});

test('cleanup failures leave a committed file and can be retried; logs contain no signed URLs or filenames', async () => {
  const link = await verified();
  const input = item(link.id);
  const broken = {
    ...f.storage,
    deleteIncoming: async () => {
      throw new Error('synthetic-secret.jpg?X-Amz-Signature=secret');
    },
  };
  const result = await withActor(f.runtime, f.staffId, (trx) =>
    createUploadFiler(f.runtime, broken)(trx, f.staffId, [input]),
  );
  expect(await result.cleanup()).toEqual({ pending: 1 });
  expect(await existsIncoming(link.id)).toBe(true);
  const logs = f.logs.join('');
  expect(logs).not.toMatch(
    /X-Amz|Signature|synthetic-secret|incoming|localhost|filename|\?/,
  );
  expect(logs).not.toContain(token);
});

test('local browser CORS allows exact trusted upload/read origins only', async () => {
  for (const [bucket, method] of [
    ['incoming', 'PUT'],
    ['condition-photos', 'GET'],
    ['client-documents', 'GET'],
  ] as const) {
    const allowed = await fetch(`${f.config.S3_ENDPOINT}/${bucket}/synthetic`, {
      method: 'OPTIONS',
      headers: {
        Origin: f.origin,
        'Access-Control-Request-Method': method,
        'Access-Control-Request-Headers': 'content-type',
      },
      signal: AbortSignal.timeout(5000),
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.headers.get('access-control-allow-origin')).toBe(f.origin);
    await allowed.arrayBuffer();
    const denied = await fetch(`${f.config.S3_ENDPOINT}/${bucket}/synthetic`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://untrusted.example.com',
        'Access-Control-Request-Method': method,
      },
      signal: AbortSignal.timeout(5000),
    });
    expect(denied.ok).toBe(false);
    await denied.arrayBuffer();
  }
});

test('record-ID downloads reject unknown IDs and all file routes enforce real session states', async () => {
  for (const url of [
    `/api/photos/${randomUUID()}/download`,
    `/api/client-documents/${randomUUID()}/download`,
  ])
    expect((await f.inject({ url, headers: headers() })).statusCode).toBe(404);
  await f.resetLimits();
  const enrollment = await f.nativeSignIn();
  expect(enrollment.statusCode).toBe(200);
  const pending = enrollment.json().flowToken as string;
  const routes = f.routes.filter(
    (r) => r.url.includes('uploads') || r.url.endsWith('/download'),
  );
  const denied = async (credential?: string) => {
    for (const route of routes)
      expect(
        (
          await f.inject({
            method: route.method as 'GET',
            url: route.url.replace(':id', randomUUID()),
            ...(credential
              ? { headers: { authorization: `Bearer ${credential}` } }
              : {}),
          })
        ).statusCode,
      ).toBe(401);
  };
  await denied();
  await denied(pending);
  await f.owner
    .updateTable('auth_sessions')
    .set({ expires_at: new Date(0) })
    .where('token', '=', token)
    .execute();
  await denied(token);
  token = await f.native();
  await f.owner
    .deleteFrom('auth_sessions')
    .where('token', '=', token)
    .execute();
  await denied(token);
  token = await f.native();
  await withActor(f.owner, f.actorId, (trx) =>
    trx
      .updateTable('staff_profiles')
      .set({ active: false })
      .where('id', '=', f.staffId)
      .execute(),
  );
  await denied(token);
});
