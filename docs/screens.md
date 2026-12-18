# Screens and navigation · US-003

Expo Router owns navigation. The route groups `(shell)` and `(flows)` do not
appear in URLs. The shell and flows require an API-confirmed session at startup. Home and the vehicle screens use the authenticated vehicle API (ticket #59,
US-020–025). Clients uses the authenticated client API (#65, US-030–032).
Contracts and handover flows remain French placeholders
with synthetic `/demo` links. Sign-in and Settings are implemented for the web
(US-010/US-015, ticket #41).
Loss of an accepted session, sign-out or local session expiry clears memory, cancels requests and unmounts
protected screens before returning to Sign-in. Back/deep links cannot restore
that screen tree. Startup without a session opens plain Sign-in. Credential/factor
refusals show one generic sign-in error and keep the current flow/e-mail;
ended accepted sessions show « Session terminée. Reconnectez-vous. ». Generic
errors never expose API bodies or account status.

| URL | Route under `app/src/app/` | Screen |
|---|---|---|
| `/` | `(shell)/index.tsx` | Accueil |
| `/vehicles` | `(shell)/vehicles/index.tsx` | Véhicules |
| `/vehicles/new` | `(shell)/vehicles/new.tsx` | Nouveau véhicule |
| `/vehicles/:id/edit` | `(shell)/vehicles/[id]/edit.tsx` | Modifier le véhicule |
| `/vehicles/:id` | `(shell)/vehicles/[id].tsx` | Fiche véhicule |
| `/clients` | `(shell)/clients/index.tsx` | Clients |
| `/clients/new` | `(shell)/clients/new.tsx` | Nouveau client |
| `/clients/:id/edit` | `(shell)/clients/[id]/edit.tsx` | Modifier le client |
| `/clients/:id` | `(shell)/clients/[id].tsx` | Fiche client |
| `/contracts` | `(shell)/contracts/index.tsx` | Contrats |
| `/contracts/:id` | `(shell)/contracts/[id].tsx` | Détail du contrat |
| `/settings` | `(shell)/settings.tsx` | Paramètres, staff name, build version, server sign-out |
| `/sign-in` | `sign-in.tsx` | Password → authenticator setup/code → once-only backup confirmation |
| `/depart` | `(flows)/depart/index.tsx` | Départ 1 · Véhicule |
| `/depart/:step` | `(flows)/depart/[step].tsx` | Départ 2 Client, 3 Tarif, 4 Aperçu, 5 Signature |
| `/retour` | `(flows)/retour/index.tsx` | Retour 1 · Véhicule |
| `/retour/:step` | `(flows)/retour/[step].tsx` | Retour 2 Informations, 3 Aperçu, 4 Signature |
| unmatched path | `+not-found.tsx` | Page introuvable → Accueil |

The four main destinations stay in the order Accueil, Véhicules, Clients,
Contrats. Below the sole **800 px** theme breakpoint they appear in a bottom
bar; at/above it they appear in a **232 px** left sidebar with Départ, Retour
and Paramètres. Settings is also reachable below the phone content. Wide list
and detail panes share a screen; narrow details have a link back to their list.
Changing layout preserves the current URL/selection.

Flows replace both shell layouts with the wordmark, numbered steps and Quitter.
All steps link to each other, have next/back navigation, and Quitter/final
return goes to Accueil. Invalid step numbers show a French unavailable page
and a link to the first step. `/depart/1` and `/retour/1` also show the first step.
Sign-in is a centred themed card below the wordmark at both widths. The first
sign-in shows a locally rendered QR and selectable/copyable key, asks for a first
TOTP, then shows backup codes once with a saved confirmation. Later sign-ins
offer a six-digit code or a one-use backup code. No sign-up/reset links. Fields
declare username/current-password/one-time-code autofill. Enrollment material
stays outside the protected screen tree and is discarded on expiry/reset/unmount.
A wrong first code retains the same QR/key for retry. A pending flow expires
after ten minutes; replacement setup tells staff to delete their old authenticator
entry before scanning its new QR. The e-mail stays for password re-entry.
Settings clears the screen immediately on sign-out; a server failure offers a
French retry notice. Idle expiry has a one-minute warning, with input-driven
session checks at most once a minute and no background/focus polling.

```mermaid
flowchart TD
  Shell["Shell: four main destinations"] <--> Home["/ · Accueil"]
  Shell <--> Vehicles["/vehicles · Véhicules"]
  Shell <--> Clients["/clients · Clients"]
  Shell <--> Contracts["/contracts · Contrats"]
  Shell <--> Settings["/settings · Paramètres"]
  Vehicles --> NewVehicle["/vehicles/new · Nouveau véhicule"]
  Vehicle --> EditVehicle["/vehicles/:id/edit · Modifier le véhicule"]
  Vehicles <--> Vehicle["/vehicles/:id · Fiche véhicule"]
  Home --> NewClient["/clients/new · Nouveau client"]
  Clients --> NewClient
  NewClient --> Client
  Client <--> EditClient["/clients/:id/edit · Modifier le client"]
  Clients <--> Client["/clients/:id · Fiche client"]
  Contracts <--> Contract["/contracts/:id · Détail du contrat"]
  Settings --> SignIn["/sign-in · Connexion"]
  API["Accepted session ends: clear memory, replace route"] --> SignIn
  Home --> D1["/depart · 1 Véhicule"]
  Shell --> D1
  D1 <--> D2["/depart/2 · Client"]
  D2 <--> D3["/depart/3 · Tarif"]
  D3 <--> D4["/depart/4 · Aperçu"]
  D4 <--> D5["/depart/5 · Signature"]
  Home --> R1["/retour · 1 Véhicule"]
  Shell --> R1
  R1 <--> R2["/retour/2 · Informations"]
  R2 <--> R3["/retour/3 · Aperçu"]
  R3 <--> R4["/retour/4 · Signature"]
  D5 --> Home
  R4 --> Home
  Quit["Every flow step: Quitter"] --> Home
  Unknown["+not-found · Page introuvable"] --> Home
```

The diagram shows adjacent steps; the numbered header also allows any step to
be opened directly. The shell has no fabricated counters; Settings displays the signed-in staff name.
Tokens and structure follow the [design reference](design/README.md), ADR-0002,
ADR-0011, ADR-0021 and ADR-0025. Business-query errors use the generic French error screen with Réessayer;
retry removes cached queries before remounting. Authentication failures use
generic catalogue feedback inside the sign-in card.


## Fleet web slice (ticket #59)

Home shows the active fleet below Départ/Retour, as cards below 800 px and a
five-column table above. Compact 44 px Ajouter (plus icon) and Actualiser buttons
sit to the right of Votre flotte at both widths. The add menu offers Nouveau
véhicule and Nouveau client. Ticket #65 places compact « Nouveau véhicule »
at the right of the Véhicules title at both widths. On wide records,
« Revenir à la liste » and « Actualiser » are compact too. Départ, Retour and
« Enregistrer » stay full width.

Véhicules supports server search, five filters, four explicit
sorts plus the API default, directions and 25-row pagination. The list remains
beside a selected detail on wide screens; narrow details have their own route.
Search/filter/page selection stays in memory across these routes. Overdue
highlighting waits for the contracts ticket and an API signal distinguishing a
return date from an explicitly entered return time; this slice does not infer it.

Ticket #62 (US-020/021/022/025, ADR-0021/0025) keeps search visible with
« Ex. AB-123-CD ou modèle » as its hint. Below 800 px, filters, sorts and direction
start folded behind the compact « Filtres et tri » toggle. Its count includes each
non-default status, sort and direction once, excluding search and page. Opening,
closing or resizing preserves the criteria; wide screens always show them.
The first default row fits at 390 × 844 without scrolling. Search applies after
300 ms without typing; filter/sort changes apply immediately. Previous results
remain while a request is pending. Actualiser is compact above the list. The
pager uses « Page précédente »/« Page suivante » and is hidden for a single page.

Every row reserves the same 72 × 52 px themed vehicle placeholder, including
vehicles with a reference set. The developer approved this deferral to #36 and
its web follow-up, which will expose reference-photo IDs. No photo download is
requested here. « Photos de référence manquantes » appears only without a set;
detail with a set shows its date/author and the deferred viewer notice.

Detail includes identity, km/fuel, notes and the reference, damage, document,
active-contract and history sections. Missing features have empty states.
Add/edit share schema validation and localized field errors. New vehicles
require an explicit fuel level; only the fuel type defaults to Sans plomb 95.
The plate is sent as typed; the API stores capitals. Rented km/fuel are read-only and omitted from
PATCH. Archived detail offers only Restaurer. Archive/restore use a themed
confirmation window over the visible page, darkened by a translucent theme scrim,
with an opaque panel and an Archiver or Restaurer confirmation button. Modal
focus, Escape/cancel dismissal and offline feedback remain available. Actions
refresh server state after success or a conflict. Mileage errors explain the
required whole-number format without exposing the technical ceiling, which
remains checked before sending.
Deferred handover, photo, document and maintenance actions are absent.

Fleet queries refresh on foreground, reconnect, explicit refresh and phone
pull-to-refresh on the shell scroll container. Offline writes are disabled with
a connection banner. Queries, form values and pending requests stay in memory;
session cleanup cancels late responses and unmounts the protected tree. No
browser persistence or service worker is added (ADR-0005/0013/0021/0025).

Crossing the 800 px breakpoint preserves the mounted scroll content, including
unsaved add/edit values and open detail sections. Search, filter, sort and page
requests keep the previous rows in memory with a loading notice until the next
response; pagination waits for that response. Filter, sort and fuel buttons
expose their pressed state to assistive technology; the add menu and phone
criteria toggle expose their expanded state.

## Clients on the web (ticket #65, US-030–032)

« Nouveau client » sits at the right of the Clients title as a compact button
at both widths, even with no matches. Home’s + menu opens the same form.
After 300 ms without typing, the typed API client searches names in either
order, phone, licence or ID number. An empty search lists clients by surname,
25 per page. Rows show NOM Prénom, birth date and city. At 800 px and above
the record opens beside the list. Below 800 px it opens on its own.

The record groups Identité, Coordonnées, Adresse, Adresse locale, Permis and
Pièce d’identité. Empty values show « — ». Age appears beside the birth date
without warnings or restrictions (R-04). When `missingDepartFields` has entries,
« À compléter avant un départ » lists their French labels in the attention
colour. Staff can still save. Documents and Historique des locations have
empty states only (US-033/034). Départ selection and deletion or anonymisation
(US-094) remain separate work.

Add and edit use the same form and shared schemas. Only Nom is required.
Country labels stay neutral (R-03 Q3). Numeric date input inserts JJ/MM/AAAA
separators as staff type; pasted dates work too. E-mail is trimmed before
validation; required-name, invalid-e-mail and length errors have specific
French messages. A duplicate warning keeps the draft open
while staff return to it, confirm a separate creation or confirm discarding
the draft to open a candidate. A failed confirmation shows its error inside
the window. Edits send only changed fields. Clearing an
optional value sends `null`. Signed contracts keep their snapshots (ADR-0007).
Saving opens the resulting record.

Client queries refresh on request, foreground, reconnect and successful writes.
Offline, the banner appears and writes are disabled (ADR-0005). Search and page
stay in memory across client routes. Search text stays out of page URLs.
Client fields disable autofill. Personal values stay out of logs and browser
storage. Sign-out or a 401 clears records, drafts and duplicate candidates
(ADR-0013/0021). Labels and errors use the French catalogue (ADR-0011).
