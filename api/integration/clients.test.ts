import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  clientSchema,
  clientDetailSchema,
  clientListSchema,
  clientDuplicateWarningSchema,
  createClientSchema,
  missingDepartClientFields,
} from '@mccarriviera/shared';
import { authFixture, sessionCookie, totp } from './auth-fixture.js';
import { withActor } from '../src/db.js';
import { createClients } from '../src/clients.js';

let f: Awaited<ReturnType<typeof authFixture>>;
let token: string;
const matchingFixtureIds: string[] = [];
const headers = () => ({ authorization: `Bearer ${token}` });
beforeAll(async () => {
  f = await authFixture();
  token = await f.native();
}, 30000);
afterAll(async () => {
  if (!f) return;
  try {
    // These fixtures use the ticket's exact examples. Remove only our rows so
    // another run (including the timezone check) can reuse the disposable DB.
    if (matchingFixtureIds.length)
      await withActor(f.owner, f.actorId, (trx) =>
        trx
          .deleteFrom('clients')
          .where('id', 'in', matchingFixtureIds)
          .execute(),
      );
  } finally {
    await f.close();
  }
});
const unique = () => randomUUID().slice(0, 8);
const full = () => ({
  title: 'mme',
  firstName: 'Aléx',
  lastName: `Invented-${unique()}`,
  email: 'alex@example.test',
  phone: `SYN-PHONE-${unique()}`,
  street: '1 Imaginary Street',
  line2: 'Apartment 2',
  postcode: '00000',
  city: 'Fictionville',
  stateRegion: 'Imaginary region',
  country: 'Fictionland',
  localAddress: '2 Imaginary Street',
  localPhone: `SYN-LOCAL-${unique()}`,
  birthDate: '2000-02-29',
  birthPlaceOrCountry: 'Fictionland',
  licenceNumber: `SYN-LIC-${unique()}`,
  licenceIssuedOn: '2020-01-01',
  licenceExpiresOn: '2035-01-01',
  idDocType: 'passport',
  idDocNumber: `SYN-ID-${unique()}`,
  idDocCountry: 'Fictionland',
  idDocIssuedOn: '2021-01-01',
  idDocExpiresOn: '2031-01-01',
});
const post = (input: Record<string, unknown>) =>
  f.inject({
    method: 'POST',
    url: '/api/clients',
    headers: headers(),
    payload: input,
  });
async function create(
  input: Record<string, unknown> = { lastName: `Invented-${unique()}` },
) {
  const response = await post(input);
  expect(response.statusCode, response.body).toBe(201);
  expect(response.headers['cache-control']).toBe('no-store');
  return clientSchema.parse(response.json());
}
async function createMatchingFixture(input: Record<string, unknown>) {
  const c = await create(input);
  matchingFixtureIds.push(c.id);
  return c;
}
async function detail(id: string) {
  const response = await f.inject({
    url: `/api/clients/${id}`,
    headers: headers(),
  });
  expect(response.statusCode, response.body).toBe(200);
  return clientDetailSchema.parse(response.json());
}
async function list(query: Record<string, string | number> = {}) {
  const response = await f.inject({
    url: `/api/clients?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}`,
    headers: headers(),
  });
  expect(response.statusCode, response.body).toBe(200);
  return clientListSchema.parse(response.json());
}
const edit = (id: string, input: Record<string, unknown>) =>
  f.inject({
    method: 'PATCH',
    url: `/api/clients/${id}`,
    headers: headers(),
    payload: input,
  });
const events = (id: string) =>
  f.runtime
    .selectFrom('audit_events')
    .selectAll()
    .where('table_name', '=', 'clients')
    .where('row_id', '=', id)
    .orderBy('created_at')
    .execute();
async function stored(id: string) {
  return (
    await sql<{
      value: unknown;
    }>`select to_jsonb(c) as value from clients c where id = ${id}::uuid`.execute(
      f.runtime,
    )
  ).rows[0]!.value;
}
async function counts() {
  return (
    await sql`select (select count(*) from clients) as clients, (select count(*) from audit_events where table_name = 'clients') as events`.execute(
      f.runtime,
    )
  ).rows[0];
}

test('last-name-only and all-field creation round-trip with readiness, empty collections and exact attributed audit', async () => {
  const started = Date.now();
  const minimal = await create({ lastName: ' OnlySynthetic ' });
  expect(minimal.lastName).toBe(' OnlySynthetic ');
  expect(
    Object.entries(minimal)
      .filter(
        ([key]) => !['lastName', 'id', 'createdAt', 'createdBy'].includes(key),
      )
      .every(([, value]) => value === null),
  ).toBe(true);
  expect(await detail(minimal.id)).toEqual({
    ...minimal,
    missingDepartFields: missingDepartClientFields(minimal),
    documents: [],
    rentalHistory: [],
  });
  expect((await detail(minimal.id)).missingDepartFields).toEqual([
    'firstName',
    'street',
    'postcode',
    'city',
    'licenceNumber',
    'birthDate',
    'idDocNumber',
  ]);
  const input = full();
  const complete = await create(input);
  expect(complete).toMatchObject({ ...input, createdBy: f.staffId });
  expect((await detail(complete.id)).missingDepartFields).toEqual([]);
  for (const c of [minimal, complete]) {
    const audit = await events(c.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'INSERT',
      actor_id: f.staffId,
      before_values: null,
      after_values: await stored(c.id),
    });
    expect(audit[0]!.created_at.getTime()).toBeGreaterThanOrEqual(
      started - 1000,
    );
    expect(audit[0]!.created_at.getTime()).toBeLessThanOrEqual(
      Date.now() + 1000,
    );
  }
});
test('search finds each key, case/accent variants and decomposed accents, and treats wildcards literally', async () => {
  const suffix = unique();
  const c = await create({
    ...full(),
    firstName: `Éloïse${suffix}`,
    lastName: `Dûpré${suffix}`,
  });
  for (const search of [
    c.firstName!,
    c.lastName,
    `eloise${suffix}`,
    `DUPRE${suffix}`,
    `E\u0301loi\u0308se${suffix} Du\u0302pre\u0301${suffix}`,
    `Éloïse${suffix} Dûpré${suffix}`,
    c.phone!,
    c.localPhone!,
    c.licenceNumber!.toLowerCase(),
    c.idDocNumber!,
  ])
    expect((await list({ search })).items.map((item) => item.id)).toContain(
      c.id,
    );
  expect((await list({ search: `NoMatch-${unique()}` })).items).toEqual([]);
  const literal = await create({ lastName: `Literal${suffix}%_` });
  await create({ lastName: `Literal${suffix}ab` });
  expect(
    (await list({ search: `${suffix}%_` })).items.map((item) => item.id),
  ).toEqual([literal.id]);
  const result = (await list({ search: c.licenceNumber! })).items[0]!;
  expect(result).toEqual({
    id: c.id,
    firstName: c.firstName,
    lastName: c.lastName,
    birthDate: c.birthDate,
    city: c.city,
  });
});
test('accented and mixed-case searches find clients stored without accents', async () => {
  const suffix = unique();
  const c = await create({
    firstName: `Helene${suffix}`,
    lastName: `Lefevre${suffix}`,
  });
  for (const search of [
    `Hélène${suffix}`,
    `LEFÈVRE${suffix}`,
    `Léfèvre${suffix}`,
    `hélène${suffix} lefèvre${suffix}`,
  ]) {
    const found = await list({ search });
    expect(
      found.items.map((item) => item.id),
      search,
    ).toEqual([c.id]);
    expect(found.total).toBe(1);
  }
});
test('every name word matches either name in any order, with partial words, whitespace and accents', async () => {
  const c = await createMatchingFixture({
    firstName: 'Jean',
    lastName: 'Dupont',
  });
  await createMatchingFixture({
    firstName: 'Jean',
    lastName: `Other-${unique()}`,
  });
  await createMatchingFixture({
    firstName: 'Camille',
    lastName: `Dupart-${unique()}`,
  });
  for (const search of [
    'Dupont Jean',
    'jean dupont',
    'DUPONT',
    'dup je',
    '  dupont  \t jean  ',
    'je dup je',
  ]) {
    const found = await list({ search });
    expect(
      found.items.map((item) => item.id),
      search,
    ).toEqual([c.id]);
    expect(found.total).toBe(1);
  }
  for (const search of ['Dupont Jean absentword', 'Dupont Camille']) {
    const found = await list({ search });
    expect(found.items, search).toEqual([]);
    expect(found.total).toBe(0);
  }
  const suffix = unique();
  const accented = await createMatchingFixture({
    firstName: `Éloïse${suffix}`,
    lastName: `Du\u0302pre\u0301${suffix}`,
  });
  const surnameOnly = await createMatchingFixture({
    lastName: `Éloïse Dupre${suffix}`,
  });
  for (const search of [
    `DUPRÉ${suffix} E\u0301loi\u0308se${suffix}`,
    `eloise${suffix} dupre${suffix}`,
  ]) {
    const found = await list({ search });
    expect(found.items.map((item) => item.id)).toEqual([accented.id]);
    expect(found.total).toBe(1);
  }
  const found = await list({ search: `dupré${suffix} éloïse` });
  expect(found.items.map((item) => item.id).sort()).toEqual(
    [accented.id, surnameOnly.id].sort(),
  );
  expect(found.total).toBe(2);
});
test('home and local phones match every separator spelling in both directions and preserve stored text', async () => {
  const spellings = [
    '06 12 34 56 78',
    '06.12.34.56.78',
    '0612345678',
    '06-12-34-56-78',
    '06/12/34/56/78',
  ];
  const fixtures = [];
  for (const [field, column] of [
    ['phone', 'phone'],
    ['localPhone', 'local_phone'],
  ] as const) {
    for (const value of spellings) {
      const c = await createMatchingFixture({
        lastName: `Phone-${unique()}`,
        [field]: value,
      });
      fixtures.push({ id: c.id, field, column, value });
    }
  }
  const unrelated = await createMatchingFixture({
    lastName: `PhoneOther-${unique()}`,
    phone: '0899001122',
    localPhone: '0899001122',
  });
  const ids = fixtures.map((c) => c.id).sort();
  for (const search of [...spellings, '06-12/34.56 78', '12/34-56']) {
    const found = await list({ search });
    expect(found.items.map((item) => item.id).sort(), search).toEqual(ids);
    expect(found.total).toBe(ids.length);
    expect(found.items.map((item) => item.id)).not.toContain(unrelated.id);
  }
  for (const { id, field, column, value } of fixtures) {
    expect(await detail(id)).toMatchObject({ [field]: value });
    expect(await stored(id)).toMatchObject({ [column]: value });
  }
});
test.each([
  ['licenceNumber', 'licence_number'],
  ['idDocNumber', 'id_doc_number'],
] as const)(
  '%s search ignores case and all four separators in either direction',
  async (field, column) => {
    const suffix = unique();
    const spellings = [`12AB34567${suffix}`, `12ab 34-56.7/${suffix}`];
    const clients = [];
    for (const value of spellings)
      clients.push(
        await createMatchingFixture({
          lastName: `Number-${unique()}`,
          [field]: value,
          confirmDuplicates: true,
        }),
      );
    await createMatchingFixture({
      lastName: `NumberOther-${unique()}`,
      [field]: `98CD76543${suffix}`,
    });
    for (const search of [
      ...spellings,
      `12aB-34567${suffix}`,
      `34/56.7${suffix}`,
    ]) {
      const found = await list({ search });
      expect(found.items.map((item) => item.id).sort(), search).toEqual(
        clients.map((c) => c.id).sort(),
      );
      expect(found.total).toBe(2);
    }
    for (const [i, c] of clients.entries()) {
      expect(await detail(c.id)).toMatchObject({ [field]: spellings[i] });
      expect(await stored(c.id)).toMatchObject({ [column]: spellings[i] });
    }
  },
);
test('separator-only numbers supply no search or duplicate criterion, while literal names still match', async () => {
  for (const value of [null, '', '--', ' /.- '])
    await createMatchingFixture({
      lastName: `Separator-${unique()}`,
      phone: value,
      localPhone: value,
      licenceNumber: value,
      idDocNumber: value,
    });
  for (const search of ['--', ' - . / ']) {
    const found = await list({ search });
    expect(found.items).toEqual([]);
    expect(found.total).toBe(0);
  }
  const c = await createMatchingFixture({ lastName: `Literal--${unique()}` });
  const found = await list({ search: '--' });
  expect(found.items.map((item) => item.id)).toEqual([c.id]);
  expect(found.total).toBe(1);
});
test('name and number searches keep wildcards, quotes and SQL-looking text literal', async () => {
  for (const field of [
    'lastName',
    'phone',
    'localPhone',
    'licenceNumber',
    'idDocNumber',
  ]) {
    for (const literal of ['%', '_', "' OR 1=1 --"]) {
      const marker = `Literal${unique()}`;
      const c = await createMatchingFixture({
        lastName: `Safe-${unique()}`,
        [field]: `${marker}${literal}`,
      });
      await createMatchingFixture({
        lastName: `Safe-${unique()}`,
        [field]: `${marker}ab`,
      });
      const found = await list({ search: `${marker}${literal}` });
      expect(found.items.map((item) => item.id)).toEqual([c.id]);
      expect(found.total).toBe(1);
    }
  }
});
test('empty-query alphabetical listing and stable last-name/first-name/UUID pagination', async () => {
  const group = unique();
  const a = await create({ lastName: `AA-${group}`, firstName: 'Alex' });
  const b = await create({ lastName: `BB-${group}`, firstName: 'Alex' });
  const c = await create({ lastName: `BB-${group}`, firstName: 'Sam' });
  const d = await create({ lastName: `BB-${group}`, firstName: 'Sam' });
  const expected = [a.id, b.id, ...[c.id, d.id].sort()];
  const all = await list({ search: group });
  expect(all.total).toBe(4);
  expect(all.items.map((item) => item.id)).toEqual(expected);
  const pages = await Promise.all(
    [1, 2, 3].map((page) => list({ search: group, page, pageSize: 2 })),
  );
  expect(pages.map((page) => page.total)).toEqual([4, 4, 4]);
  expect(pages.flatMap((page) => page.items.map((item) => item.id))).toEqual(
    expected,
  );
  expect(
    (await list({ pageSize: 100 })).items
      .filter((item) => item.lastName.endsWith(group))
      .map((item) => item.id),
  ).toEqual(expected);
});
test('each duplicate rule warns without insert/audit, absent/false confirmation refuses, explicit confirmation saves a distinct record', async () => {
  for (const rule of ['name', 'licence', 'id', 'combined']) {
    const input = full();
    const original = await create(input);
    const before = await detail(original.id);
    const candidate: Record<string, unknown> = {
      lastName: `Other-${unique()}`,
    };
    if (rule === 'name' || rule === 'combined')
      Object.assign(candidate, {
        firstName: 'alex',
        lastName: input.lastName.toUpperCase(),
        birthDate: input.birthDate,
      });
    if (rule === 'licence' || rule === 'combined')
      candidate.licenceNumber = ` ${input.licenceNumber.toLowerCase()} `;
    if (rule === 'id' || rule === 'combined')
      candidate.idDocNumber = input.idDocNumber;
    const baseline = await counts();
    for (const confirmation of [undefined, false]) {
      const response = await post({
        ...candidate,
        ...(confirmation === undefined
          ? {}
          : { confirmDuplicates: confirmation }),
      });
      expect(response.statusCode, response.body).toBe(200);
      const warning = clientDuplicateWarningSchema.parse(response.json());
      expect(warning.candidates.map((c) => c.id)).toEqual([original.id]);
      expect(await counts()).toEqual(baseline);
    }
    const saved = await create({ ...candidate, confirmDuplicates: true });
    expect(saved.id).not.toBe(original.id);
    expect(await detail(original.id)).toEqual(before);
    expect(await events(saved.id)).toHaveLength(1);
    if (candidate.licenceNumber)
      expect(saved.licenceNumber).toBe(candidate.licenceNumber);
  }
});
test.each([
  ['licenceNumber', 'licence_number'],
  ['idDocNumber', 'id_doc_number'],
] as const)(
  '%s duplicates ignore separators in both directions; confirmation preserves values and attributes the insert',
  async (field, column) => {
    for (const [existing, incoming] of [
      ['12AB 34567', '12ab-34567'],
      ['12ab-34567', '12AB 34567'],
      ['12AB 34-56.7/', '12ab34567'],
      ['12ab34567', '12AB 34-56.7/'],
    ]) {
      const suffix = unique();
      const spellings = [`${existing}${suffix}`, `${incoming}${suffix}`];
      const original = await createMatchingFixture({
        lastName: `Original-${unique()}`,
        [field]: spellings[0],
      });
      const before = await detail(original.id);
      const input = {
        lastName: `Other-${unique()}`,
        phone: '06 12-34.56/78',
        localPhone: '06/98.76-54 32',
        [field]: spellings[1],
      };
      const baseline = await counts();
      for (const confirmation of [undefined, false]) {
        const response = await post({
          ...input,
          ...(confirmation === undefined
            ? {}
            : { confirmDuplicates: confirmation }),
        });
        expect(response.statusCode, response.body).toBe(200);
        const warning = clientDuplicateWarningSchema.parse(response.json());
        expect(warning.candidates.map((c) => c.id)).toEqual([original.id]);
        expect(await counts()).toEqual(baseline);
      }
      const saved = await createMatchingFixture({
        ...input,
        confirmDuplicates: true,
      });
      expect(saved.id).not.toBe(original.id);
      expect(await detail(saved.id)).toMatchObject(input);
      expect(await stored(saved.id)).toMatchObject({
        [column]: spellings[1],
        phone: input.phone,
        local_phone: input.localPhone,
      });
      expect(await detail(original.id)).toEqual(before);
      const audit = await events(saved.id);
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: 'INSERT',
        actor_id: f.staffId,
        before_values: null,
        after_values: await stored(saved.id),
      });
    }
  },
);
test('missing dates and absent, empty or whitespace-only identifiers do not match one another', async () => {
  const lastName = `Same-${unique()}`;
  await create({ lastName });
  for (const identifiers of [
    {},
    { licenceNumber: '', idDocNumber: '' },
    { licenceNumber: ' ', idDocNumber: '\t', birthDate: null },
  ])
    await create({ lastName, ...identifiers });
  const first = await create({
    lastName: `Birth-${unique()}`,
    birthDate: '2000-01-01',
  });
  await create({ lastName: first.lastName, birthDate: '2001-01-01' });
  await create({
    lastName: first.lastName,
    firstName: 'Different',
    birthDate: '2000-01-01',
  });
});
test('every field is editable, null clears optional values, omissions persist, last write wins and signed snapshots remain identical', async () => {
  const c = await create();
  const vehicleId = randomUUID(),
    contractId = randomUUID();
  await withActor(f.owner, f.actorId, async (trx) => {
    await trx
      .insertInto('vehicles')
      .values({
        id: vehicleId,
        created_by: f.actorId,
        plate: `S-${unique().toUpperCase()}`,
        make_model: 'Synthetic vehicle',
        current_fuel: 8,
      })
      .execute();
    await trx
      .insertInto('contracts')
      .values({
        id: contractId,
        created_by: f.actorId,
        vehicle_id: vehicleId,
        status: 'closed',
      })
      .execute();
    await trx
      .insertInto('contract_drivers')
      .values({
        contract_id: contractId,
        client_id: c.id,
        role: 'renter',
        created_by: f.actorId,
      })
      .execute();
    await trx
      .insertInto('contract_revisions')
      .values({
        contract_id: contractId,
        revision_no: 1,
        kind: 'departure',
        created_by: f.actorId,
        renter_first_name: 'Signed Alex',
        renter_last_name: c.lastName,
        renter_birth_date: '2000-01-01',
        renter_street: 'Signed synthetic street',
        signed_at: new Date(),
      })
      .execute();
  });
  const snapshot = () =>
    f.owner
      .selectFrom('contract_revisions')
      .selectAll()
      .where('contract_id', '=', contractId)
      .execute();
  const beforeSnapshot = await snapshot();
  const before = await stored(c.id);
  const input = { ...full(), title: 'm', idDocType: 'id_card' };
  const response = await edit(c.id, input);
  expect(response.statusCode, response.body).toBe(200);
  expect(clientSchema.parse(response.json())).toEqual({
    ...input,
    id: c.id,
    createdAt: c.createdAt,
    createdBy: c.createdBy,
  });
  const after = await stored(c.id);
  expect((await events(c.id)).at(-1)).toMatchObject({
    action: 'UPDATE',
    actor_id: f.staffId,
    before_values: before,
    after_values: after,
  });
  const cleared = Object.fromEntries(
    Object.keys(input)
      .filter((key) => key !== 'lastName')
      .map((key) => [key, null]),
  );
  expect((await edit(c.id, cleared)).statusCode).toBe(200);
  expect(await detail(c.id)).toMatchObject({
    ...cleared,
    lastName: input.lastName,
  });
  for (const firstName of ['First edit', 'Last edit'])
    expect((await edit(c.id, { firstName })).statusCode).toBe(200);
  expect(await detail(c.id)).toMatchObject({
    firstName: 'Last edit',
    lastName: input.lastName,
    createdAt: c.createdAt,
    createdBy: c.createdBy,
  });
  expect((await events(c.id)).at(-1)).toMatchObject({
    before_values: { first_name: 'First edit' },
    after_values: { first_name: 'Last edit' },
  });
  expect(await snapshot()).toEqual(beforeSnapshot);
});
test('invalid HTTP writes are atomic; unknown valid UUIDs return 404 and restricted failed transactions leave no audit', async () => {
  const c = await create();
  const baseline = await counts();
  const before = await detail(c.id);
  for (const input of [
    { lastName: '' },
    { lastName: ' \t' },
    { lastName: 'x'.repeat(81) },
    { birthDate: '9999-12-31' },
    { birthDate: '2025-02-29' },
    { birthDate: '0000-01-01' },
    { licenceIssuedOn: '0000-01-01' },
    { idDocType: 'licence' },
    { createdBy: f.staffId },
  ]) {
    expect(
      (await post({ lastName: 'Invalid synthetic', ...input })).statusCode,
    ).toBe(400);
    expect((await edit(c.id, input)).statusCode).toBe(400);
  }
  for (const url of [
    '/api/clients/not-a-uuid',
    '/api/clients?page=0',
    '/api/clients?pageSize=101',
    '/api/clients?search=a&search=b',
    '/api/clients?extra=private',
  ])
    expect((await f.inject({ url, headers: headers() })).statusCode).toBe(400);
  expect(
    (
      await f.inject({
        url: `/api/clients/${randomUUID()}`,
        headers: headers(),
      })
    ).statusCode,
  ).toBe(404);
  expect(
    (await edit(randomUUID(), { firstName: 'Missing synthetic' })).statusCode,
  ).toBe(404);
  await expect(
    createClients(f.runtime).create(
      randomUUID(),
      createClientSchema.parse({ lastName: 'Rolled back synthetic' }),
    ),
  ).rejects.toMatchObject({ code: '23503' });
  expect(await counts()).toEqual(baseline);
  expect(await detail(c.id)).toEqual(before);
});
test('real browser sessions can read and write, with trusted Origin required for POST and PATCH', async () => {
  await f.resetLimits();
  const flow = await f.web();
  const verified = await f.verify(flow.cookie, totp(f.factor().secret));
  expect(verified.statusCode).toBe(200);
  const cookie = sessionCookie(verified);
  expect(
    (await f.inject({ url: '/api/clients', headers: { cookie } })).statusCode,
  ).toBe(200);
  const c = await create();
  for (const origin of [undefined, 'https://untrusted.example.test']) {
    for (const request of [
      {
        method: 'POST',
        url: '/api/clients',
        payload: { lastName: 'Browser synthetic' },
      },
      {
        method: 'PATCH',
        url: `/api/clients/${c.id}`,
        payload: { firstName: 'Browser synthetic' },
      },
    ] as const)
      expect(
        (
          await f.inject({
            ...request,
            headers: { cookie, ...(origin ? { origin } : {}) },
          })
        ).statusCode,
      ).toBe(401);
  }
  expect(
    (
      await f.inject({
        method: 'POST',
        url: '/api/clients',
        headers: { cookie, origin: f.origin },
        payload: { lastName: 'Browser synthetic' },
      })
    ).statusCode,
  ).toBe(201);
  expect(
    (
      await f.inject({
        method: 'PATCH',
        url: `/api/clients/${c.id}`,
        headers: { cookie, origin: f.origin },
        payload: { firstName: 'Browser synthetic' },
      })
    ).statusCode,
  ).toBe(200);
});
test('every method/HEAD rejects anonymous, pending-factor, expired/revoked and inactive sessions; captured logs contain no personal values', async () => {
  const routes = f.routes.filter((r) => r.url.startsWith('/api/clients'));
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
      expect(response.headers['cache-control']).toBe('no-store');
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
  for (const value of [
    token,
    'Aléx',
    'Dûpré',
    'Imaginary Street',
    'example.test',
    'SYN-PHONE',
    'SYN-LOCAL',
    'SYN-LIC',
    'SYN-ID',
    '2000-02-29',
    'Fictionville',
    'Invalid synthetic',
    'Jean',
    'Dupont',
    '0612345678',
    '06 12 34 56 78',
    '12AB',
    '12ab',
    'Literal',
    "' OR 1=1 --",
  ])
    expect(f.logs.join('')).not.toContain(value);
});
