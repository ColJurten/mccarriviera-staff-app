# US-015 · Sign in to the web app with a second factor, and sign out when idle

| Epic | Priority | Phase | Size | Status |
|---|---|---|---|---|
| E1 · Access, security and monitoring | Must | P1 | M | In progress |

- **Depends on:** [US-010](US-010-sign-in-and-sign-out.md)
- **Decisions:** [ADR-0012](../adr/0012-authentication-and-authorisation.md) · [ADR-0021](../adr/0021-web-app.md) · [ADR-0013](../adr/0013-personal-device-data-protection.md)
- **Open points:** T-03 (see [open questions](../discovery/open-questions.md))

## Story

As the company, I want the web app's sign-in to need more than a password, and idle sessions to end, so that a stolen password or a computer left open doesn't expose client data.

## Acceptance criteria

- [ ] On the web, every sign-in asks for the password, then a one-time code from an authenticator app (TOTP, better-auth's two-factor support) (F-19).
- [ ] Each staff member sets up the authenticator at the first sign-in on either native or web, together with the developer (also after reset-factor), and receives backup codes to keep safe.
- [ ] The session ends after 30 minutes without activity and after 12 hours in any case (`RECOMMENDED`). The screen then returns to sign-in, and in-memory data is cleared.
- [ ] The same sign-in works in a phone's browser, which staff use at the car until the iPhone app exists ([ADR-0025](../adr/0025-web-app-first.md)). The set-up screen shows the authenticator's QR code and its text key, so that the authenticator app on the same phone can be set up.
- [ ] Password attempts are limited per IP address, with no per-account lockout: a correct password always goes on to the code (F-33). Code attempts keep a per-account limit, which only someone who knows the password can reach. A wrong code says nothing about which factor failed.
- [ ] The developer can reset a staff member's second factor with a script; the event is recorded transactionally by [US-007](US-007-audit-trail-and-immutability.md) (ticket #9).
- [ ] The iPhone app also requires password and TOTP (or a one-use backup code) at every new server sign-in (developer decision, PR #25); Face ID remains its local unlock ([US-011](US-011-app-lock-with-face-id.md)).

## API implementation (ticket #7)

The [API](../../api/README.md) exposes first-login TOTP enrollment with backup
codes, factor verification on every native/web login and developer factor reset. Pending
flows cannot access protected routes. Complete web cookies expire after 30 minutes
idle or 12 hours from password authentication, with immediate server revocation.
HTTP factor attempts are rate-limited. Ticket #41 implements the web screens, local QR rendering and browser memory
cleanup. [US-007](US-007-audit-trail-and-immutability.md) (ticket #9) now persists the
`staff_factor_reset` command event with an explicit actor and no factor material;
writer failure rolls back the reset and revocation. This supplies the deferred
audit implementation; acceptance checkboxes remain for human review.

Settled on 2026-11-14 (F-33), implemented in ticket #38: password attempts have
only IP limits. Within that IP budget, a correct password always reaches the
code step. Better Auth 1.7.20 retains its password-gated account protection:
10 consecutive failed TOTP/backup sign-in checks cause a 900-second factor lock,
shared across transports and replacement challenges; success or lock expiry
resets the count. Each sign-in challenge allows five failures before a new
password sign-in is required. Initial enrollment keeps the existing factor IP
limit. See the [API contract](../../api/README.md) for the exact policy and
residual risks. Story checkboxes remain pending human review and staging desktop/phone demonstrations.

## Web implementation (ticket #41)

The shared Expo app now bootstraps the cookie session before protected screens,
handles password → enrollment/challenge → TOTP/backup verification, and gates
first-session business screens behind once-only backup-code confirmation.
Setup offers a local QR and a selectable/copyable key for a same-phone
authenticator. A startup 401 shows plain Sign-in. A refused first code keeps the
identical QR/key and hidden backup codes so staff can retry without replacing
their authenticator entry. Later TOTP and backup refusals keep the current
challenge and mode. Submitted passwords/codes are cleared, with one generic
error; e-mail is preserved. Loss of an accepted session clears protected memory
and shows « Session terminée. Reconnectez-vous. ». Sign-out immediately
clears memory, revokes the server session, and offers retry if that request fails.

The API's ten-minute pending-flow lifetime drives a conservative local deadline,
checked on timers, resume and submission. Only expiry restarts the setup in the
open flow: it removes its QR/key/codes and tells staff to delete the old
authenticator entry before scanning a replacement. That guidance stays visible
through the new setup. See [flow handling and API limits](../../app/README.md).

Typing, tapping and scrolling can renew the session at most once a minute.
No timer or focus poll keeps an idle session alive. The local 30-minute idle
clock and API-confirmed deadline drive the warning and screen cleanup; the API
retains its 12-hour cap. Resume checks deadlines before protected content is
shown again. Resource disposers, cache clearing and stale-response cancellation
supply the memory-cleanup foundation for US-016; its documents/photos and full
Départ/Retour storage criteria remain future work.

See [app implementation](../../app/README.md) and [verification](../testing.md).
Automated local-stack tests use synthetic accounts only. Staging demonstrations,
same-phone authenticator usability and supported-browser checks still need human
evidence; accepted ADRs and story checkboxes are unchanged.
