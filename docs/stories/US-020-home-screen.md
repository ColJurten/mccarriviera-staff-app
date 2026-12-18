# US-020 · Home screen: Départ, Retour and the fleet

| Epic | Priority | Phase | Size | Status |
|---|---|---|---|---|
| E2 · Home and vehicles | Must | P1 | M | To do |

- **Depends on:** [US-010](US-010-sign-in-and-sign-out.md) · [US-006](US-006-core-database-schema-and-storage.md)
- **Decisions:** [ADR-0005](../adr/0005-online-only.md) · [ADR-0025](../adr/0025-web-app-first.md)
- **Open points:** N-03 (see [open questions](../discovery/open-questions.md))

## Story

As a staff member, I want the two main actions at the top and the fleet with its status below, so that I can start a handover or check a car in one tap.

## Acceptance criteria

- [ ] Home shows two large buttons at the top, « Départ » and « Retour » (meeting wireframe).
- [ ] Below them, a vehicle list shows for each vehicle a thumbnail (first reference photo), the plate, the make and model, and a status badge: « Disponible », « En cours » or « Maintenance ».
- [ ] For a vehicle that is out (« En cours »), the row also shows the renter's name and the planned return date. Archived vehicles are hidden by default.
- [ ] A « + » button opens a menu with « Nouveau véhicule » and « Nouveau client » (brief).
- [ ] Home is the first of the four main destinations: Accueil, Véhicules, Clients, Contrats ([design](../design/README.md)). Clients have their own destination ([US-030](US-030-find-and-select-a-client.md)) and so have contracts ([US-065](US-065-contrats-list-and-contract-detail.md)): Home doesn't switch its list to clients.
- [ ] On wide screens the fleet is a table: vehicle, plate, km, status and, for a rented vehicle, the planned return.
- [ ] The data refreshes when the app or the browser tab comes back to the foreground, and on request: pull-to-refresh on a phone, a refresh control on wide screens. Without a connection, a banner says the app needs one, and actions that change data are disabled ([ADR-0005](../adr/0005-online-only.md)).
- [ ] Tapping a vehicle opens its detail ([US-023](US-023-vehicle-detail.md)).

## API implementation (ticket #34)

The authenticated vehicle list supplies fleet row data for Home, including status, reference-set presence and nullable active renter/planned return.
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

The developer approved a themed 72 × 52 px vehicle placeholder in every row,
including vehicles with a reference set. Reference-photo thumbnails wait for
#36 and its web follow-up to expose the photo IDs, replacing the same slot.
Only vehicles without a set show « Photos de référence manquantes ». This
slice does not change the final reference-photo requirements above.
