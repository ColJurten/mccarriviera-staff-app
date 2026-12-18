# US-022 · Add a vehicle with its reference photos

| Epic | Priority | Phase | Size | Status |
|---|---|---|---|---|
| E2 · Home and vehicles | Must | P1 | M | To do |

- **Depends on:** [US-020](US-020-home-screen.md) · [US-026](US-026-guided-reference-photo-capture.md)
- **Decisions:** [ADR-0024](../adr/0024-vehicle-condition-four-angles-estimates.md) · [ADR-0014](../adr/0014-file-storage.md)
- **Open points:** N-02 (see [open questions](../discovery/open-questions.md))

## Story

As a staff member, I want to add a vehicle with the information the contract needs and its reference photos, so that future Départs are pre-filled.

## Acceptance criteria

- [ ] Fields from the current contract:
  - plate (required, unique);
  - make and model (required);
  - colour;
  - fuel type (unleaded 95 by default; other values can be added);
  - current km (required, a whole number ≥ 0);
  - current fuel level (required, in eighths from 0 to 8);
  - notes.

  No other vehicle fields are added for now (default for N-02).
- [ ] The plate is stored in capitals, as typed. No format is enforced, because French plates in current and older formats, Monaco plates and foreign plates all exist. Uniqueness ignores spaces and dashes.
- [ ] A vehicle without a reference photo set can't be chosen for a Départ, and shows « Photos de référence manquantes ».
- [ ] The reference set is captured with the guided capture ([US-026](US-026-guided-reference-photo-capture.md)), right after creation or later: front, rear, left and right are required (F-23).
- [ ] « Pièces jointes » lets staff attach the vehicle's papers, right after creation or later ([US-027](US-027-vehicle-documents.md)). None is required.
- [ ] A duplicate plate is rejected with a clear message.
- [ ] The creation is recorded in the audit trail.

## API implementation (ticket #34)

The vehicle creation API validates the contract fields, preserves uppercased plate formatting, rejects normalized duplicates and audits the staff actor. Current fuel is required in the API and database.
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

The fuel level starts empty and must be entered explicitly. Only the fuel type
has a default (Sans plomb 95); the form does not assume a full tank.
