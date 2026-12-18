import { sql, type Kysely, type Selectable, type RawBuilder } from 'kysely';
import {
  clientSchema,
  clientListItemSchema,
  clientListSchema,
  clientDetailSchema,
  clientDuplicateWarningSchema,
  missingDepartClientFields,
  type Client,
  type ClientDuplicateWarning,
  type CreateClient,
  type EditClient,
  type ClientListQuery,
  type ErrorCode,
} from '@mccarriviera/shared';
import type { DB, Clients as ClientRow } from './db/generated.js';
import { withActor } from './db.js';

export class ClientFailure extends Error {
  constructor(
    readonly status: 400 | 404 | 503,
    readonly code: ErrorCode,
  ) {
    super(code);
  }
}
// pg parses DATE as local midnight. Keep its calendar components rather than
// converting to UTC, which can move a birth/issue/expiry date to the prior day.
const date = (value: Date | string | null) =>
  value === null
    ? null
    : typeof value === 'string'
      ? value
      : `${String(value.getFullYear()).padStart(4, '0')}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;

function client(row: Selectable<ClientRow>) {
  return clientSchema.parse({
    id: row.id,
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by,
    title: row.title,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    street: row.street,
    line2: row.line2,
    postcode: row.postcode,
    city: row.city,
    stateRegion: row.state_region,
    country: row.country,
    localAddress: row.local_address,
    localPhone: row.local_phone,
    birthDate: date(row.birth_date),
    birthPlaceOrCountry: row.birth_place_or_country,
    licenceNumber: row.licence_number,
    licenceIssuedOn: date(row.licence_issued_on),
    licenceExpiresOn: date(row.licence_expires_on),
    idDocType: row.id_doc_type,
    idDocNumber: row.id_doc_number,
    idDocCountry: row.id_doc_country,
    idDocIssuedOn: date(row.id_doc_issued_on),
    idDocExpiresOn: date(row.id_doc_expires_on),
  });
}
function writeValues(input: EditClient) {
  // Undefined leaves a patch column unchanged; null explicitly clears it.
  return {
    title: input.title,
    first_name: input.firstName,
    last_name: input.lastName,
    email: input.email,
    phone: input.phone,
    street: input.street,
    line2: input.line2,
    postcode: input.postcode,
    city: input.city,
    state_region: input.stateRegion,
    country: input.country,
    local_address: input.localAddress,
    local_phone: input.localPhone,
    birth_date: input.birthDate,
    birth_place_or_country: input.birthPlaceOrCountry,
    licence_number: input.licenceNumber,
    licence_issued_on: input.licenceIssuedOn,
    licence_expires_on: input.licenceExpiresOn,
    id_doc_type: input.idDocType,
    id_doc_number: input.idDocNumber,
    id_doc_country: input.idDocCountry,
    id_doc_issued_on: input.idDocIssuedOn,
    id_doc_expires_on: input.idDocExpiresOn,
  };
}
function summary(
  row: Pick<
    Selectable<ClientRow>,
    'id' | 'first_name' | 'last_name' | 'birth_date' | 'city'
  >,
) {
  return clientListItemSchema.parse({
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    birthDate: date(row.birth_date),
    city: row.city,
  });
}
// PostgreSQL 17 NFD + combining-mark removal matches the vehicle search without
// installing an extension. SQL fragments contain only fixed identifiers; all
// caller values remain parameters. Preserve staff-entered values in storage.
const folded = (value: ReturnType<typeof sql>) =>
  sql<string>`lower(regexp_replace(normalize(${value}, NFD), '[' || chr(768) || '-' || chr(879) || ']', '', 'g'))`;
const comparable = (value: ReturnType<typeof sql>) =>
  folded(sql`btrim(coalesce(${value}, ''))`);
const comparableNumber = (value: ReturnType<typeof sql>) =>
  sql<string>`translate(${comparable(value)}, ' -./', '')`;
const summaryColumns = [
  'id',
  'first_name',
  'last_name',
  'birth_date',
  'city',
] as const;
type Creation = { outcome: 'created'; client: Client } | ClientDuplicateWarning;

export function createClients(db: Kysely<DB>) {
  return {
    async list(query: ClientListQuery) {
      return db
        .transaction()
        .setIsolationLevel('repeatable read')
        .execute(async (trx) => {
          let rows = trx.selectFrom('clients');
          if (query.search) {
            const numberNeedle = comparableNumber(sql`${query.search}::text`);
            rows = rows.where((eb) =>
              eb.or([
                eb.and(
                  query.search.split(/\s+/).map((word) => {
                    const needle = folded(sql`${word}::text`);
                    return eb.or(
                      ['first_name', 'last_name'].map(
                        (column) =>
                          sql<boolean>`strpos(${folded(sql`coalesce(${sql.ref(column)}, '')`)}, ${needle}) > 0`,
                      ),
                    );
                  }),
                ),
                eb.and([
                  sql<boolean>`${numberNeedle} <> ''`,
                  eb.or(
                    [
                      'phone',
                      'local_phone',
                      'licence_number',
                      'id_doc_number',
                    ].map(
                      (column) =>
                        sql<boolean>`strpos(${comparableNumber(sql`${sql.ref(column)}`)}, ${numberNeedle}) > 0`,
                    ),
                  ),
                ]),
              ]),
            );
          }
          const { total } = await rows
            .select(sql<number>`count(*)::int`.as('total'))
            .executeTakeFirstOrThrow();
          const items = await rows
            .select(summaryColumns)
            .orderBy('last_name')
            .orderBy('first_name')
            .orderBy('id')
            .limit(query.pageSize)
            .offset((query.page - 1) * query.pageSize)
            .execute();
          return clientListSchema.parse({
            items: items.map(summary),
            total,
            page: query.page,
            pageSize: query.pageSize,
          });
        });
    },
    async create(actor: string, input: CreateClient): Promise<Creation> {
      return withActor(db, actor, async (trx) => {
        if (!input.confirmDuplicates) {
          const matches: RawBuilder<boolean>[] = [];
          if (input.birthDate) {
            matches.push(sql<boolean>`birth_date = ${input.birthDate}::date
              and ${comparable(sql`first_name`)} = ${comparable(sql`${input.firstName ?? ''}::text`)}
              and ${comparable(sql`last_name`)} = ${comparable(sql`${input.lastName}::text`)}`);
          }
          for (const [column, value] of [
            ['licence_number', input.licenceNumber],
            ['id_doc_number', input.idDocNumber],
          ] as const) {
            if (value?.trim()) {
              const needle = comparableNumber(sql`${value}::text`);
              matches.push(
                sql<boolean>`${needle} <> '' and ${comparableNumber(sql`${sql.ref(column)}`)} = ${needle}`,
              );
            }
          }
          if (matches.length) {
            const candidates = await trx
              .selectFrom('clients')
              .select(summaryColumns)
              .where((eb) => eb.or(matches))
              .orderBy('last_name')
              .orderBy('first_name')
              .orderBy('id')
              .execute();
            if (candidates.length)
              return clientDuplicateWarningSchema.parse({
                outcome: 'duplicates',
                candidates: candidates.map(summary),
              });
          }
        }
        const row = await trx
          .insertInto('clients')
          .values({
            ...writeValues(input),
            last_name: input.lastName,
            created_by: actor,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        return { outcome: 'created', client: client(row) };
      });
    },
    async detail(id: string) {
      const row = await db
        .selectFrom('clients')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();
      if (!row) throw new ClientFailure(404, 'not_found');
      const record = client(row);
      return clientDetailSchema.parse({
        ...record,
        missingDepartFields: missingDepartClientFields(record),
        documents: [],
        rentalHistory: [],
      });
    },
    async edit(actor: string, id: string, input: EditClient) {
      return withActor(db, actor, async (trx) => {
        const row = await trx
          .updateTable('clients')
          .set(writeValues(input))
          .where('id', '=', id)
          .returningAll()
          .executeTakeFirst();
        if (!row) throw new ClientFailure(404, 'not_found');
        return client(row);
      });
    },
  };
}
export type Clients = ReturnType<typeof createClients>;
