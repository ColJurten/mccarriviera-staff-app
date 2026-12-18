# US-023 · Vehicle detail

| Epic | Priority | Phase | Size | Status |
|---|---|---|---|---|
| E2 · Home and vehicles | Must | P1 | M | To do |

- **Depends on:** [US-022](US-022-add-a-vehicle.md)
- **Decisions:** [ADR-0024](../adr/0024-vehicle-condition-four-angles-estimates.md)
- **Open points:** — (see [open questions](../discovery/open-questions.md))

## Story

As a staff member, I want to see a vehicle's current condition, status and history, so that I know what state it is in before a handover.

## Acceptance criteria

- [ ] The screen shows the vehicle's identity (plate, model, colour, fuel type), current km and fuel level, and status.
- [ ] It shows the current reference photo set (date and author) in a full-screen, swipeable viewer.
- [ ] It shows open damages (photos, comment, date found, contract) and, collapsed, repaired ones.
- [ ] It lists the vehicle's documents, which can be opened, added and deleted ([US-027](US-027-vehicle-documents.md)).
- [ ] If the vehicle is rented, the active contract appears: renter, departure, planned return.
- [ ] History lists past contracts (number, renter, dates) and maintenance records, newest first.
- [ ] Actions depend on the status:
  - available: « Départ », « Mettre en maintenance », « Modifier », « Archiver »;
  - rented: « Retour », « Prolonger / modifier », « Modifier »;
  - in maintenance: « Terminer la maintenance », « Modifier », « Archiver »;
  - archived: « Restaurer ».

  What « Modifier » allows is in [US-024](US-024-edit-a-vehicle.md).

## API implementation (ticket #34)

Vehicle detail reads identity, current reference metadata, open/repaired damages, active contract and newest-first closed/void contract and maintenance histories. Absent linked features return typed empty arrays or null objects.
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
