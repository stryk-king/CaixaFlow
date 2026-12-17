# CaixaFlow production setup — required before real data

## Current state

The public Pages interface is still a browser-local demo. The D1 database `caixaflow-db` has been created, the `DB` binding has been configured, the initial schema has been applied and verified, and a Cloudflare Access application plus `ACCESS_ISSUER` / `ACCESS_AUD` production variables have been configured by the owner. The API source in `functions/api/receivables.js` remains a fail-closed backend foundation; it is **not yet a usable production SaaS**. The deployment workflow now explicitly copies `functions/` into the Pages upload directory so the Pages Function is included. The browser interface now attempts to load and mutate receivables through the API after Access authentication; unauthenticated visitors remain in local demo mode. The post-login callback redirects to the app before API JWT validation, and the API still requires a verified Access JWT for all data. Until deployment, authentication, API integration and end-to-end tests are verified, do not enter real customer or financial data.

## Required Cloudflare resources

1. [Completed] Create the D1 database `caixaflow-db` in the same account as the Pages project.
2. [Completed] Apply `migrations/0001_initial.sql`; the five application tables were verified in D1.
3. [Completed] Add the D1 binding `DB` to the Pages project.
4. [Completed] Create a Cloudflare Access self-hosted application for `caixaflow-35g.pages.dev/api/*` with an email allow policy.
5. [Completed] Configure production variables `ACCESS_ISSUER` and `ACCESS_AUD` in Pages. Their values must remain out of Git and browser JavaScript.
6. [In progress] Redeploy and verify that the Pages Function is uploaded and that unauthenticated requests are denied.

The Access application must issue JWTs with the configured issuer and audience. The Function validates signature, issuer, audience, expiry and not-before using Cloudflare Access public keys. Missing configuration or identity fails closed.

## API contract

- `GET /api/receivables`: lists up to 500 receivables belonging only to the authenticated identity's workspace.
- `POST /api/receivables`: creates a receivable and reuses an existing customer profile only when an exact normalized email or phone matches within the authenticated workspace. Phone numbers are stored as digits only; emails are trimmed and lowercased. If email and phone resolve to different profiles, the request is rejected with HTTP 409 rather than silently merging records. Without contact details, a new customer profile is created; names alone are never used to identify a person. Amount must be integer minor units; currency is BRL or USD.
- `GET /api/receivables` includes the linked customer's email and phone. `PATCH` with `action: "update"` updates that shared customer profile's name and contact details, so changes appear on all receivables linked to the profile.
- `PATCH /api/receivables`: updates an existing receivable, marks it as `paid`, reopens it, or soft-cancels it (`cancelled`). Cancellation preserves the financial record and writes an audit event; it does not hard-delete data.
- Other methods are rejected. There is no delete endpoint for financial records.
- Every query is scoped by the workspace derived server-side from the Access subject. A workspace ID supplied by the browser is never trusted.
- Mutations require same-origin requests and write audit events.

## Still required before launch

- Verify end-to-end Access login and JWT delivery on the production hostname; verify authenticated GET/POST/PATCH and tenant isolation before real data.
- Add account onboarding and a reviewed process for inviting additional workspace members.
- Add rate limiting and abuse monitoring at the edge.
- Add tenant-isolation, authorization, CSRF, migration and API integration tests.
- Add a tested backup/restore process, retention and deletion workflows, incident response, and operational monitoring.
- Review privacy notice, terms, lawful basis and data processor arrangements for LGPD.
- Perform an independent security review before onboarding customers.

## Cost and safety

No paid Cloudflare resources are required by the code itself, but platform quotas and account limits apply. Do not enable paid products or upgrade plans without explicit approval. The API foundation is not a substitute for the release blockers above.
