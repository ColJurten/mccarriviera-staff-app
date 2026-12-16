import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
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
const runtime = new pg.Client({ connectionString: process.env.DATABASE_URL });
const actor = randomUUID();
const migration = await readFile(
  new URL(
    '../migrations/20261216000000_vehicle_management.sql',
    import.meta.url,
  ),
  'utf8',
);
const [up, down] = migration.split('-- migrate:down');
beforeAll(async () => {
  await owner.connect();
  await runtime.connect();
  await asActor(
    owner,
    actor,
    "INSERT INTO staff_profiles(id,created_by,display_name) VALUES ($1,$1,'Synthetic fleet operator')",
    [actor],
  );
});
afterAll(async () => {
  await Promise.all([owner.end(), runtime.end()]);
});
async function newVehicle(status: string) {
  const id = randomUUID();
  await asActor(
    owner,
    actor,
    "INSERT INTO vehicles(id,created_by,plate,make_model,current_fuel,status) VALUES ($1,$2,$3,'Synthetic fleet car',8,$4)",
    [id, actor, `V-${id.slice(0, 8).toUpperCase()}`, status],
  );
  return id;
}
test('normalized plate uniqueness rejects AB-123-CD versus ab 123 cd after capitalization', async () => {
  await owner.query('BEGIN');
  try {
    await owner.query("SELECT set_config('app.actor_id',$1,true)", [actor]);
    // The fixture can already exist after an earlier disposable-stack test run.
    await owner.query(
      "INSERT INTO vehicles(created_by,plate,make_model,current_fuel) VALUES ($1,' AB-123-CD ','Synthetic normalization fixture',8) ON CONFLICT DO NOTHING",
      [actor],
    );
    await owner.query('SAVEPOINT duplicate_plate');
    await expect(
      owner.query(
        "INSERT INTO vehicles(created_by,plate,make_model,current_fuel) VALUES ($1,$2,'Synthetic duplicate',8)",
        [actor, 'ab 123 cd'.toUpperCase()],
      ),
    ).rejects.toMatchObject({
      code: '23505',
      constraint: 'vehicles_normalized_plate',
    });
    await owner.query('ROLLBACK TO SAVEPOINT duplicate_plate');
  } finally {
    await owner.query('ROLLBACK');
  }
});
test('runtime transitions archive available/maintenance, restore only archived and retain audited rows', async () => {
  for (const status of ['available', 'maintenance']) {
    const id = await newVehicle(status);
    await asActor(runtime, actor, 'SELECT archive_vehicle($1)', [id]);
    expect(
      (await runtime.query('SELECT status FROM vehicles WHERE id=$1', [id]))
        .rows[0].status,
    ).toBe('archived');
    await asActor(runtime, actor, 'SELECT restore_vehicle($1)', [id]);
    expect(
      (await runtime.query('SELECT status FROM vehicles WHERE id=$1', [id]))
        .rows[0].status,
    ).toBe('available');
    const events = (
      await runtime.query(
        "SELECT actor_id,before_values->>'status' AS before,after_values->>'status' AS after FROM audit_events WHERE table_name='vehicles' AND row_id=$1 ORDER BY created_at",
        [id],
      )
    ).rows;
    expect(events).toEqual([
      { actor_id: actor, before: null, after: status },
      { actor_id: actor, before: status, after: 'archived' },
      { actor_id: actor, before: 'archived', after: 'available' },
    ]);
  }
});
test('runtime cannot update status directly; illegal transitions, missing rows and missing actors fail', async () => {
  for (const status of ['available', 'rented', 'maintenance', 'archived']) {
    const id = await newVehicle(status);
    await expect(
      asActor(
        runtime,
        actor,
        "UPDATE vehicles SET status='archived' WHERE id=$1",
        [id],
      ),
    ).rejects.toMatchObject({ code: '42501' });
    if (status === 'rented' || status === 'archived')
      await expect(
        asActor(runtime, actor, 'SELECT archive_vehicle($1)', [id]),
      ).rejects.toMatchObject({ code: '55000' });
    if (status !== 'archived')
      await expect(
        asActor(runtime, actor, 'SELECT restore_vehicle($1)', [id]),
      ).rejects.toMatchObject({ code: '55000' });
    await expect(
      runtime.query('SELECT archive_vehicle($1)', [id]),
    ).rejects.toMatchObject({ code: '22023' });
    expect(
      (await runtime.query('SELECT status FROM vehicles WHERE id=$1', [id]))
        .rows[0].status,
    ).toBe(status);
    expect(
      (
        await runtime.query(
          "SELECT count(*)::int AS count FROM audit_events WHERE table_name='vehicles' AND row_id=$1",
          [id],
        )
      ).rows[0].count,
    ).toBe(1);
  }
  for (const action of ['archive', 'restore'])
    await expect(
      asActor(runtime, actor, `SELECT ${action}_vehicle($1)`, [randomUUID()]),
    ).rejects.toMatchObject({ code: 'P0002' });
});
test('transition functions are security definers with fixed safe paths, executable only by owner/API', async () => {
  const rows = (
    await owner.query(`SELECT proname,prosecdef,proconfig,
    has_function_privilege('mcr_api', oid, 'EXECUTE') AS api,
    EXISTS(SELECT FROM aclexplode(proacl) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public
    FROM pg_proc WHERE oid IN ('public.archive_vehicle(uuid)'::regprocedure,'public.restore_vehicle(uuid)'::regprocedure) ORDER BY proname`)
  ).rows;
  expect(rows).toEqual(
    ['archive_vehicle', 'restore_vehicle'].map((proname) => ({
      proname,
      prosecdef: true,
      proconfig: ['search_path=pg_catalog, public, pg_temp'],
      api: true,
      public: false,
    })),
  );
});
test('fuel migration reverses/reapplies without changing rows or runtime status grants', async () => {
  await owner.query('BEGIN');
  try {
    const before = (await owner.query('SELECT * FROM vehicles ORDER BY id'))
      .rows;
    await owner.query(down!);
    expect(
      (
        await owner.query(
          "SELECT is_nullable FROM information_schema.columns WHERE table_name='vehicles' AND column_name='current_fuel'",
        )
      ).rows[0].is_nullable,
    ).toBe('YES');
    await owner.query(up!);
    expect(
      (
        await owner.query(
          "SELECT is_nullable FROM information_schema.columns WHERE table_name='vehicles' AND column_name='current_fuel'",
        )
      ).rows[0].is_nullable,
    ).toBe('NO');
    expect(
      (await owner.query('SELECT * FROM vehicles ORDER BY id')).rows,
    ).toEqual(before);
    expect(
      (
        await owner.query(
          "SELECT has_column_privilege('mcr_api','vehicles','status','UPDATE') AS allowed",
        )
      ).rows[0].allowed,
    ).toBe(false);
  } finally {
    await owner.query('ROLLBACK');
  }
});
test('fuel migration refuses legacy nulls without backfilling, then succeeds after explicit correction', async () => {
  await owner.query('BEGIN');
  try {
    await owner.query("SELECT set_config('app.actor_id',$1,true)", [actor]);
    await owner.query(down!);
    const id = randomUUID();
    await owner.query(
      "INSERT INTO vehicles(id,created_by,plate,make_model) VALUES ($1,$2,$3,'Synthetic legacy fuel')",
      [id, actor, `V-${id.slice(0, 8).toUpperCase()}`],
    );
    await owner.query('SAVEPOINT missing_fuel');
    await expect(owner.query(up!)).rejects.toMatchObject({
      code: '23502',
      message:
        'Cannot require vehicle fuel: existing vehicles have no current_fuel',
      hint: 'Correct missing fuel values before retrying this migration.',
    });
    await owner.query('ROLLBACK TO SAVEPOINT missing_fuel');
    expect(
      (await owner.query('SELECT current_fuel FROM vehicles WHERE id=$1', [id]))
        .rows[0].current_fuel,
    ).toBeNull();
    expect(
      (
        await owner.query(
          "SELECT to_regprocedure('public.archive_vehicle(uuid)') AS function",
        )
      ).rows[0].function,
    ).toBeNull();
    await owner.query('UPDATE vehicles SET current_fuel=4 WHERE id=$1', [id]);
    await owner.query(up!);
    await owner.query('SAVEPOINT null_write');
    await expect(
      owner.query('UPDATE vehicles SET current_fuel=NULL WHERE id=$1', [id]),
    ).rejects.toMatchObject({ code: '23502' });
    await owner.query('ROLLBACK TO SAVEPOINT null_write');
    expect(
      (await owner.query('SELECT current_fuel FROM vehicles WHERE id=$1', [id]))
        .rows[0].current_fuel,
    ).toBe(4);
  } finally {
    await owner.query('ROLLBACK');
  }
});
