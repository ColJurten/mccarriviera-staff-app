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

test('all auth submissions validate shared schemas, use cookies and sanitize 429/401', async () => {
  const unauthorized = vi.fn();
  const fetcher = vi.fn().mockImplementation(async (path: string) => {
    if (path.endsWith('sign-in')) return Response.json({ next: 'enrollment' });
    if (path.endsWith('enroll'))
      return Response.json({
        totpURI: 'synthetic-uri',
        backupCodes: ['synthetic'],
      });
    if (path.endsWith('verify')) return Response.json(session);
    return Response.json({ success: true });
  });
  const api = createApiClient(unauthorized, fetcher);
  await api.signIn({
    email: 'fictif@example.invalid',
    password: 'synthetic-password',
  });
  await api.enroll({ password: 'synthetic-password' });
  await api.verify({ kind: 'totp', code: '123456' });
  await api.signOut();
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
    '/api/auth/web/sign-in',
    '/api/auth/web/enroll',
    '/api/auth/web/verify',
    '/api/auth/sign-out',
  ]);
  for (const [, init] of fetcher.mock.calls)
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
    });
  await expect(
    api.signIn({ email: 'invalid', password: 'x' }),
  ).rejects.toMatchObject({ kind: 'request' });
  expect(fetcher).toHaveBeenCalledTimes(4);
  for (const status of [429, 401]) {
    fetcher.mockResolvedValue(new Response('PRIVATE', { status }));
    await expect(
      api.verify({ kind: 'backup', code: 'synthetic' }),
    ).rejects.toMatchObject({
      kind: status === 401 ? 'unauthorized' : 'rate-limited',
      message: 'API request failed',
    });
  }
  expect(unauthorized).toHaveBeenCalledOnce();
  expect(unauthorized).toHaveBeenCalledWith('authentication');
});
test('aborts direct requests and rejects stale JSON even when transport ignores abort', async () => {
  let finish!: (value: Response) => void;
  const api = createApiClient(
    vi.fn(),
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = api.verify({ kind: 'totp', code: '123456' });
  api.cancelAll();
  finish(Response.json(session));
  await expect(pending).rejects.toMatchObject({ kind: 'cancelled' });
  const abort = new AbortController();
  abort.abort();
  await expect(api.getSession({}, abort.signal)).rejects.toMatchObject({
    kind: 'cancelled',
  });
});

test('a reset during JSON parsing discards the decoded session', async () => {
  let decode!: (value: unknown) => void;
  const response = {
    status: 200,
    ok: true,
    json: () =>
      new Promise((resolve) => {
        decode = resolve;
      }),
  } as Response;
  const api = createApiClient(vi.fn(), async () => response);
  const pending = api.getSession();
  await Promise.resolve();
  api.cancelAll();
  decode(session);
  await expect(pending).rejects.toMatchObject({ kind: 'cancelled' });
});

test('session 401 feedback is classified from the request without reading error bodies', async () => {
  const response = new Response('PRIVATE', { status: 401 });
  const json = vi.spyOn(response, 'json');
  const unauthorized = vi.fn();
  const api = createApiClient(unauthorized, async () => response);
  await expect(api.getSession()).rejects.toMatchObject({
    kind: 'unauthorized',
    unauthorizedContext: 'session',
  });
  expect(unauthorized).toHaveBeenCalledWith('session');
  expect(json).not.toHaveBeenCalled();
});

test('authentication 401s are sanitized and retryable without replacing a pending enrollment', async () => {
  const refused = new Response('PRIVATE', { status: 401 });
  const json = vi.spyOn(refused, 'json');
  const transport = vi
    .fn()
    .mockResolvedValueOnce(refused)
    .mockResolvedValueOnce(Response.json(session));
  const api = createApiClient(vi.fn(), transport);
  await expect(
    api.verify({ kind: 'totp', code: '000000' }),
  ).rejects.toMatchObject({
    kind: 'unauthorized',
    unauthorizedContext: 'authentication',
  });
  expect(transport).toHaveBeenCalledOnce();
  expect(json).not.toHaveBeenCalled();
  await expect(api.verify({ kind: 'totp', code: '123456' })).resolves.toEqual(
    session,
  );
  expect(transport.mock.calls.map(([path]) => path)).toEqual([
    '/api/auth/web/verify',
    '/api/auth/web/verify',
  ]);
});
