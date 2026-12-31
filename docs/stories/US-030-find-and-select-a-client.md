# US-030 · Find and select a client

| Epic | Priority | Phase | Size | Status |
|---|---|---|---|---|
| E3 · Clients | Must | P1 | S | To do |

- **Depends on:** [US-006](US-006-core-database-schema-and-storage.md) · [US-010](US-010-sign-in-and-sign-out.md)
- **Decisions:** —
- **Open points:** — (see [open questions](../discovery/open-questions.md))

## Story

As a staff member, I want to search clients by name, phone, licence or ID number, so that I reuse an existing record instead of typing it again.

## Acceptance criteria

- [ ] « Clients » is one of the four main destinations ([design](../design/README.md)): a searchable list, and the client's record with « Modifier » ([US-032](US-032-edit-a-client.md)), the documents ([US-033](US-033-client-documents.md)) and the rental history ([US-034](US-034-client-rental-history.md)). On wide screens, the list sits next to the selected client's record.
- [ ] Search works on name (ignoring accents), phone, licence number and ID document number.
- [ ] Each result shows name, date of birth and city, enough to tell two clients with the same name apart.
- [ ] Inside a Départ, selecting a client returns to the flow with the client filled in. When nothing matches, « Nouveau client » is offered.

## API implementation (ticket #35)

`GET /api/clients` provides session-protected, paginated literal search by
name, home/local phone, licence and ID number, ignoring case and accents.
Ticket #64 makes every whitespace-separated name word match either the first
or last name in any order, including partial words. Number comparisons remove
spaces, hyphens, dots and slashes on both sides; separator-only searches do not
match through number fields. Entered values stay unchanged. Empty search lists
by last name, first name and UUID. Summaries contain
UUID, first/last name, birth date and city; `GET /api/clients/:id` returns the full
record and typed empty document/history collections for US-033/034. All responses
use no-store. See [the API contract](../../api/README.md#clients-ticket-35-us-030032)
and [test coverage](../testing.md#client-api-ticket-35-us-030032).

## Web implementation (ticket #65)

The typed list and record use the search rules above. Staff can page through
25 results at a time and compare names, birth dates and cities. The record
opens beside the list from 800 px up and separately below that width.
« Nouveau client » remains available with no matches. Documents and history
show empty states only (US-033/034). Selecting a client inside a Départ belongs
to the handover tickets.
