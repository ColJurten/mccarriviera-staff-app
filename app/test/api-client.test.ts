import { expect, test, vi } from 'vitest';
import { createApiClient, ApiError } from '../src/api/client';
import { sessionRequest } from '../src/platform/session.web';

const session = {
  staffId: '123e4567-e89b-42d3-a456-426614174000',
  displayName: 'Agent fictif',
  mode: 'web',
  expiresAt: '2026-12-01T00:00:00.000Z',
};
test('validates the shared session contract and uses same-origin cookies without caching', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json(session));
  const api = createApiClient(vi.fn(), fetcher);
  await expect(api.getSession()).resolves.toEqual(session);
  expect(fetcher).toHaveBeenCalledWith(
    '/api/auth/session',
    expect.objectContaining({
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    }),
  );
});
test('web transport enforces cookie/no-store even if a caller overrides options', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json(session));
  vi.stubGlobal('fetch', fetcher);
  try {
    await sessionRequest('/api/auth/session', {
      credentials: 'omit',
      cache: 'force-cache',
    });
    expect(fetcher).toHaveBeenCalledWith('/api/auth/session', {
      credentials: 'include',
      cache: 'no-store',
    });
  } finally {
    vi.unstubAllGlobals();
  }
});
test('rejects bad input before making a request', async () => {
  const fetcher = vi.fn();
  await expect(
    createApiClient(vi.fn(), fetcher).getSession({ extra: 'no' } as never),
  ).rejects.toMatchObject({ kind: 'request' });
  expect(fetcher).not.toHaveBeenCalled();
});
test.each([
  [() => Promise.reject(new Error('PRIVATE synthetic body')), 'network'],
  [
    () => Promise.resolve(Response.json({ ...session, displayName: '' })),
    'invalid-response',
  ],
  [
    () =>
      Promise.resolve(new Response('PRIVATE synthetic body', { status: 503 })),
    'request',
  ],
  [() => Promise.resolve(new Response('not JSON')), 'invalid-response'],
] as const)('sanitizes boundary failure %#', async (fetcher, kind) => {
  const error = await createApiClient(vi.fn(), fetcher)
    .getSession()
    .catch((error: unknown) => error);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ kind, message: 'API request failed' });
  expect(JSON.stringify(error)).not.toContain('PRIVATE');
});
