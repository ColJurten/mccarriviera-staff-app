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
const actor = randomUUID();
const migration = await readFile(
  new URL(
    '../migrations/20261129000000_contract_number_access_and_vehicle_hold.sql',
    import.meta.url,
  ),
  'utf8',
);
const [up, down] = migration.split('-- migrate:down');
const staleGrants =
  'GRANT EXECUTE ON FUNCTION public.reserve_contract_number(uuid,integer,uuid), public.confirm_contract_number(uuid,varchar) TO mcr_api';

async function helperAccess() {
  return (
    await owner.query(`
      SELECT p.proname,
        has_function_privilege('mcr_api',p.oid,'EXECUTE') AS api,
        has_function_privilege(current_user,p.oid,'EXECUTE') AS owner
      FROM pg_proc p WHERE p.oid IN (
        'public.reserve_contract_number(uuid,integer,uuid)'::regprocedure,
        'public.confirm_contract_number(uuid,varchar)'::regprocedure)
      ORDER BY p.proname`)
  ).rows;
}
const privateHelpers = [
  { proname: 'confirm_contract_number', api: false, owner: true },
  { proname: 'reserve_contract_number', api: false, owner: true },
];
async function indexDefinition() {
  return (
    await owner.query(
      "SELECT pg_get_indexdef('public.contracts_one_active_vehicle'::regclass) AS definition",
    )
  ).rows[0].definition as string;
}
async function newVehicle() {
  const id = randomUUID();
  await owner.query(
    "INSERT INTO vehicles(id,created_by,plate,current_fuel,make_model) VALUES ($1,$2,$3,8,'Synthetic migration car')",
    [id, actor, `M-${id.slice(0, 8).toUpperCase()}`],
  );
  return id;
}

beforeAll(async () => {
  await owner.connect();
  await asActor(
    owner,
    actor,
    "INSERT INTO staff_profiles(id,created_by,display_name) VALUES ($1,$1,'Synthetic migration operator')",
    [actor],
  );
});
afterAll(async () => {
  await owner.end();
});

test('down/up restores the held-status index and revokes stale helper grants without changing contracts', async () => {
  await owner.query('BEGIN');
  try {
    await owner.query("SELECT set_config('app.actor_id',$1,true)", [actor]);
    const vehicle = await newVehicle();
    const contract = randomUUID();
    await owner.query(
      "INSERT INTO contracts(id,created_by,vehicle_id,status) VALUES ($1,$2,$3,'awaiting_signature')",
      [contract, actor, vehicle],
    );
    const rows = await owner.query('SELECT * FROM contracts WHERE id=$1', [
      contract,
    ]);
    const index = await indexDefinition();
    expect(index).toContain('awaiting_signature');
    expect(await helperAccess()).toEqual(privateHelpers);

    await owner.query(down!);
    expect(await indexDefinition()).not.toContain('awaiting_signature');
    expect(await indexDefinition()).toContain("status)::text = 'active'");
    expect(await helperAccess()).toEqual(privateHelpers);
    await owner.query(staleGrants);
    expect((await helperAccess()).every((row) => row.api === true)).toBe(true);

    await owner.query(up!);
    expect(await indexDefinition()).toBe(index);
    expect(await helperAccess()).toEqual(privateHelpers);
    expect(
      (await owner.query('SELECT * FROM contracts WHERE id=$1', [contract]))
        .rows,
    ).toEqual(rows.rows);
    const number = (
      await owner.query(
        'SELECT reserve_contract_number($1,8999,$2) AS number',
        [contract, actor],
      )
    ).rows[0].number;
    expect(
      (
        await owner.query('SELECT confirm_contract_number($1,$2) AS number', [
          contract,
          number,
        ])
      ).rows[0].number,
    ).toBe(number);
  } finally {
    await owner.query('ROLLBACK');
  }
});

test.each([
  ['awaiting_signature', 'awaiting_signature'],
  ['awaiting_signature', 'active'],
])(
  'up rejects existing %s/%s conflicts clearly and rolls back without data or grant changes',
  async (first, second) => {
    await owner.query('BEGIN');
    try {
      await owner.query("SELECT set_config('app.actor_id',$1,true)", [actor]);
      await owner.query(down!);
      await owner.query(staleGrants);
      const vehicle = await newVehicle();
      const contracts = [randomUUID(), randomUUID()];
      await owner.query(
        'INSERT INTO contracts(id,created_by,vehicle_id,status) VALUES ($1,$2,$3,$4),($5,$2,$3,$6)',
        [contracts[0], actor, vehicle, first, contracts[1], second],
      );
      const rows = await owner.query(
        'SELECT * FROM contracts WHERE vehicle_id=$1 ORDER BY id',
        [vehicle],
      );
      const index = await indexDefinition();
      const access = await helperAccess();
      expect(access.every((row) => row.api === true)).toBe(true);

      await owner.query('SAVEPOINT conflicting_migration');
      await expect(owner.query(up!)).rejects.toMatchObject({
        code: '23505',
        message:
          'Cannot enforce vehicle holds: existing contracts share a vehicle in awaiting_signature or active status',
        hint: 'Resolve conflicting contracts before retrying this migration.',
      });
      await owner.query('ROLLBACK TO SAVEPOINT conflicting_migration');
      expect(await indexDefinition()).toBe(index);
      expect(await helperAccess()).toEqual(access);
      expect(
        (
          await owner.query(
            'SELECT * FROM contracts WHERE vehicle_id=$1 ORDER BY id',
            [vehicle],
          )
        ).rows,
      ).toEqual(rows.rows);

      // Resolving the synthetic conflict permits a retry; up never chooses a row.
      await owner.query("UPDATE contracts SET status='closed' WHERE id=$1", [
        contracts[1],
      ]);
      await owner.query(up!);
      expect(await helperAccess()).toEqual(privateHelpers);
      expect(await indexDefinition()).toContain('awaiting_signature');
    } finally {
      await owner.query('ROLLBACK');
    }
  },
);
