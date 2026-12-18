# Shared schemas

US-004 / ADR-0019. `src/index.ts` exports zod schemas and inferred types for both
API and future app consumers. Health has an empty strict query schema and a
strict response with `database` and `storage`, each `ok` or `error`. Sanitized
error responses have a fixed error-code enum. No dependency messages or personal
data enter these contracts. The API uses these same schemas for validation,
serialization and its generated OpenAPI artifact.

`pnpm --filter @mccarriviera/shared test` checks accepted and rejected contracts.

`src/vehicles.ts` defines the strict create/edit, UUID, list query, pagination,
vehicle, list item and detail contracts for ticket #34 (US-020–025,
ADR-0007/0019/0024). Creation defaults only fuel type; patches apply no defaults
and require at least one field. Schemas enforce existing database lengths,
whole nonnegative PostgreSQL km values and eighths of fuel. Detail collections
have typed reference, damage, contract and maintenance shapes so empty results
can later carry records without changing the contract. The error enum includes
`vehicles_unavailable`, `vehicle_plate_exists`, `vehicle_rented` and
`vehicle_status_conflict`. Query defaults and endpoint behavior are documented in
[the API contract](../../api/README.md#vehicles-ticket-34-us-020025).

`src/clients.ts` supplies ticket #35 (US-030–032, ADR-0007/0011/0013/0019):
strict create/edit, bounded search, UUID, record, summary, duplicate warning and
detail schemas. Only a nonblank last name is required to create; patches must
contain a client field. Null clears optional values and omitted fields stay
unchanged. Lengths match US-006. Dates must be real ISO calendar dates; birth
dates may not exceed the current UTC date on input. Response schemas do not
depend on today's date. Detail includes typed document/history collections,
currently empty, without storage paths or download URLs.

`missingDepartClientFields` is the pure R-03 completeness helper. It returns
stable input-field identifiers for missing first/last name, street, postcode,
city, licence number, birth date and ID number, treating blank text as missing.
It does not block saving a client or apply age/licence-age rules (R-04).
Model-template additions remain optional. See [the client API contract](../../api/README.md#clients-ticket-35-us-030032)
for duplicate confirmation and pagination.
