# US-024 · Edit vehicle information

| Epic | Priority | Phase | Size | Status |
|---|---|---|---|---|
| E2 · Home and vehicles | Must | P1 | S | To do |

- **Depends on:** [US-023](US-023-vehicle-detail.md)
- **Decisions:** [ADR-0007](../adr/0007-contract-lifecycle-and-audit.md)
- **Open points:** — (see [open questions](../discovery/open-questions.md))

## Story

As a staff member, I want to correct a vehicle's details, so that the next contracts are right, without changing contracts already signed.

## Acceptance criteria

- [ ] Plate, model, colour, fuel type and notes can be edited in any status.
- [ ] Current km and fuel level can be edited only when the vehicle isn't rented, since the Retour normally updates them.
- [ ] Signed contracts keep the vehicle values printed at signature (snapshot). Editing the vehicle never changes them.
- [ ] Every edit is recorded in the audit trail.

## API implementation (ticket #34)

The partial-edit API permits identity fields in every status, locks the row before refusing rented km/fuel edits, retains last-write-wins audit history and leaves signed snapshots unchanged.
See [the API contract](../../api/README.md#vehicles-ticket-34-us-020025) and
[verification](../testing.md#vehicle-api-ticket-34-us-020025). Screens and linked
feature workflows remain separate tickets; acceptance checkboxes await human review.


## Web implementation (ticket #59)

The web fleet slice is implemented at phone and laptop widths using the typed
vehicle API: Home fleet, search/filter/sort/pagination, responsive detail,
add/edit and confirmed archive/restore. See [screens](../screens.md#fleet-web-slice-ticket-59)
and [verification](../testing.md#vehicle-web-ticket-59-us-020025).
The broader story criteria and checkboxes await human acceptance and the linked
photo/document, contract and maintenance feature tickets.
