# CaixaFlow production setup — required before real data

## Current state

The public Pages site is still a browser-local demo. The API source in `functions/api/receivables.js` is an additional, fail-closed backend foundation; it is **not yet a usable production SaaS**. The browser interface has not been switched to the API. Until the setup below and end-to-end tests are complete, do not enter real customer or financial data.

## Required Cloudflare resources

1. In Cloudflare, create a D1 database named `caixaflow-db` in the same account as the Pages project.
2. Apply `migrations/0001_initial.sql` to that database.
3. Open Workers & Pages → Pages → `caixaflow` → Settings → Bindings.
4. Add a D1 database binding with variable name `DB` and select `caixaflow-db`. Configure both Production and Preview only if preview data is isolated from production.
5. Create a Cloudflare Access self-hosted application protecting the exact `caixaflow-35g.pages.dev/api/*` path. Default-deny access and allow only the intended users. Keep the public demo page separate; do not create a public allow-all policy.
6. In Pages → Settings → Variables and Secrets, set:
   - `ACCESS_ISSUER`: the exact Access team issuer URL, e.g. `https://<team-name>.cloudflareaccess.com`.
   - `ACCESS_AUD`: the audience tag for the Access application.
   Set these for Production. Do not put secrets in Git or browser JavaScript.
7. Redeploy after adding bindings and variables.

The Access application must issue JWTs with the configured issuer and audience. The Function validates signature, issuer, audience, expiry and not-before using Cloudflare Access public keys. Missing configuration or identity fails closed.

## API contract

- `GET /api/receivables`: lists up to 500 receivables belonging only to the authenticated identity's workspace.
- `POST /api/receivables`: creates a customer and receivable. Amount must be integer minor units; currency is BRL or USD.
- `PATCH /api/receivables`: marks an existing receivable as `paid` or reopens it.
- Other methods are rejected. There is no delete endpoint for financial records.
- Every query is scoped by the workspace derived server-side from the Access subject. A workspace ID supplied by the browser is never trusted.
- Mutations require same-origin requests and write audit events.

## Still required before launch

- Connect the browser interface to this API and remove the demo/localStorage data path for authenticated production mode.
- Add account onboarding and a reviewed process for inviting additional workspace members.
- Add rate limiting and abuse monitoring at the edge.
- Add tenant-isolation, authorization, CSRF, migration and API integration tests.
- Add a tested backup/restore process, retention and deletion workflows, incident response, and operational monitoring.
- Review privacy notice, terms, lawful basis and data processor arrangements for LGPD.
- Perform an independent security review before onboarding customers.

## Cost and safety

No paid Cloudflare resources are required by the code itself, but platform quotas and account limits apply. Do not enable paid products or upgrade plans without explicit approval. The API foundation is not a substitute for the release blockers above.
