# US-032 · Edit a client

| Epic | Priority | Phase | Size | Status |
|---|---|---|---|---|
| E3 · Clients | Must | P1 | S | To do |

- **Depends on:** [US-031](US-031-create-a-client.md)
- **Decisions:** [ADR-0007](../adr/0007-contract-lifecycle-and-audit.md)
- **Open points:** — (see [open questions](../discovery/open-questions.md))

## Story

As a staff member, I want to update a client's details, so that future contracts are correct while signed contracts keep what was signed.

## Acceptance criteria

- [ ] Every client field can be edited.
- [ ] Contracts already signed keep the client values printed at signature (snapshot).
- [ ] Edits are recorded in the audit trail, with values before and after.

## API implementation (ticket #35)

`PATCH /api/clients/:id` accepts a nonempty partial update of any client field.
Omitted fields stay unchanged; null clears optional values. Validation matches
creation, including the future-birth-date rule. Last write wins, and #9 triggers
record the current staff actor with complete before/after values. Only the
client row changes: integration tests compare an existing signed revision before
and after edits. See [the API contract](../../api/README.md#clients-ticket-35-us-030032)
and [test coverage](../testing.md#client-api-ticket-35-us-030032).

## Web implementation (ticket #65)

« Modifier » opens the creation form prefilled with the record. The typed
client sends only changed fields and uses `null` to clear optional values.
An unchanged form sends no PATCH. A note explains that signed contracts keep
the values printed at signature (ADR-0007). Saving refreshes the list and
opens the updated record. Deletion and anonymisation belong to US-094.
