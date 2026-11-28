import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { beforeAll, afterAll, expect, test } from 'vitest';
import { asActor } from './actor.js';

if (
  process.env.DB_DISPOSABLE !== '1' ||
  !process.env.MIGRATION_DATABASE_URL ||
  !process.env.DATABASE_URL
)
  throw new Error('Disposable owner and runtime databases required');
const owner = new pg.Client({
  connectionString: process.env.MIGRATION_DATABASE_URL,
});
const api = new pg.Client({ connectionString: process.env.DATABASE_URL });
const actor = randomUUID(),
  other = randomUUID(),
  digest = 'c'.repeat(64);
beforeAll(async () => {
  await owner.connect();
  await api.connect();
  for (const id of [actor, other])
    await asActor(
      owner,
      id,
      "insert into staff_profiles(id,created_by,display_name) values ($1,$1,'Synthetic upload tester')",
      [id],
    );
});
afterAll(async () => {
  await Promise.all([owner.end(), api.end()]);
});
async function upload() {
  const id = randomUUID();
  await asActor(
    api,
    actor,
    `insert into uploads(id,created_by,kind,declared_type,declared_size,incoming_key)
    values ($1,$2,'reference_photo','image/jpeg',4,$1::uuid::text)`,
    [id, actor],
  );
  return id;
}
const verify = (id: string, who = actor, db = api) =>
  asActor(db, who, "select verify_upload($1,4,'image/jpeg',$2)", [id, digest]);
const use = (id: string, who = actor, db = api) =>
  asActor(db, who, "select use_upload($1,'reference_photo','photos',$2)", [
    id,
    randomUUID(),
  ]);

test('runtime cannot forge verification/use, delete rows or supply invalid initial metadata', async () => {
  const id = await upload();
  for (const statement of [
    'update uploads set verified_at=now() where id=$1',
    'delete from uploads where id=$1',
    'update uploads set created_by=id where id=$1',
    "insert into uploads(created_by,kind,declared_type,declared_size,incoming_key,verified_at) values ($1,'reference_photo','image/jpeg',4,$1::uuid::text,now())",
  ])
    await expect(asActor(api, actor, statement, [id])).rejects.toMatchObject({
      code: '42501',
    });
  for (const [kind, type, size] of [
    ['signature', 'image/png', 4],
    ['reference_photo', 'image/png', 4],
    ['reference_photo', 'image/jpeg', 5242881],
    ['client_document', 'application/pdf', 10485761],
    ['client_document', 'image/jpeg', 0],
  ]) {
    const key = randomUUID();
    await expect(
      asActor(
        api,
        actor,
        'insert into uploads(id,created_by,kind,declared_type,declared_size,incoming_key) values ($1,$2,$3,$4,$5,$1::uuid::text)',
        [key, actor, kind, type, size],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  }
  await expect(
    api.query(
      "insert into uploads(created_by,kind,declared_type,declared_size,incoming_key) values ($1,'reference_photo','image/jpeg',4,$2)",
      [actor, randomUUID()],
    ),
  ).rejects.toMatchObject({ code: '22023' });
});

test('verification and use happen once, with owner, kind, expiry and metadata checks', async () => {
  const id = await upload();
  await expect(use(id)).rejects.toMatchObject({ code: '55000' });
  await expect(verify(id, other)).rejects.toMatchObject({ code: '55000' });
  await expect(
    asActor(api, actor, "select verify_upload($1,5,'image/jpeg',$2)", [
      id,
      digest,
    ]),
  ).rejects.toMatchObject({ code: '22023' });
  await verify(id);
  await expect(verify(id)).rejects.toMatchObject({ code: '55000' });
  await expect(
    asActor(api, actor, 'select reject_upload($1)', [id]),
  ).rejects.toMatchObject({ code: '55000' });
  await expect(use(id, other)).rejects.toMatchObject({ code: '55000' });
  await expect(
    asActor(api, actor, "select use_upload($1,'damage_photo','photos',$2)", [
      id,
      randomUUID(),
    ]),
  ).rejects.toMatchObject({ code: '55000' });
  await expect(
    asActor(
      api,
      actor,
      "select use_upload($1,'reference_photo','client_documents',$2)",
      [id, randomUUID()],
    ),
  ).rejects.toMatchObject({ code: '22023' });
  await use(id);
  await expect(use(id)).rejects.toMatchObject({ code: '55000' });
  const rejected = await upload();
  await asActor(api, actor, 'select reject_upload($1)', [rejected]);
  await expect(verify(rejected)).rejects.toMatchObject({ code: '55000' });
  await expect(use(rejected)).rejects.toMatchObject({ code: '55000' });
  const expired = await upload();
  await verify(expired);
  await asActor(
    owner,
    actor,
    "update uploads set created_at=clock_timestamp()-interval '24 hours' where id=$1",
    [expired],
  );
  await expect(use(expired)).rejects.toMatchObject({ code: '55000' });
});

test('row locks give concurrent confirmation and use exactly one winner', async () => {
  const second = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await second.connect();
  try {
    const id = await upload();
    const confirmed = await Promise.allSettled([
      verify(id),
      verify(id, actor, second),
    ]);
    expect(confirmed.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const used = await Promise.allSettled([use(id), use(id, actor, second)]);
    expect(used.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  } finally {
    await second.end();
  }
});

test('audit snapshots are exact and use rolls back with the caller transaction', async () => {
  const id = await upload();
  await verify(id);
  const before = (await api.query('select * from uploads where id=$1', [id]))
    .rows[0];
  await api.query('begin');
  await api.query("select set_config('app.actor_id',$1,true)", [actor]);
  await api.query("select use_upload($1,'reference_photo','photos',$2)", [
    id,
    randomUUID(),
  ]);
  await api.query('rollback');
  expect(
    (await api.query('select * from uploads where id=$1', [id])).rows[0],
  ).toEqual(before);
  await use(id);
  const events = (
    await api.query(
      "select actor_id,action,before_values,after_values from audit_events where table_name='uploads' and row_id=$1 order by created_at",
      [id],
    )
  ).rows;
  expect(events.map((r) => [r.actor_id, r.action])).toEqual([
    [actor, 'INSERT'],
    [actor, 'UPDATE'],
    [actor, 'UPDATE'],
  ]);
  expect(events[0].before_values).toBeNull();
  expect(events[0].after_values.verified_at).toBeNull();
  expect(events[1].before_values).toEqual(events[0].after_values);
  expect(events[1].after_values.sha256).toBe(digest);
  expect(events[2].before_values).toEqual(events[1].after_values);
  expect(events[2].after_values.used_by_table).toBe('photos');
});
