# US-031 · Create a client

| Epic | Priority | Phase | Size | Status |
|---|---|---|---|---|
| E3 · Clients | Must | P1 | M | To do |

- **Depends on:** [US-030](US-030-find-and-select-a-client.md)
- **Decisions:** [ADR-0011](../adr/0011-localisation.md) · [ADR-0007](../adr/0007-contract-lifecycle-and-audit.md)
- **Open points:** R-03, R-04 (see [open questions](../discovery/open-questions.md))

## Story

As a staff member, I want to create a client with the information the contract needs, so that their details are printed correctly and reused next time.

## Acceptance criteria

- [ ] Fields from the current contract and the model template (R-02):
  - title (M. or Mme), first name and last name;
  - e-mail;
  - home/billing address: street, second line, postcode, city, state or region, country (the country is added, default for R-03);
  - phone;
  - local address and its phone;
  - licence number, issue date and expiry date;
  - date of birth, and place or country of birth;
  - ID document type (passport or ID card), number, country, issue date and expiry date.
- [ ] Only the last name is needed to save the record. Before a Départ can be signed, these are mandatory (default for R-03): first and last name, home address, licence number, date of birth, ID document number. These are the fields filled on the completed sample. The fields that come from the model template are optional.
- [ ] Field lengths follow the limits set in US-006.
- [ ] The date of birth can't be in the future. The age is displayed, with no warning or blocking (default for R-04).
- [ ] Possible duplicates are flagged before saving: the same name and date of birth, or the same licence or ID number.
- [ ] The creation is recorded in the audit trail.

## Notes

- What the country written after the date of birth and after the ID number means is still open (R-03 Q3). The field labels stay neutral until it's answered.

## API implementation (ticket #35)

`POST /api/clients` validates all fields at the US-006 limits; only a nonblank
last name is required. Dates are real ISO calendar dates, and a birth date after
UTC today is refused. A matching normalized name plus supplied birth date, or
matching supplied nonblank licence/ID number, returns a successful duplicate
warning with candidate summaries and no write. Resubmitting with explicit
`confirmDuplicates: true` saves a separate record without merging.
Ticket #64 applies the number-search comparison to licence/ID duplicates:
spaces, hyphens, dots and slashes are removed, ignoring case and accents.
Numbers empty after removing separators supply no duplicate criterion.
Name/date matching and stored values stay unchanged.

The shared `missingDepartClientFields` helper and detail response report the
R-03 missing input identifiers: first/last name, street, postcode, city, licence
number, birth date and ID number. The original address inventory defines those
three required address parts; model additions (including country) remain
optional. Null/empty/whitespace text is missing. This does not block saving and
introduces no age or licence-age rule (R-04). Attributed creation uses #9 audit
triggers. See [the API contract](../../api/README.md#clients-ticket-35-us-030032)
and [test coverage](../testing.md#client-api-ticket-35-us-030032).

## Web implementation (ticket #65)

Home’s + menu and Clients open the same form. Staff choose M. or Mme and
Passeport or Carte d’identité. Country labels remain neutral (R-03 Q3).
The form requests e-mail, phone and numeric date keyboards. It inserts
JJ/MM/AAAA separators as digits are typed; pasted dates work too. It checks
shared limits and future birth dates before sending ISO dates. Only Nom is
required.

The duplicate window lists each candidate’s name, birth date and city over
the filled form. « Revenir au formulaire » keeps the draft. « Ouvrir cette
fiche » asks before discarding it. « Créer quand même » resubmits with
`confirmDuplicates: true`; failures are shown inside the window. Successful
creation opens the record, which shows age without restrictions and lists
missing Départ fields in French only when needed. Enforcement at signature belongs to the Départ flow.
