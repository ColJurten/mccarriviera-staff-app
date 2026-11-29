# Screens and navigation · US-003

Expo Router owns navigation. The route groups `(shell)` and `(flows)` do not
appear in URLs. These are French placeholders, with no authentication bypass,
credentials form, business writes or real records. `/demo` links are synthetic.
A request returning 401 clears memory and replaces the route with Sign-in.
Concurrent callbacks share a redirect while it is being scheduled; later 401s
repeat cleanup and redirect, including after browser Back.
Empty stubs do not request or fabricate a session at startup.

| URL | Route under `app/src/app/` | Screen |
|---|---|---|
| `/` | `(shell)/index.tsx` | Accueil |
| `/vehicles` | `(shell)/vehicles/index.tsx` | Véhicules |
| `/vehicles/:id` | `(shell)/vehicles/[id].tsx` | Fiche véhicule |
| `/clients` | `(shell)/clients/index.tsx` | Clients |
| `/clients/:id` | `(shell)/clients/[id].tsx` | Fiche client |
| `/contracts` | `(shell)/contracts/index.tsx` | Contrats |
| `/contracts/:id` | `(shell)/contracts/[id].tsx` | Détail du contrat |
| `/settings` | `(shell)/settings.tsx` | Paramètres, connection check, link to Sign-in |
| `/sign-in` | `sign-in.tsx` | Connexion (stub, no form) |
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
Sign-in has no onward sign-in simulation. Authentication is #41.

```mermaid
flowchart TD
  Shell["Shell: four main destinations"] <--> Home["/ · Accueil"]
  Shell <--> Vehicles["/vehicles · Véhicules"]
  Shell <--> Clients["/clients · Clients"]
  Shell <--> Contracts["/contracts · Contrats"]
  Shell <--> Settings["/settings · Paramètres"]
  Vehicles <--> Vehicle["/vehicles/:id · Fiche véhicule"]
  Clients <--> Client["/clients/:id · Fiche client"]
  Contracts <--> Contract["/contracts/:id · Détail du contrat"]
  Settings --> SignIn["/sign-in · Connexion"]
  API["API 401: clear memory, replace route"] --> SignIn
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
be opened directly. The shell has no fabricated counters or account details.
Tokens and structure follow the [design reference](design/README.md), ADR-0002,
ADR-0011, ADR-0021 and ADR-0025. API errors render only the generic French error
screen with Réessayer; retry removes all cached queries before remounting.
