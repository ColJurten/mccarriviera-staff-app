# US-021 · Search, filter and sort vehicles

| Epic | Priority | Phase | Size | Status |
|---|---|---|---|---|
| E2 · Home and vehicles | Must | P1 | S | To do |

- **Depends on:** [US-020](US-020-home-screen.md)
- **Decisions:** —
- **Open points:** N-03 (see [open questions](../discovery/open-questions.md))

## Story

As a staff member, I want to find a vehicle by plate or model and filter it by status, so that I find the right car quickly.

## Acceptance criteria

- [ ] The list with its search, filters and sort is the « Véhicules » destination ([design](../design/README.md)); Home shows the same fleet under its two buttons ([US-020](US-020-home-screen.md)). On wide screens, the list sits next to the selected vehicle's detail.
- [ ] Search matches the plate (ignoring spaces and dashes) and the make/model, regardless of case and accents.
- [ ] Status filters: Tous, Disponible, En cours, Maintenance, Archivé.
- [ ] Sort by plate, model, status or planned return. By default, rented cars come first, soonest return first (default for N-03).
- [ ] A rental is overdue once its planned return time has passed or, when no time was given, once the planned return date has passed (end of day). Overdue rentals are highlighted.

## API implementation (ticket #34)

The vehicle list API implements literal case/accent-insensitive search, plate separator normalization, status filters, deterministic sorting and bounded pagination.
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

Overdue highlighting is deferred to the contracts ticket and an API signal that
distinguishes a date-only planned return from an explicitly entered return time;
the web fleet slice does not infer this rule from the datetime alone.
