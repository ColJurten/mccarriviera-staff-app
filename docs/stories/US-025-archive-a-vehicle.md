# US-025 · Archive and restore a vehicle

| Epic | Priority | Phase | Size | Status |
|---|---|---|---|---|
| E2 · Home and vehicles | Should | P1 | S | To do |

- **Depends on:** [US-023](US-023-vehicle-detail.md)
- **Decisions:** [ADR-0007](../adr/0007-contract-lifecycle-and-audit.md)
- **Open points:** R-13 (see [open questions](../discovery/open-questions.md))

## Story

As a staff member, I want to archive a sold or retired vehicle, so that it leaves the daily lists while its history stays.

## Acceptance criteria

- [ ] Only an available vehicle, or one in maintenance, can be archived. A rented vehicle can't.
- [ ] Archived vehicles are hidden by default, visible with the « Archivé » filter, and can't be chosen for a Départ.
- [ ] Nothing is deleted. « Restaurer » makes an archived vehicle available again.

## API implementation (ticket #34)

Restricted, audited SQL functions implement archive from available/maintenance and restore to available. The list excludes archived vehicles unless the archived filter is selected, and records/history remain stored.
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
