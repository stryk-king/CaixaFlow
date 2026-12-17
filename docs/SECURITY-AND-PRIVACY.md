# CaixaFlow security and privacy

## Current state

The public `index.html` remains a browser-local demo using `localStorage`. Do not enter real customer, payment, banking, tax or other sensitive data. The API Function is a backend foundation only; it is not usable until D1 and Cloudflare Access are configured and the UI is integrated.

## Implemented backend controls

- Cloudflare Access JWT signature, issuer, audience, expiry and not-before validation.
- Fail-closed behavior when identity or D1 configuration is missing.
- Workspace identity derived server-side from the verified Access subject.
- Tenant-scoped reads and writes; browser-supplied workspace IDs are not accepted.
- Parameterized SQL statements and integer minor-unit amounts.
- Input validation, request-body size cap and same-origin checks for mutations.
- Audit events for receivable creation and payment status changes.
- No delete endpoint for financial records.

## Remaining production controls

- Configure a default-deny Cloudflare Access policy for the API route.
- Configure D1 binding, production variables and apply reviewed migrations.
- Integrate the authenticated API into the browser interface.
- Add automated tenant-isolation, authorization, CSRF, API and migration tests.
- Add rate limiting, monitoring, backup/restore and incident-response procedures.
- Define retention, export and deletion workflows.
- Review privacy notice, lawful basis, terms and processors for LGPD.
- Obtain independent security review before onboarding businesses.

## Design requirements

- Every query and mutation must be scoped to the authenticated workspace.
- Never trust tenant IDs supplied by the browser.
- Store money as integer minor units; never use binary floating point in the database.
- Keep secrets in platform secret storage, never source code or client-side JavaScript.
- Do not store card data or process payments in the first release.
- Do not claim LGPD compliance until operational and legal controls have been reviewed.
