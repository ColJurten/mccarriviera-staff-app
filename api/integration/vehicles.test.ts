import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  vehicleSchema,
  vehicleDetailSchema,
  vehicleListSchema,
  type Vehicle,
} from '@mccarriviera/shared';
import { authFixture, sessionCookie, totp } from './auth-fixture.js';
import { withActor } from '../src/db.js';

let f: Awaited<ReturnType<typeof authFixture>>;
let token: string;
const headers = () => ({ authorization: `Bearer ${token}` });
beforeAll(async () => {
  f = await authFixture();
  token = await f.native();
}, 30000);
afterAll(async () => {
  await f?.close();
});
const payload = () => ({
  plate: `T-${randomUUID().slice(0, 8)}`,
  makeModel: 'Synthetic vehicle',
  currentKm: 0,
  currentFuel: 8,
});
async function create(input: Record<string, unknown> = {}) {
  const response = await f.inject({
    method: 'POST',
    url: '/api/vehicles',
    headers: headers(),
    payload: { ...payload(), ...input },
  });
  expect(response.statusCode, response.body).toBe(201);
  return vehicleSchema.parse(response.json());
}
async function list(query: Record<string, string | number> = {}) {
  const response = await f.inject({
    url: `/api/vehicles?${new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)]))}`,
    headers: headers(),
  });
  expect(response.statusCode, response.body).toBe(200);
  return vehicleListSchema.parse(response.json());
}
async function detail(id: string) {
  const response = await f.inject({
    url: `/api/vehicles/${id}`,
    headers: headers(),
  });
  expect(response.statusCode, response.body).toBe(200);
  return vehicleDetailSchema.parse(response.json());
}
const edit = (id: string, input: Record<string, unknown>) =>
  f.inject({
    method: 'PATCH',
    url: `/api/vehicles/${id}`,
    headers: headers(),
    payload: input,
  });
const transition = (id: string, action: 'archive' | 'restore') =>
  f.inject({
    method: 'POST',
    url: `/api/vehicles/${id}/${action}`,
    headers: headers(),
  });
async function status(id: string, value: string) {
  await withActor(f.owner, f.actorId, (trx) =>
    trx
      .updateTable('vehicles')
      .set({ status: value })
      .where('id', '=', id)
      .execute(),
  );
}
async function events(id: string) {
  return f.runtime
    .selectFrom('audit_events')
    .selectAll()
    .where('table_name', '=', 'vehicles')
    .where('row_id', '=', id)
    .orderBy('created_at')
    .execute();
}
async function contract(
  vehicleId: string,
  plannedReturn: string | null,
  contractStatus = 'active',
  createdAt = '2026-01-01T10:00:00Z',
) {
  const id = randomUUID();
  await withActor(f.owner, f.actorId, async (trx) => {
    await trx
      .insertInto('contracts')
      .values({
        id,
        vehicle_id: vehicleId,
        status: contractStatus,
        created_at: createdAt,
        created_by: f.actorId,
      })
      .execute();
    await trx
      .insertInto('contract_revisions')
      .values({
        contract_id: id,
        revision_no: 1,
        kind: 'departure',
        created_by: f.actorId,
        renter_first_name: 'Alex',
        renter_last_name: 'Synthetic',
        departure_at: '2026-01-01T10:00:00Z',
        planned_return: plannedReturn,
        vehicle_plate: 'SNAPSHOT-PLATE',
        vehicle_make_model: 'Signed synthetic snapshot',
        signed_at: new Date(),
      })
      .execute();
  });
  return id;
}
test('create, defaults, required values, uppercase formatting and duplicate spelling conflicts are audited', async () => {
  const suffix = randomUUID().slice(0, 5);
  const firstPlate = ` AB-123-CD-${suffix} `;
  const otherSpelling = `ab 123 cd ${suffix}`;
  const a = await create({ plate: firstPlate, currentFuel: 0 });
  expect(a).toMatchObject({
    plate: firstPlate.toUpperCase(),
    currentKm: 0,
    currentFuel: 0,
    fuelType: 'unleaded_95',
    status: 'available',
    colour: null,
    notes: null,
    createdBy: f.staffId,
  });
  const d = await detail(a.id);
  expect(d).toEqual({
    ...a,
    currentReference: null,
    openDamages: [],
    repairedDamages: [],
    activeContract: null,
    contractHistory: [],
    maintenanceHistory: [],
  });
  const duplicate = await f.inject({
    method: 'POST',
    url: '/api/vehicles',
    headers: headers(),
    payload: { ...payload(), plate: otherSpelling },
  });
  expect(duplicate.statusCode).toBe(409);
  expect(duplicate.json()).toEqual({ error: 'vehicle_plate_exists' });
  const b = await create();
  const duplicateEdit = await edit(b.id, {
    plate: otherSpelling,
    notes: 'Must roll back',
  });
  expect(duplicateEdit.statusCode).toBe(409);
  expect(duplicateEdit.json()).toEqual({ error: 'vehicle_plate_exists' });
  expect((await detail(b.id)).notes).toBeNull();
  expect(await events(a.id)).toMatchObject([
    {
      action: 'INSERT',
      actor_id: f.staffId,
      before_values: null,
      after_values: { current_fuel: 0, plate: firstPlate.toUpperCase() },
    },
  ]);
  expect(await events(b.id)).toHaveLength(1);
  const plate = `C-${randomUUID().slice(0, 8)}`;
  const concurrent = await Promise.all(
    [plate.toUpperCase(), plate.toLowerCase().replace('-', ' ')].map((value) =>
      f.inject({
        method: 'POST',
        url: '/api/vehicles',
        headers: headers(),
        payload: { ...payload(), plate: value },
      }),
    ),
  );
  expect(concurrent.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  expect(concurrent.find((r) => r.statusCode === 409)!.json()).toEqual({
    error: 'vehicle_plate_exists',
  });
});
test('HTTP validation rejects invalid bodies, queries and IDs', async () => {
  for (const replacement of [
    { currentFuel: 9 },
    { currentFuel: 0.1 },
    { currentKm: -1 },
    { currentKm: 0.5 },
    { plate: ' - ' },
    { makeModel: ' ' },
    { status: 'rented' },
  ]) {
    expect(
      (
        await f.inject({
          method: 'POST',
          url: '/api/vehicles',
          headers: headers(),
          payload: { ...payload(), ...replacement },
        })
      ).statusCode,
    ).toBe(400);
  }
  for (const field of ['plate', 'makeModel', 'currentKm', 'currentFuel']) {
    const body: Record<string, unknown> = payload();
    delete body[field];
    expect(
      (
        await f.inject({
          method: 'POST',
          url: '/api/vehicles',
          headers: headers(),
          payload: body,
        })
      ).statusCode,
    ).toBe(400);
  }
  for (const url of [
    '/api/vehicles/no-uuid',
    '/api/vehicles?pageSize=101',
    '/api/vehicles?status=invalid',
    '/api/vehicles?search=a&search=b',
  ])
    expect((await f.inject({ url, headers: headers() })).statusCode).toBe(400);
});
test('search ignores plate separators, case and accents and treats %/_ literally', async () => {
  const a = await create({
    plate: ` XY-987-ZZ-${randomUUID().slice(0, 5)} `,
    makeModel: `Citroën Électrique ${randomUUID().slice(0, 8)}`,
  });
  for (const search of [
    'xy 987 zz',
    'XY-987ZZ',
    'citroen electrique',
    'CITROËN ÉLECTRIQUE',
    'citroe\u0308n e\u0301lectrique',
  ])
    expect((await list({ search })).items.map((v) => v.id)).toContain(a.id);
  const unique = randomUUID().slice(0, 8);
  const literal = await create({ makeModel: `Synthetic ${unique}%_` });
  await create({ makeModel: `Synthetic ${unique}ab` });
  expect(
    (await list({ search: `${unique}%_` })).items.map((v) => v.id),
  ).toEqual([literal.id]);
  expect((await list({ search: '---' })).items).toEqual([]);
});
test('filters, default rented-first/current-revision order, projection and pagination', async () => {
  const group = randomUUID().slice(0, 8);
  const entries: Vehicle[] = [];
  for (const value of [
    'available',
    'rented',
    'rented',
    'rented',
    'maintenance',
    'archived',
  ]) {
    const v = await create({ makeModel: `${group} Synthetic car` });
    if (value !== 'available') await status(v.id, value);
    entries.push({ ...v, status: value as Vehicle['status'] });
  }
  const [available, later, sooner, unknown, maintenance, archived] =
    entries as [Vehicle, Vehicle, Vehicle, Vehicle, Vehicle, Vehicle];
  await contract(later.id, '2026-07-04T10:00:00Z');
  const currentContract = await contract(sooner.id, '2026-07-05T10:00:00Z');
  await contract(unknown.id, null);
  await withActor(f.owner, f.actorId, async (trx) => {
    await trx
      .insertInto('contract_revisions')
      .values({
        contract_id: currentContract,
        revision_no: 2,
        kind: 'amendment',
        reason: 'Synthetic extension',
        created_by: f.actorId,
        planned_return: '2026-07-02T10:00:00Z',
        renter_first_name: 'Sam',
        renter_last_name: 'Invented',
      })
      .execute();
    await trx
      .updateTable('contracts')
      .set({ current_revision_no: 2 })
      .where('id', '=', currentContract)
      .execute();
  });
  const all = await list({ search: group });
  expect(all.total).toBe(5);
  expect(all.items.slice(0, 3).map((v) => v.id)).toEqual([
    sooner.id,
    later.id,
    unknown.id,
  ]);
  expect(all.items[0]).toMatchObject({
    currentKm: 0,
    status: 'rented',
    hasReferenceSet: false,
    renterName: 'Sam Invented',
    plannedReturn: '2026-07-02T10:00:00.000Z',
  });
  expect(all.items.find((v) => v.id === available.id)).toMatchObject({
    renterName: null,
    plannedReturn: null,
  });
  for (const value of ['available', 'rented', 'maintenance', 'archived']) {
    expect(
      (await list({ search: group, status: value })).items
        .map((v) => v.id)
        .sort(),
    ).toEqual(
      entries
        .filter((v) => v.status === value)
        .map((v) => v.id)
        .sort(),
    );
  }
  expect(
    (await list({ search: group, status: 'all' })).items.some(
      (v) => v.id === archived.id,
    ),
  ).toBe(false);
  const pages = await Promise.all(
    [1, 2, 3, 4].map((page) => list({ search: group, page, pageSize: 2 })),
  );
  expect(pages.map((p) => p.total)).toEqual([5, 5, 5, 5]);
  expect(pages.flatMap((p) => p.items.map((v) => v.id))).toEqual(
    all.items.map((v) => v.id),
  );
  expect(pages[3]!.items).toEqual([]);
  for (const sort of ['plate', 'model', 'status', 'plannedReturn']) {
    for (const direction of ['asc', 'desc']) {
      const sorted = await list({ search: group, sort, direction });
      expect(sorted.items).toHaveLength(5);
      const byId = Object.fromEntries(sorted.items.map((v, i) => [v.id, i]));
      if (sort === 'plannedReturn') {
        expect(byId[direction === 'asc' ? sooner.id : later.id]).toBe(0);
        expect(
          sorted.items.slice(2).every((v) => v.plannedReturn === null),
        ).toBe(true);
      } else {
        const key =
          sort === 'plate'
            ? 'plate'
            : sort === 'model'
              ? 'makeModel'
              : 'status';
        const values = sorted.items.map((v) => v[key]);
        expect(values).toEqual(
          [...values].sort((a, b) =>
            direction === 'asc' ? a.localeCompare(b) : b.localeCompare(a),
          ),
        );
      }
      const tied = sorted.items.filter((v) => v.status !== 'rented');
      if (sort === 'model')
        expect(tied.map((v) => v.plate)).toEqual(
          tied.map((v) => v.plate).sort(),
        );
    }
  }
  expect(
    (await list({ search: group, status: 'maintenance' })).items[0]!.id,
  ).toBe(maintenance.id);
});
test('detail reads existing reference metadata, damage photos and newest-first contract/maintenance histories', async () => {
  const v = await create();
  const referenceId = randomUUID(),
    openId = randomUUID(),
    repairedId = randomUUID(),
    photoId = randomUUID();
  const historyIds = [
    await contract(v.id, null, 'closed', '2025-01-01T10:00:00Z'),
    await contract(v.id, null, 'void', '2026-01-01T10:00:00Z'),
  ];
  const active = await contract(v.id, '2026-08-01T12:00:00Z');
  await status(v.id, 'rented');
  const maintenanceIds = [randomUUID(), randomUUID()];
  await withActor(f.owner, f.actorId, async (trx) => {
    await trx
      .insertInto('condition_baselines')
      .values({
        id: referenceId,
        created_by: f.actorId,
        vehicle_id: v.id,
        reason: 'initial',
        taken_at: '2026-05-01T10:00:00Z',
        taken_by: f.staffId,
      })
      .execute();
    await trx
      .updateTable('vehicles')
      .set({ current_baseline_id: referenceId })
      .where('id', '=', v.id)
      .execute();
    for (const [index, id] of maintenanceIds.entries()) {
      await trx
        .insertInto('maintenance_records')
        .values({
          id,
          created_by: f.actorId,
          vehicle_id: v.id,
          kind: 'damage_repair',
          description: 'Synthetic repair',
          started_on: `2026-0${index + 1}-01`,
          finished_on: `2026-0${index + 1}-02`,
          odometer_km: 100,
        })
        .execute();
    }
    await trx
      .insertInto('damages')
      .values([
        {
          id: openId,
          created_by: f.actorId,
          vehicle_id: v.id,
          comment: 'Synthetic scratch',
          found_stage: 'vehicle_file',
        },
        {
          id: repairedId,
          created_by: f.actorId,
          vehicle_id: v.id,
          comment: 'Synthetic repaired dent',
          found_stage: 'vehicle_file',
          status: 'repaired',
          repaired_in_maintenance_id: maintenanceIds[1]!,
          repaired_on: '2026-02-02',
        },
      ])
      .execute();
    await trx
      .insertInto('photos')
      .values({
        id: photoId,
        created_by: f.actorId,
        damage_id: openId,
        kind: 'damage',
        storage_path: `synthetic/${photoId}.jpg`,
        size_bytes: 10,
        sha256: 'a'.repeat(64),
        taken_at: new Date(),
        taken_by: f.actorId,
      })
      .execute();
    // Read the completed return date without changing historical evidence.
    for (const at of ['2025-01-02T11:00:00Z'])
      await trx
        .insertInto('inspections')
        .values({
          contract_id: historyIds[0]!,
          created_by: f.actorId,
          stage: 'return',
          status: 'completed',
          at,
          agent_name: 'Synthetic agent',
          km: 100,
          fuel: 8,
        })
        .execute();
  });
  const d = await detail(v.id);
  expect(d.currentReference).toEqual({
    id: referenceId,
    takenAt: '2026-05-01T10:00:00.000Z',
    author: { id: f.staffId, displayName: 'Synthetic staff' },
  });
  expect(d.openDamages).toMatchObject([
    { id: openId, photoIds: [photoId], comment: 'Synthetic scratch' },
  ]);
  expect(d.repairedDamages).toMatchObject([
    {
      id: repairedId,
      repairedOn: '2026-02-02',
      maintenanceId: maintenanceIds[1],
    },
  ]);
  expect(d.activeContract).toMatchObject({
    id: active,
    renterName: 'Alex Synthetic',
    plannedReturn: '2026-08-01T12:00:00.000Z',
  });
  expect(d.contractHistory.map((c) => c.id)).toEqual([...historyIds].reverse());
  expect(d.contractHistory[1]!.returnedAt).toBe('2025-01-02T11:00:00.000Z');
  expect(d.maintenanceHistory.map((m) => m.id)).toEqual(
    [...maintenanceIds].reverse(),
  );
  expect((await list({ search: v.plate })).items).toMatchObject([
    { id: v.id, hasReferenceSet: true },
  ]);
});
test('identity edits work in every status, telemetry refuses rented atomically and signed snapshots remain unchanged', async () => {
  for (const value of ['available', 'rented', 'maintenance', 'archived']) {
    const v = await create();
    await status(v.id, value);
    const c = await contract(
      v.id,
      null,
      value === 'rented' ? 'active' : 'closed',
    );
    const snapshot = await f.owner
      .selectFrom('contract_revisions')
      .selectAll()
      .where('contract_id', '=', c)
      .execute();
    const identity = {
      plate: `E-${randomUUID().slice(0, 8)}`,
      makeModel: 'Edited synthetic model',
      colour: 'Blue',
      fuelType: 'diesel',
      notes: 'First edit',
    };
    expect((await edit(v.id, identity)).statusCode).toBe(200);
    const before = await detail(v.id);
    const telemetry = await edit(v.id, {
      currentKm: 123,
      currentFuel: 3,
      notes: 'Second edit',
    });
    expect(telemetry.statusCode).toBe(value === 'rented' ? 409 : 200);
    if (value === 'rented') {
      expect(telemetry.json()).toEqual({ error: 'vehicle_rented' });
      expect(await detail(v.id)).toEqual(before);
      expect((await edit(v.id, { currentFuel: 4 })).statusCode).toBe(409);
    }
    expect((await edit(v.id, { notes: 'Last write wins' })).statusCode).toBe(
      200,
    );
    const after = await detail(v.id);
    expect(after).toMatchObject({
      ...identity,
      plate: identity.plate.toUpperCase(),
      notes: 'Last write wins',
      currentKm: value === 'rented' ? 0 : 123,
      currentFuel: value === 'rented' ? 8 : 3,
    });
    expect(
      await f.owner
        .selectFrom('contract_revisions')
        .selectAll()
        .where('contract_id', '=', c)
        .execute(),
    ).toEqual(snapshot);
    const audit = (await events(v.id)).filter((e) => e.actor_id === f.staffId);
    expect(audit).toHaveLength(value === 'rented' ? 3 : 4);
    expect(audit.at(-1)).toMatchObject({
      before_values: {
        notes: value === 'rented' ? 'First edit' : 'Second edit',
      },
      after_values: { notes: 'Last write wins' },
    });
  }
});
test('edits wait for the vehicle row lock and recheck a concurrent rental transition', async () => {
  const v = await create();
  let pending: ReturnType<typeof edit> | undefined;
  await withActor(f.owner, f.actorId, async (trx) => {
    await trx
      .updateTable('vehicles')
      .set({ status: 'rented' })
      .where('id', '=', v.id)
      .execute();
    pending = edit(v.id, { currentKm: 500, notes: 'Must not persist' }).then(
      (response) => response,
    );
    const deadline = Date.now() + 3000;
    while (true) {
      const { rows } = await sql<{
        waiting: boolean;
      }>`select exists(select from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like '%vehicles%') as waiting`.execute(
        f.runtime,
      );
      if (rows[0]!.waiting) break;
      if (Date.now() > deadline)
        throw new Error('Edit did not wait for the vehicle lock');
      await delay(10);
    }
  });
  expect((await pending!).statusCode).toBe(409);
  expect(await detail(v.id)).toMatchObject({
    currentKm: 0,
    notes: null,
    status: 'rented',
  });
});
test('archive/restore enforce statuses, retain history and audit the current staff actor', async () => {
  for (const value of ['available', 'maintenance', 'rented', 'archived']) {
    const v = await create();
    if (value !== 'available') await status(v.id, value);
    const historyId = await contract(v.id, null, 'closed');
    const archived = await transition(v.id, 'archive');
    expect(archived.statusCode).toBe(
      value === 'rented' || value === 'archived' ? 409 : 200,
    );
    if (archived.statusCode === 409)
      expect(archived.json()).toEqual({ error: 'vehicle_status_conflict' });
    else {
      expect((await list({ search: v.plate })).items).toEqual([]);
      expect((await transition(v.id, 'archive')).statusCode).toBe(409);
    }
    const restored = await transition(v.id, 'restore');
    expect(restored.statusCode).toBe(value === 'rented' ? 409 : 200);
    if (restored.statusCode === 200) {
      expect((await list({ search: v.plate })).items[0]!.status).toBe(
        'available',
      );
      expect((await transition(v.id, 'restore')).statusCode).toBe(409);
    }
    expect((await detail(v.id)).contractHistory[0]!.id).toBe(historyId);
    const staffEvents = (await events(v.id)).filter(
      (e) => e.actor_id === f.staffId,
    );
    expect(staffEvents).toHaveLength(
      value === 'rented' ? 1 : value === 'archived' ? 2 : 3,
    );
  }
  for (const url of [
    `/api/vehicles/${randomUUID()}/archive`,
    `/api/vehicles/${randomUUID()}/restore`,
  ])
    expect(
      (await f.inject({ method: 'POST', url, headers: headers() })).statusCode,
    ).toBe(404);
  expect(
    (
      await f.inject({
        url: `/api/vehicles/${randomUUID()}`,
        headers: headers(),
      })
    ).statusCode,
  ).toBe(404);
  expect(
    (await edit(randomUUID(), { notes: 'Missing synthetic vehicle' }))
      .statusCode,
  ).toBe(404);
});
test('re-spelling a vehicle’s own plate is not a duplicate and is stored in capitals as typed', async () => {
  const suffix = randomUUID().slice(0, 5);
  const v = await create({ plate: `AB-123-CD-${suffix}` });
  const respelled = await edit(v.id, { plate: `ab 123 cd ${suffix}` });
  expect(respelled.statusCode, respelled.body).toBe(200);
  expect(vehicleSchema.parse(respelled.json()).plate).toBe(
    `AB 123 CD ${suffix.toUpperCase()}`,
  );
  expect((await list({ search: `AB123CD${suffix}` })).items).toMatchObject([
    { id: v.id, plate: `AB 123 CD ${suffix.toUpperCase()}` },
  ]);
});
test('a vehicle held by a contract awaiting signature stays available without renter or return', async () => {
  const v = await create();
  const held = await contract(
    v.id,
    '2026-09-01T10:00:00Z',
    'awaiting_signature',
  );
  expect(held).toBeTruthy();
  expect((await list({ search: v.plate })).items).toMatchObject([
    {
      id: v.id,
      status: 'available',
      renterName: null,
      plannedReturn: null,
    },
  ]);
  const d = await detail(v.id);
  expect(d.status).toBe('available');
  expect(d.activeContract).toBeNull();
  // Telemetry stays editable: only a rented vehicle refuses km and fuel.
  expect((await edit(v.id, { currentKm: 42 })).statusCode).toBe(200);
});
test('web sessions work and browser Origin protections apply to vehicle writes', async () => {
  await f.resetLimits();
  const flow = await f.web();
  const verified = await f.verify(flow.cookie, totp(f.factor().secret));
  expect(verified.statusCode).toBe(200);
  const cookie = sessionCookie(verified);
  expect(
    (await f.inject({ url: '/api/vehicles', headers: { cookie } })).statusCode,
  ).toBe(200);
  for (const origin of [undefined, 'https://untrusted.example.com']) {
    expect(
      (
        await f.inject({
          method: 'POST',
          url: '/api/vehicles',
          headers: { cookie, ...(origin ? { origin } : {}) },
          payload: payload(),
        })
      ).statusCode,
    ).toBe(401);
  }
  expect(
    (
      await f.inject({
        method: 'POST',
        url: '/api/vehicles',
        headers: { cookie, origin: f.origin },
        payload: payload(),
      })
    ).statusCode,
  ).toBe(201);
});
test('all vehicle methods/HEADs reject anonymous, pending-factor, expired, revoked and inactive sessions', async () => {
  const routes = f.routes.filter((r) => r.url.startsWith('/api/vehicles'));
  const denied = async (credential?: string) => {
    for (const r of routes) {
      const response = await f.inject({
        method: r.method as 'GET',
        url: r.url.replace(':id', randomUUID()),
        ...(credential
          ? { headers: { authorization: `Bearer ${credential}` } }
          : {}),
      });
      expect(response.statusCode, `${r.method} ${r.url}`).toBe(401);
    }
  };
  await denied();
  await f.resetLimits();
  await denied((await f.nativeSignIn()).json().flowToken as string);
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
  const logs = f.logs.join('');
  for (const value of [
    token,
    'AB-123-CD',
    'Synthetic scratch',
    'Must not persist',
    'Last write wins',
  ])
    expect(logs).not.toContain(value);
});
