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
