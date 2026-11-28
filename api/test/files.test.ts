import { randomUUID, randomBytes } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { createAuthentication } from '../src/auth.js';
import { createDatabase } from '../src/db.js';
import { FileFailure } from '../src/uploads.js';
import { recognizeFile, createStorage } from '../src/storage.js';
import { readConfig } from '../src/config.js';
import type { Files } from '../src/routes/files.js';

const id = randomUUID(),
  staffId = randomUUID();
const url =
  'https://storage.example.com/incoming/synthetic?X-Amz-Signature=synthetic';
const db = createDatabase('postgresql://synthetic@localhost:1/synthetic', 50);
const auth = createAuthentication(db.db, {
  AUTH_SECRET: randomBytes(32).toString('hex'),
  AUTH_BASE_URL: 'https://app.example.com',
  AUTH_TRUSTED_ORIGINS: ['https://app.example.com'],
});
const identity = {
  staffId,
  userId: randomUUID(),
  sessionId: randomUUID(),
  displayName: 'Synthetic staff',
  mode: 'native' as const,
  expiresAt: new Date(Date.now() + 10000).toISOString(),
};
const headers = { authorization: 'Bearer synthetic-session-token' };
const close: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  await Promise.all(close.splice(0).map((fn) => fn()));
  vi.restoreAllMocks();
});
const files = (): Files => ({
  uploads: {
    request: vi.fn(async () => ({
      id,
      url,
      contentType: 'image/jpeg' as const,
      expiresIn: 300,
    })),
    confirm: vi.fn(async () => ({
      id,
      size: 4,
      contentType: 'image/jpeg' as const,
      sha256: 'a'.repeat(64),
    })),
  },
  downloads: {
    photo: vi.fn(async () => ({ url, expiresIn: 300 })),
    clientDocument: vi.fn(async () => ({ url, expiresIn: 300 })),
  },
});
async function fixture(service = files()) {
  const logs: string[] = [];
  vi.spyOn(auth, 'resolve').mockResolvedValue(identity);
  const built = await buildApp(
    {
      database: async () => {},
      storage: async () => {},
      timeoutMs: 50,
      auth,
      files: service,
    },
    {
      write: (line) => {
        logs.push(line);
      },
    },
  );
  close.push(() => built.app.close());
  return { ...built, logs, service };
}

test('all file methods attach the actual session hook and refuse anonymous requests', async () => {
  const f = await fixture();
  const inventory = f.routes.filter(
    (r) => r.url.includes('uploads') || r.url.endsWith('/download'),
  );
  expect(inventory).toHaveLength(6);
  for (const route of inventory) {
    expect(route.sessionCheck).toBe(true);
    expect(
      (
        await f.app.inject({
          method: route.method as 'GET',
          url: route.url.replace(':id', id),
        })
      ).statusCode,
    ).toBe(401);
  }
});
test('strict inputs, authenticated user identity and no-store successes', async () => {
  const f = await fixture();
  const payload = {
    kind: 'reference_photo',
    contentType: 'image/jpeg',
    size: 4,
  };
  const issued = await f.app.inject({
    method: 'POST',
    url: '/api/uploads',
    headers,
    payload,
  });
  expect(issued.statusCode).toBe(201);
  expect(issued.headers['cache-control']).toContain('no-store');
  expect(f.service.uploads.request).toHaveBeenCalledWith(staffId, payload);
  for (const replacement of [
    { ...payload, key: 'synthetic-name.jpg' },
    { ...payload, contentType: 'image/png' },
    { ...payload, size: 5242881 },
  ])
    expect(
      (
        await f.app.inject({
          method: 'POST',
          url: '/api/uploads',
          headers,
          payload: replacement,
        })
      ).statusCode,
    ).toBe(400);
  for (const route of [
    `/api/uploads/${id}/confirm`,
    `/api/photos/${id}/download`,
    `/api/client-documents/${id}/download`,
  ]) {
    const method = route.endsWith('confirm')
      ? ('POST' as const)
      : ('GET' as const);
    expect(
      (await f.app.inject({ method, url: route, headers })).statusCode,
    ).toBe(200);
    expect(
      (
        await f.app.inject({
          method,
          url: `${route}?key=synthetic-name.jpg`,
          headers,
        })
      ).statusCode,
    ).toBe(400);
  }
  expect(
    (
      await f.app.inject({
        method: 'POST',
        url: `/api/uploads/${id}/confirm`,
        headers,
        payload: { key: 'synthetic' },
      })
    ).statusCode,
  ).toBe(400);
  expect(
    (await f.app.inject({ url: '/api/photos/not-uuid/download', headers }))
      .statusCode,
  ).toBe(400);
  expect(f.logs.join('')).not.toMatch(
    /Signature|synthetic-name|storage\.example|\?|Bearer/,
  );
});
test('expected refusals and dependency errors disclose no links, queries or filenames', async () => {
  const service = files();
  const f = await fixture(service);
  vi.mocked(service.downloads.photo)
    .mockRejectedValueOnce(new FileFailure(404, 'not_found'))
    .mockRejectedValueOnce(new Error(`${url}&filename=synthetic-secret.jpg`));
  const missing = await f.app.inject({
    url: `/api/photos/${id}/download`,
    headers,
  });
  expect([missing.statusCode, missing.json()]).toEqual([
    404,
    { error: 'not_found' },
  ]);
  const failed = await f.app.inject({
    url: `/api/photos/${id}/download`,
    headers,
  });
  expect([failed.statusCode, failed.json()]).toEqual([
    500,
    { error: 'internal_error' },
  ]);
  expect(f.logs.join('') + failed.body).not.toMatch(
    /Signature|synthetic-secret|storage\.example|filename|\?/,
  );
});
test('recognizes magic bytes without trusting object metadata or names', () => {
  expect(recognizeFile(Buffer.from([255, 216, 255, 224]))).toBe('image/jpeg');
  expect(recognizeFile(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(
    'image/png',
  );
  expect(recognizeFile(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
  for (const bytes of ['', '<html>', 'synthetic.jpg', 'PNG'])
    expect(recognizeFile(Buffer.from(bytes))).toBeNull();
});
test('signing binds content type, caps TTL and uses browser endpoint and environment buckets', async () => {
  const storage = createStorage(
    readConfig({
      DATABASE_URL: 'postgresql://synthetic@localhost/synthetic',
      S3_ENDPOINT: 'http://garage:3900',
      S3_PUBLIC_ENDPOINT: 'https://storage.example.com',
      S3_REGION: 'garage',
      S3_ACCESS_KEY_ID: 'synthetic',
      S3_SECRET_ACCESS_KEY: 'synthetic',
      S3_HEALTH_BUCKET: 'synthetic',
      S3_INCOMING_BUCKET: 'mcr-test-incoming',
      S3_CONDITION_PHOTOS_BUCKET: 'mcr-test-condition-photos',
      AUTH_SECRET: randomBytes(32).toString('hex'),
      AUTH_BASE_URL: 'https://app.example.com',
      AUTH_TRUSTED_ORIGINS: 'https://app.example.com',
    }),
  );
  try {
    const put = new URL(await storage.signIncomingPut(id, 'image/jpeg'));
    expect(put.origin).toBe('https://storage.example.com');
    expect(put.pathname).toBe(`/mcr-test-incoming/${id}`);
    expect(put.searchParams.get('X-Amz-SignedHeaders')).toContain(
      'content-type',
    );
    expect(put.searchParams.get('X-Amz-Expires')).toBe('300');
    const get = new URL(
      await storage.signGet('condition-photos', `vehicles/${id}.jpg`),
    );
    expect(get.pathname).toContain('/mcr-test-condition-photos/');
    expect(get.searchParams.get('response-cache-control')).toContain(
      'no-store',
    );
    for (const seconds of [0, 301, -1, 1.5]) {
      expect(() => storage.signIncomingPut(id, 'image/jpeg', seconds)).toThrow(
        'Invalid link lifetime',
      );
      expect(() => storage.signGet('condition-photos', id, seconds)).toThrow(
        'Invalid link lifetime',
      );
    }
  } finally {
    storage.close();
  }
});
