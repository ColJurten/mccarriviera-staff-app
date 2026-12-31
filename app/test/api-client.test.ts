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

const vehicle = {
  id: '00000000-0000-4000-9000-000000000100',
  plate: 'AB-123-CD',
  makeModel: 'Évasion synthétique',
  colour: null,
  fuelType: 'unleaded_95',
  currentKm: 0,
  currentFuel: 8,
  status: 'available',
  notes: null,
  createdAt: '2026-01-01T10:00:00.000Z',
  createdBy: session.staffId,
};
test('all six vehicle methods validate schemas, preserve typed plates and send bodyless transitions', async () => {
  const input = {
    plate: 'ab 123 cd',
    makeModel: vehicle.makeModel,
    currentKm: 0,
    currentFuel: 8,
  };
  const fetcher = vi
    .fn()
    .mockImplementation(async (path: string, init: RequestInit) => {
      if (path.includes('?'))
        return Response.json({ items: [], total: 0, page: 2, pageSize: 25 });
      if (init.method === 'GET')
        return Response.json({
          ...vehicle,
          currentReference: null,
          openDamages: [],
          repairedDamages: [],
          activeContract: null,
          contractHistory: [],
          maintenanceHistory: [],
        });
      return Response.json(vehicle);
    });
  const api = createApiClient(vi.fn(), fetcher);
  await api.listVehicles({
    search: 'Évasion &+',
    status: 'available',
    sort: 'model',
    direction: 'desc',
    page: 2,
  });
  const url = new URL(fetcher.mock.calls[0]![0], 'https://example.invalid');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    search: 'Évasion &+',
    status: 'available',
    sort: 'model',
    direction: 'desc',
    page: '2',
    pageSize: '25',
  });
  await api.getVehicle(vehicle.id);
  await api.createVehicle(input);
  await api.editVehicle(vehicle.id, { plate: input.plate });
  await api.archiveVehicle(vehicle.id);
  await api.restoreVehicle(vehicle.id);
  expect(fetcher.mock.calls.map(([, init]) => init.method)).toEqual([
    'GET',
    'GET',
    'POST',
    'PATCH',
    'POST',
    'POST',
  ]);
  expect(JSON.parse(fetcher.mock.calls[2]![1].body).plate).toBe(input.plate);
  expect(JSON.parse(fetcher.mock.calls[3]![1].body)).toEqual({
    plate: input.plate,
  });
  for (const [, init] of fetcher.mock.calls)
    expect(init).toMatchObject({ cache: 'no-store', credentials: 'include' });
  for (const [, init] of fetcher.mock.calls.slice(4)) {
    expect(init).not.toHaveProperty('body');
    expect(init.headers).not.toHaveProperty('Content-Type');
  }
  await expect(api.listVehicles({ page: 0 })).rejects.toMatchObject({
    kind: 'request',
  });
  await expect(api.editVehicle(vehicle.id, {})).rejects.toMatchObject({
    kind: 'request',
  });
  await expect(
    api.createVehicle({ ...input, currentFuel: 9 }),
  ).rejects.toMatchObject({ kind: 'request' });
  expect(() => api.getVehicle('not-an-id')).toThrow(ApiError);
  expect(fetcher).toHaveBeenCalledTimes(6);
});
test('vehicle errors decode only the shared envelope and reject malformed success data', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      Response.json({ error: 'vehicle_plate_exists' }, { status: 409 }),
    );
  const api = createApiClient(vi.fn(), fetcher);
  await expect(
    api.editVehicle(vehicle.id, { plate: 'AB 123 CD' }),
  ).rejects.toMatchObject({
    kind: 'request',
    status: 409,
    code: 'vehicle_plate_exists',
  });
  fetcher.mockResolvedValue(
    Response.json({ error: 'PRIVATE' }, { status: 500 }),
  );
  await expect(api.getVehicle(vehicle.id)).rejects.toMatchObject({
    kind: 'request',
    code: undefined,
  });
  fetcher.mockResolvedValue(
    Response.json({ items: [vehicle], total: 1, page: 1, pageSize: 25 }),
  );
  await expect(api.listVehicles()).rejects.toMatchObject({
    kind: 'invalid-response',
  });
});
test.each(['list', 'create'] as const)(
  'vehicle %s 401 ends the session; cancellation rejects late responses',
  async (method) => {
    const unauthorized = vi.fn();
    const api = createApiClient(
      unauthorized,
      async () => new Response('PRIVATE', { status: 401 }),
    );
    const request = () =>
      method === 'list'
        ? api.listVehicles()
        : api.createVehicle({
            plate: 'A',
            makeModel: 'Fictif',
            currentKm: 0,
            currentFuel: 8,
          });
    await expect(request()).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(unauthorized).toHaveBeenCalledWith('session');
    let finish!: (response: Response) => void;
    const late = createApiClient(
      vi.fn(),
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending =
      method === 'list'
        ? late.listVehicles()
        : late.createVehicle({
            plate: 'A',
            makeModel: 'Fictif',
            currentKm: 0,
            currentFuel: 8,
          });
    late.cancelAll();
    finish(Response.json(vehicle));
    await expect(pending).rejects.toMatchObject({ kind: 'cancelled' });
  },
);

test('client list/detail and both create outcomes validate shared schemas, edit sends only the patch', async () => {
  const { client } = await import('./client-fixture');
  const list = {
    items: [
      {
        id: client.id,
        firstName: client.firstName,
        lastName: client.lastName,
        city: client.city,
        birthDate: client.birthDate,
      },
    ],
    page: 1,
    pageSize: 25,
    total: 1,
  };
  const detail = {
    ...client,
    missingDepartFields: [],
    documents: [],
    rentalHistory: [],
  };
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json(list))
    .mockResolvedValueOnce(Response.json(detail))
    .mockResolvedValueOnce(
      Response.json({ outcome: 'duplicates', candidates: list.items }),
    )
    .mockResolvedValueOnce(Response.json(client, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ ...client, email: null }));
  const api = createApiClient(vi.fn(), fetcher);
  await expect(
    api.listClients({ search: 'Étoile Camille &+', page: 1 }),
  ).resolves.toEqual(list);
  expect(
    Object.fromEntries(
      new URL(fetcher.mock.calls[0]![0], 'https://example.test').searchParams,
    ),
  ).toEqual({ search: 'Étoile Camille &+', page: '1', pageSize: '25' });
  await expect(api.getClient(client.id)).resolves.toEqual(detail);
  await expect(
    api.createClient({ lastName: client.lastName }),
  ).resolves.toMatchObject({ outcome: 'duplicates' });
  await expect(
    api.createClient({ lastName: client.lastName, confirmDuplicates: true }),
  ).resolves.toEqual(client);
  expect(JSON.parse(fetcher.mock.calls[3]![1].body)).toEqual({
    lastName: client.lastName,
    confirmDuplicates: true,
  });
  await api.editClient(client.id, { email: null });
  expect(JSON.parse(fetcher.mock.calls[4]![1].body)).toEqual({ email: null });
  for (const [, init] of fetcher.mock.calls)
    expect(init).toMatchObject({ cache: 'no-store', credentials: 'include' });
  expect(() => api.getClient('bad')).toThrow(ApiError);
  await expect(
    api.listClients({ search: 'a'.repeat(162) }),
  ).rejects.toMatchObject({ kind: 'request' });
  await expect(api.editClient(client.id, {})).rejects.toMatchObject({
    kind: 'request',
  });
  await expect(api.createClient({ lastName: '' })).rejects.toMatchObject({
    kind: 'request',
  });
  expect(fetcher).toHaveBeenCalledTimes(5);
});
test('client success bodies and duplicate summaries are checked without retaining invalid response values', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      Response.json({ outcome: 'duplicates', candidates: [] }),
    );
  const api = createApiClient(vi.fn(), fetcher);
  await expect(
    api.createClient({ lastName: 'Synthétique' }),
  ).rejects.toMatchObject({
    kind: 'invalid-response',
    message: 'API request failed',
  });
  fetcher.mockResolvedValue(Response.json({ privateValue: 'PRIVATE' }));
  await expect(
    api.getClient('00000000-0000-4000-9000-000000000650'),
  ).rejects.toMatchObject({ kind: 'invalid-response' });
});
