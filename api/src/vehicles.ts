import { sql, type Kysely, type Selectable } from 'kysely';
import {
  vehicleSchema,
  vehicleListSchema,
  vehicleDetailSchema,
  vehicleContractSchema,
  type CreateVehicle,
  type EditVehicle,
  type VehicleListQuery,
} from '@mccarriviera/shared';
import type { DB, Vehicles as VehicleRow } from './db/generated.js';
import { withActor } from './db.js';

export class VehicleFailure extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 503,
    readonly code: string,
  ) {
    super(code);
  }
}
function vehicle(row: Selectable<VehicleRow>) {
  return vehicleSchema.parse({
    id: row.id,
    plate: row.plate,
    makeModel: row.make_model,
    colour: row.colour,
    fuelType: row.fuel_type,
    currentKm: row.current_km,
    currentFuel: row.current_fuel,
    notes: row.notes,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by,
  });
}
function writeValues(input: EditVehicle) {
  return {
    ...(input.plate !== undefined ? { plate: input.plate.toUpperCase() } : {}),
    ...(input.makeModel !== undefined ? { make_model: input.makeModel } : {}),
    ...(input.colour !== undefined ? { colour: input.colour } : {}),
    ...(input.fuelType !== undefined ? { fuel_type: input.fuelType } : {}),
    ...(input.currentKm !== undefined ? { current_km: input.currentKm } : {}),
    ...(input.currentFuel !== undefined
      ? { current_fuel: input.currentFuel }
      : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
  };
}
async function plateConflict<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const pg = error as { code?: string; constraint?: string };
    if (pg.code === '23505' && pg.constraint === 'vehicles_normalized_plate')
      throw new VehicleFailure(409, 'vehicle_plate_exists');
    throw error;
  }
}
const iso = (value: Date | null) => value?.toISOString() ?? null;
// pg returns date columns as strings; generated timestamp types also allow Dates.
const date = (value: Date | string) =>
  typeof value === 'string' ? value : value.toISOString().slice(0, 10);

export function createVehicles(db: Kysely<DB>) {
  const contracts = (connection: Kysely<DB>, id: string) =>
    connection
      .selectFrom('contracts as c')
      .leftJoin('contract_revisions as r', (join) =>
        join
          .onRef('r.contract_id', '=', 'c.id')
          .onRef('r.revision_no', '=', 'c.current_revision_no'),
      )
      .select([
        'c.id',
        'c.number',
        'c.status',
        'c.created_at',
        'r.departure_at',
        'r.planned_return',
        sql<
          string | null
        >`nullif(concat_ws(' ', r.renter_first_name, r.renter_last_name), '')`.as(
          'renter_name',
        ),
        sql<Date | null>`(select i.at from inspections i where i.contract_id = c.id and i.stage = 'return' and i.status = 'completed' order by i.at desc, i.id limit 1)`.as(
          'returned_at',
        ),
      ])
      .where('c.vehicle_id', '=', id)
      .orderBy('c.created_at', 'desc')
      .orderBy('c.id', 'desc');

  return {
    async create(actor: string, input: CreateVehicle) {
      return plateConflict(() =>
        withActor(db, actor, async (trx) =>
          vehicle(
            await trx
              .insertInto('vehicles')
              .values({
                ...writeValues(input),
                plate: input.plate.toUpperCase(),
                make_model: input.makeModel,
                current_km: input.currentKm,
                current_fuel: input.currentFuel,
                created_by: actor,
              })
              .returningAll()
              .executeTakeFirstOrThrow(),
          ),
        ),
      );
    },
    async list(query: VehicleListQuery) {
      return db
        .transaction()
        .setIsolationLevel('repeatable read')
        .execute(async (trx) => {
          let rows = trx
            .selectFrom('vehicles as v')
            .leftJoin('contracts as c', (join) =>
              join
                .onRef('c.vehicle_id', '=', 'v.id')
                .on('c.status', '=', 'active')
                .on('v.status', '=', 'rented'),
            )
            .leftJoin('contract_revisions as r', (join) =>
              join
                .onRef('r.contract_id', '=', 'c.id')
                .onRef('r.revision_no', '=', 'c.current_revision_no'),
            );
          rows =
            query.status === 'all'
              ? rows.where('v.status', '!=', 'archived')
              : rows.where('v.status', '=', query.status);
          if (query.search) {
            const normalizedPlate = query.search.replace(/[ -]/g, '');
            // NFD removes combining accents on PostgreSQL 17 without an extension.
            // strpos gives literal substring semantics, including % and _.
            rows = rows.where(sql<boolean>`(
            strpos(lower(regexp_replace(normalize(v.make_model, NFD), '[' || chr(768) || '-' || chr(879) || ']', '', 'g')),
                   lower(regexp_replace(normalize(${query.search}::text, NFD), '[' || chr(768) || '-' || chr(879) || ']', '', 'g'))) > 0
            or (${normalizedPlate} <> '' and
                strpos(lower(regexp_replace(normalize(regexp_replace(v.plate, '[ -]', '', 'g'), NFD), '[' || chr(768) || '-' || chr(879) || ']', '', 'g')),
                       lower(regexp_replace(normalize(${normalizedPlate}::text, NFD), '[' || chr(768) || '-' || chr(879) || ']', '', 'g'))) > 0)
            )`);
          }
          const { total } = await rows
            .select(sql<number>`count(*)::int`.as('total'))
            .executeTakeFirstOrThrow();
          if (query.sort === 'default') {
            rows = rows
              .orderBy(sql`case when v.status = 'rented' then 0 else 1 end`)
              .orderBy(sql`r.planned_return asc nulls last`);
          } else if (query.sort === 'plannedReturn') {
            rows = rows.orderBy(
              query.direction === 'asc'
                ? sql`r.planned_return asc nulls last`
                : sql`r.planned_return desc nulls last`,
            );
          } else {
            const columns = {
              plate: 'v.plate',
              model: 'v.make_model',
              status: 'v.status',
            } as const;
            rows = rows.orderBy(columns[query.sort], query.direction);
          }
          const items = await rows
            .select([
              'v.id',
              'v.plate',
              'v.make_model as makeModel',
              'v.current_km as currentKm',
              'v.status',
              sql<boolean>`v.current_baseline_id is not null`.as(
                'hasReferenceSet',
              ),
              sql<
                string | null
              >`nullif(concat_ws(' ', r.renter_first_name, r.renter_last_name), '')`.as(
                'renterName',
              ),
              'r.planned_return as plannedReturn',
            ])
            .orderBy('v.plate')
            .orderBy('v.id')
            .limit(query.pageSize)
            .offset((query.page - 1) * query.pageSize)
            .execute();
          return vehicleListSchema.parse({
            items: items.map((item) => ({
              ...item,
              plannedReturn: iso(item.plannedReturn),
            })),
            total,
            page: query.page,
            pageSize: query.pageSize,
          });
        });
    },
    async detail(id: string) {
      return db
        .transaction()
        .setIsolationLevel('repeatable read')
        .execute(async (trx) => {
          const row = await trx
            .selectFrom('vehicles')
            .selectAll()
            .where('id', '=', id)
            .executeTakeFirst();
          if (!row) throw new VehicleFailure(404, 'not_found');
          const reference = row.current_baseline_id
            ? await trx
                .selectFrom('condition_baselines as b')
                .innerJoin('staff_profiles as s', 's.id', 'b.taken_by')
                .select([
                  'b.id',
                  'b.taken_at',
                  's.id as author_id',
                  's.display_name',
                ])
                .where('b.id', '=', row.current_baseline_id)
                .executeTakeFirst()
            : undefined;
          const damageRows = await trx
            .selectFrom('damages as d')
            .leftJoin('inspections as i', 'i.id', 'd.found_in_inspection_id')
            .selectAll('d')
            .select([
              sql<Date>`coalesce(i.at, d.created_at)`.as('found_at'),
              sql<
                string[]
              >`array(select p.id from photos p where p.damage_id = d.id order by p.taken_at, p.id)`.as(
                'photo_ids',
              ),
            ])
            .where('d.vehicle_id', '=', id)
            .orderBy('found_at', 'desc')
            .orderBy('d.id', 'desc')
            .execute();
          const damages = damageRows.map((d) => ({
            id: d.id,
            status: d.status,
            comment: d.comment,
            foundAt: d.found_at.toISOString(),
            foundStage: d.found_stage,
            contractId: d.found_contract_id,
            photoIds: d.photo_ids,
            estimateAmount: d.estimate_amount,
            estimateMode: d.estimate_mode,
            repairedOn: d.repaired_on ? date(d.repaired_on) : null,
            maintenanceId: d.repaired_in_maintenance_id,
          }));
          const history = (await contracts(trx, id).execute()).map((c) =>
            vehicleContractSchema.parse({
              id: c.id,
              number: c.number,
              status: c.status,
              renterName: c.renter_name,
              departureAt: iso(c.departure_at),
              plannedReturn: iso(c.planned_return),
              returnedAt: iso(c.returned_at),
              createdAt: c.created_at.toISOString(),
            }),
          );
          const maintenance = await trx
            .selectFrom('maintenance_records')
            .selectAll()
            .where('vehicle_id', '=', id)
            .orderBy('started_on', 'desc')
            .orderBy('created_at', 'desc')
            .orderBy('id', 'desc')
            .execute();
          return vehicleDetailSchema.parse({
            ...vehicle(row),
            currentReference: reference
              ? {
                  id: reference.id,
                  takenAt: reference.taken_at.toISOString(),
                  author: {
                    id: reference.author_id,
                    displayName: reference.display_name,
                  },
                }
              : null,
            openDamages: damages.filter((d) => d.status === 'open'),
            repairedDamages: damages.filter((d) => d.status === 'repaired'),
            activeContract:
              row.status === 'rented'
                ? (history.find((c) => c.status === 'active') ?? null)
                : null,
            contractHistory: history.filter(
              (c) => c.status === 'closed' || c.status === 'void',
            ),
            maintenanceHistory: maintenance.map((m) => ({
              id: m.id,
              kind: m.kind,
              description: m.description,
              startedOn: date(m.started_on),
              finishedOn: m.finished_on ? date(m.finished_on) : null,
              odometerKm: m.odometer_km,
              createdAt: m.created_at.toISOString(),
            })),
          });
        });
    },
    async edit(actor: string, id: string, input: EditVehicle) {
      return plateConflict(() =>
        withActor(db, actor, async (trx) => {
          const row = await trx
            .selectFrom('vehicles')
            .select('status')
            .where('id', '=', id)
            .forUpdate()
            .executeTakeFirst();
          if (!row) throw new VehicleFailure(404, 'not_found');
          if (
            row.status === 'rented' &&
            (input.currentKm !== undefined || input.currentFuel !== undefined)
          )
            throw new VehicleFailure(409, 'vehicle_rented');
          return vehicle(
            await trx
              .updateTable('vehicles')
              .set(writeValues(input))
              .where('id', '=', id)
              .returningAll()
              .executeTakeFirstOrThrow(),
          );
        }),
      );
    },
    async transition(actor: string, id: string, action: 'archive' | 'restore') {
      try {
        return await withActor(db, actor, async (trx) => {
          if (action === 'archive')
            await sql`select public.archive_vehicle(${id}::uuid)`.execute(trx);
          else
            await sql`select public.restore_vehicle(${id}::uuid)`.execute(trx);
          return vehicle(
            await trx
              .selectFrom('vehicles')
              .selectAll()
              .where('id', '=', id)
              .executeTakeFirstOrThrow(),
          );
        });
      } catch (error) {
        const pg = error as { code?: string };
        if (pg.code === 'P0002') throw new VehicleFailure(404, 'not_found');
        if (pg.code === '55000')
          throw new VehicleFailure(409, 'vehicle_status_conflict');
        throw error;
      }
    },
  };
}
export type Vehicles = ReturnType<typeof createVehicles>;
