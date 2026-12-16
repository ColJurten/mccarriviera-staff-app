import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, expect, test, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { createDatabase } from '../src/db.js';
import { createAuthentication } from '../src/auth.js';
import { VehicleFailure, type Vehicles } from '../src/vehicles.js';

const db = createDatabase('postgresql://synthetic@localhost:1/synthetic', 50);
const auth = createAuthentication(db.db, {
  AUTH_SECRET: randomBytes(32).toString('hex'),
  AUTH_BASE_URL: 'https://app.example.com',
  AUTH_TRUSTED_ORIGINS: ['https://app.example.com'],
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
const headers = { authorization: 'Bearer synthetic-session-token' };
const payload = {
  plate: 'ab-123-cd',
  makeModel: 'Synthetic car',
  currentKm: 0,
  currentFuel: 8,
};
const record = {
  ...payload,
  plate: 'AB-123-CD',
  id,
  colour: null,
  notes: null,
  fuelType: 'unleaded_95' as const,
  status: 'available' as const,
  createdAt: new Date().toISOString(),
  createdBy: staffId,
};
const detail = {
  ...record,
  currentReference: null,
  openDamages: [],
  repairedDamages: [],
  activeContract: null,
  contractHistory: [],
  maintenanceHistory: [],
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
const service = (): Vehicles => ({
  create: vi.fn(async () => record),
  list: vi.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 25 })),
  detail: vi.fn(async () => detail),
  edit: vi.fn(async () => record),
  transition: vi.fn(async () => record),
});
async function fixture(vehicles: Vehicles | undefined = service()) {
  vi.spyOn(auth, 'resolve').mockResolvedValue(identity);
  const logs: string[] = [];
  const built = await buildApp(
    { ...options, ...(vehicles ? { vehicles } : {}) },
    {
      write: (line) => {
        logs.push(line);
      },
    },
  );
  closers.push(() => built.app.close());
  return { ...built, logs, vehicles: vehicles! };
}
const requests = [
  { method: 'POST', url: '/api/vehicles', payload },
  { method: 'GET', url: '/api/vehicles' },
  { method: 'HEAD', url: '/api/vehicles' },
  { method: 'GET', url: `/api/vehicles/${id}` },
  { method: 'HEAD', url: `/api/vehicles/${id}` },
  {
    method: 'PATCH',
    url: `/api/vehicles/${id}`,
    payload: { notes: 'Synthetic change' },
  },
  { method: 'POST', url: `/api/vehicles/${id}/archive` },
  { method: 'POST', url: `/api/vehicles/${id}/restore` },
] as const;
test('every vehicle method and generated HEAD requires the actual session hook', async () => {
  const f = await fixture();
  expect(
    f.routes.filter((r) => r.url.startsWith('/api/vehicles')),
  ).toHaveLength(8);
  for (const request of requests) {
    const response = await f.app.inject(request);
    expect(response.statusCode).toBe(401);
    expect(response.headers['cache-control']).toBe('no-store');
  }
});
test('routes pass validated inputs and the resolved actor to the service', async () => {
  const f = await fixture();
  for (const request of requests) {
    const response = await f.app.inject({ ...request, headers });
    expect(response.statusCode, response.body).toBe(
      request.url === '/api/vehicles' && request.method === 'POST' ? 201 : 200,
    );
    expect(response.headers['cache-control']).toBe('no-store');
  }
  expect(f.vehicles.create).toHaveBeenCalledWith(staffId, {
    ...payload,
    plate: 'AB-123-CD',
    fuelType: 'unleaded_95',
  });
  expect(f.vehicles.edit).toHaveBeenCalledWith(staffId, id, {
    notes: 'Synthetic change',
  });
  expect(f.vehicles.transition).toHaveBeenCalledWith(staffId, id, 'archive');
  expect(f.vehicles.transition).toHaveBeenCalledWith(staffId, id, 'restore');
  expect(f.vehicles.list).toHaveBeenCalledWith({
    search: '',
    status: 'all',
    sort: 'default',
    direction: 'asc',
    page: 1,
    pageSize: 25,
  });
});
test('invalid inputs never reach the service', async () => {
  const f = await fixture();
  for (const request of [
    {
      method: 'POST',
      url: '/api/vehicles',
      payload: { ...payload, currentKm: -1 },
    },
    {
      method: 'POST',
      url: '/api/vehicles',
      payload: { ...payload, createdBy: staffId },
    },
    { method: 'GET', url: '/api/vehicles?pageSize=101' },
    { method: 'GET', url: '/api/vehicles?status=unknown' },
    { method: 'GET', url: '/api/vehicles?secret=synthetic' },
    { method: 'GET', url: '/api/vehicles/invalid' },
    { method: 'GET', url: `/api/vehicles/${id}?extra=1` },
    { method: 'PATCH', url: `/api/vehicles/${id}`, payload: {} },
    {
      method: 'PATCH',
      url: `/api/vehicles/${id}`,
      payload: { status: 'archived' },
    },
    { method: 'POST', url: `/api/vehicles/${id}/archive`, payload: {} },
    { method: 'POST', url: `/api/vehicles/${id}/restore`, payload: {} },
  ] as const)
    expect((await f.app.inject({ ...request, headers })).statusCode).toBe(400);
  for (const operation of Object.values(f.vehicles))
    expect(operation).not.toHaveBeenCalled();
});
test('maximum Unicode input fits the route body limit', async () => {
  const f = await fixture();
  expect(
    (
      await f.app.inject({
        method: 'POST',
        url: '/api/vehicles',
        headers,
        payload: {
          ...payload,
          makeModel: 'é'.repeat(80),
          colour: 'é'.repeat(80),
          notes: 'é'.repeat(500),
        },
      })
    ).statusCode,
  ).toBe(201);
});
test('known failures have stable codes, unexpected errors and logs are sanitized', async () => {
  const f = await fixture();
  for (const [status, code] of [
    [404, 'not_found'],
    [409, 'vehicle_plate_exists'],
    [409, 'vehicle_rented'],
    [409, 'vehicle_status_conflict'],
  ] as const) {
    vi.mocked(f.vehicles.edit).mockRejectedValueOnce(
      new VehicleFailure(status, code),
    );
    const response = await f.app.inject({
      method: 'PATCH',
      url: `/api/vehicles/${id}`,
      headers,
      payload: { notes: 'Synthetic private notes' },
    });
    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ error: code });
  }
  vi.mocked(f.vehicles.create).mockRejectedValueOnce(
    new Error('Synthetic private database value'),
  );
  const response = await f.app.inject({
    method: 'POST',
    url: '/api/vehicles',
    headers,
    payload,
  });
  expect(response.statusCode).toBe(500);
  expect(response.json()).toEqual({ error: 'internal_error' });
  const logs = f.logs.join('');
  for (const privateValue of [
    id,
    payload.plate,
    payload.makeModel,
    'Synthetic private',
    'synthetic-session-token',
  ])
    expect(logs).not.toContain(privateValue);
});
test('offline OpenAPI app refuses service access with 503', async () => {
  const { app } = await buildApp(options);
  closers.push(() => app.close());
  vi.spyOn(auth, 'resolve').mockResolvedValue(identity);
  const response = await app.inject({ url: '/api/vehicles', headers });
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ error: 'vehicles_unavailable' });
});
