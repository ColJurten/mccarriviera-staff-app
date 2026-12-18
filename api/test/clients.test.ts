import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, expect, test, vi } from 'vitest';
import { clientSchema, missingDepartClientFields } from '@mccarriviera/shared';
import { buildApp } from '../src/app.js';
import { createDatabase } from '../src/db.js';
import { createAuthentication } from '../src/auth.js';
import { ClientFailure, type Clients } from '../src/clients.js';

const db = createDatabase('postgresql://synthetic@localhost:1/synthetic', 50);
const auth = createAuthentication(db.db, {
  AUTH_SECRET: randomBytes(32).toString('hex'),
  AUTH_BASE_URL: 'https://app.example.test',
  AUTH_TRUSTED_ORIGINS: ['https://app.example.test'],
});
const id = randomUUID(),
  staffId = randomUUID();
const identity = {
  staffId,
  userId: randomUUID(),
  sessionId: randomUUID(),
  displayName: 'Synthetic staff',
  mode: 'native' as const,
  expiresAt: new Date(Date.now() + 10000).toISOString(),
};
const headers = { authorization: 'Bearer synthetic-client-session' };
const payload = { lastName: 'InventedPrivateName' };
const record = clientSchema.parse({
  ...payload,
  id,
  createdBy: staffId,
  createdAt: new Date().toISOString(),
  title: null,
  firstName: null,
  email: null,
  phone: null,
  street: null,
  line2: null,
  postcode: null,
  city: null,
  stateRegion: null,
  country: null,
  localAddress: null,
  localPhone: null,
  birthDate: null,
  birthPlaceOrCountry: null,
  licenceNumber: null,
  licenceIssuedOn: null,
  licenceExpiresOn: null,
  idDocType: null,
  idDocNumber: null,
  idDocCountry: null,
  idDocIssuedOn: null,
  idDocExpiresOn: null,
});
const detail = {
  ...record,
  missingDepartFields: missingDepartClientFields(record),
  documents: [],
  rentalHistory: [],
};
const summary = {
  id,
  firstName: null,
  lastName: record.lastName,
  birthDate: null,
  city: null,
};
const options = {
  database: async () => {},
  storage: async () => {},
  timeoutMs: 50,
  auth,
};
const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
  vi.restoreAllMocks();
});
afterAll(async () => db.close());
const service = (): Clients => ({
  create: vi.fn(async () => ({ outcome: 'created' as const, client: record })),
  list: vi.fn(async () => ({
    items: [summary],
    total: 1,
    page: 1,
    pageSize: 25,
  })),
  detail: vi.fn(async () => detail),
  edit: vi.fn(async () => record),
});
async function fixture(clients: Clients | undefined = service()) {
  vi.spyOn(auth, 'resolve').mockResolvedValue(identity);
  const logs: string[] = [];
  const built = await buildApp(
    { ...options, ...(clients ? { clients } : {}) },
    {
      write: (line) => {
        logs.push(line);
      },
    },
  );
  closers.push(() => built.app.close());
  return { ...built, logs, clients: clients! };
}
const requests = [
  { method: 'POST', url: '/api/clients', payload },
  { method: 'GET', url: '/api/clients' },
  { method: 'HEAD', url: '/api/clients' },
  { method: 'GET', url: `/api/clients/${id}` },
  { method: 'HEAD', url: `/api/clients/${id}` },
  { method: 'PATCH', url: `/api/clients/${id}`, payload: { phone: null } },
] as const;
test('all client methods including HEADs use the actual session hook and no-store', async () => {
  const f = await fixture();
  expect(
    f.routes
      .filter((r) => r.url.startsWith('/api/clients'))
      .every((r) => r.sessionCheck),
  ).toBe(true);
  for (const request of requests) {
    const response = await f.app.inject(request);
    expect(response.statusCode).toBe(401);
    expect(response.headers['cache-control']).toBe('no-store');
  }
});
test('validated requests forward the resolved actor and serialize record/detail/list contracts', async () => {
  const f = await fixture();
  for (const request of requests) {
    const response = await f.app.inject({ ...request, headers });
    expect(response.statusCode, response.body).toBe(
      request.method === 'POST' ? 201 : 200,
    );
    expect(response.headers['cache-control']).toBe('no-store');
    if (request.method === 'HEAD') expect(response.body).toBe('');
    else
      expect(response.json()).toEqual(
        request.method === 'GET'
          ? request.url === '/api/clients'
            ? { items: [summary], total: 1, page: 1, pageSize: 25 }
            : detail
          : record,
      );
  }
  expect(f.clients.create).toHaveBeenCalledWith(staffId, {
    ...payload,
    confirmDuplicates: false,
  });
  expect(f.clients.edit).toHaveBeenCalledWith(staffId, id, { phone: null });
  expect(f.clients.list).toHaveBeenCalledWith({
    search: '',
    page: 1,
    pageSize: 25,
  });
});
test('duplicate warnings are successful typed outcomes; explicit confirmation reaches the service', async () => {
  const f = await fixture();
  const warning = { outcome: 'duplicates' as const, candidates: [summary] };
  vi.mocked(f.clients.create).mockResolvedValueOnce(warning);
  const response = await f.app.inject({
    method: 'POST',
    url: '/api/clients',
    payload,
    headers,
  });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual(warning);
  expect(response.headers['cache-control']).toBe('no-store');
  const saved = await f.app.inject({
    method: 'POST',
    url: '/api/clients',
    payload: { ...payload, confirmDuplicates: true },
    headers,
  });
  expect(saved.statusCode).toBe(201);
  expect(f.clients.create).toHaveBeenLastCalledWith(staffId, {
    ...payload,
    confirmDuplicates: true,
  });
  expect(f.logs.join('')).not.toContain(record.lastName);
});
test('invalid inputs never reach the service and disclose no submitted value', async () => {
  const f = await fixture();
  for (const request of [
    { method: 'POST', url: '/api/clients', payload: {} },
    { method: 'POST', url: '/api/clients', payload: { lastName: ' ' } },
    {
      method: 'POST',
      url: '/api/clients',
      payload: { ...payload, createdBy: staffId },
    },
    {
      method: 'POST',
      url: '/api/clients',
      payload: { ...payload, birthDate: '9999-12-31' },
    },
    {
      method: 'POST',
      url: '/api/clients',
      payload: { ...payload, birthDate: '2025-02-29' },
    },
    {
      method: 'POST',
      url: '/api/clients',
      payload: { ...payload, title: 'mr', email: 'PrivateInvalidEmail' },
    },
    {
      method: 'POST',
      url: '/api/clients',
      payload: { ...payload, confirmDuplicates: 'true' },
    },
    { method: 'GET', url: '/api/clients?pageSize=101' },
    { method: 'GET', url: '/api/clients?search=a&search=b' },
    { method: 'GET', url: '/api/clients?extra=PrivateQuery' },
    { method: 'GET', url: '/api/clients/PrivateInvalidId' },
    { method: 'GET', url: `/api/clients/${id}?extra=1` },
    { method: 'PATCH', url: `/api/clients/${id}`, payload: {} },
    { method: 'PATCH', url: `/api/clients/${id}`, payload: { lastName: null } },
    {
      method: 'PATCH',
      url: `/api/clients/${id}`,
      payload: { birthDate: '9999-12-31' },
    },
    {
      method: 'PATCH',
      url: `/api/clients/${id}`,
      payload: { confirmDuplicates: true },
    },
  ] as const) {
    const response = await f.app.inject({ ...request, headers });
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toEqual({ error: 'invalid_request' });
    expect(response.headers['cache-control']).toBe('no-store');
  }
  for (const operation of Object.values(f.clients))
    expect(operation).not.toHaveBeenCalled();
  expect(f.logs.join('')).not.toContain('Private');
});
test('all allowed fields at their Unicode limits fit the body limit', async () => {
  const f = await fixture();
  const input = {
    ...payload,
    firstName: '界'.repeat(80),
    phone: '界'.repeat(40),
    localPhone: '界'.repeat(40),
    ...Object.fromEntries(
      [
        'lastName',
        'street',
        'line2',
        'postcode',
        'city',
        'stateRegion',
        'country',
        'localAddress',
        'birthPlaceOrCountry',
        'licenceNumber',
        'idDocNumber',
        'idDocCountry',
      ].map((key) => [key, '界'.repeat(80)]),
    ),
  };
  for (const request of [
    { method: 'POST', url: '/api/clients' },
    { method: 'PATCH', url: `/api/clients/${id}` },
  ] as const)
    expect(
      (await f.app.inject({ ...request, payload: input, headers })).statusCode,
    ).toBe(request.method === 'POST' ? 201 : 200);
});
test('known and unexpected failures, responses and logs never contain private values', async () => {
  const f = await fixture();
  vi.mocked(f.clients.detail).mockRejectedValueOnce(
    new ClientFailure(404, 'not_found'),
  );
  const missing = await f.app.inject({ url: `/api/clients/${id}`, headers });
  expect(missing.statusCode).toBe(404);
  expect(missing.json()).toEqual({ error: 'not_found' });
  const privateValues = [
    payload.lastName,
    'PrivateAddress',
    'PrivatePhone',
    'PrivateLicence',
    'PrivateIdDoc',
    'PrivateDbError',
    'private@example.test',
  ];
  vi.mocked(f.clients.create).mockRejectedValueOnce(
    new Error(privateValues.join(' ')),
  );
  const failed = await f.app.inject({
    method: 'POST',
    url: '/api/clients',
    headers,
    payload: {
      ...payload,
      street: 'PrivateAddress',
      phone: 'PrivatePhone',
      licenceNumber: 'PrivateLicence',
      idDocNumber: 'PrivateIdDoc',
      email: 'private@example.test',
    },
  });
  expect(failed.statusCode).toBe(500);
  expect(failed.json()).toEqual({ error: 'internal_error' });
  vi.mocked(f.clients.list).mockRejectedValueOnce(new Error('PrivateSearch'));
  expect(
    (await f.app.inject({ url: '/api/clients?search=PrivateSearch', headers }))
      .statusCode,
  ).toBe(500);
  for (const value of [
    ...privateValues,
    'PrivateSearch',
    id,
    'synthetic-client-session',
  ])
    expect(f.logs.join('') + failed.body + missing.body).not.toContain(value);
  expect(failed.headers['cache-control']).toBe('no-store');
});
test('offline OpenAPI generation has a fixed unavailable service response', async () => {
  const { app } = await buildApp(options);
  closers.push(() => app.close());
  vi.spyOn(auth, 'resolve').mockResolvedValue(identity);
  const response = await app.inject({ url: '/api/clients', headers });
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ error: 'clients_unavailable' });
  expect(response.headers['cache-control']).toBe('no-store');
});
