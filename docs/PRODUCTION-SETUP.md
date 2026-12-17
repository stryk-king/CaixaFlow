# CaixaFlow production setup — required before real data

## Verified infrastructure

- Cloudflare Pages project: `caixaflow-35g`.
- D1 database: `caixaflow-db`.
- Pages D1 binding: `DB`.
- Initial schema migration `migrations/0001_initial.sql` was previously applied and verified.
- Cloudflare Access protection and `ACCESS_ISSUER` / `ACCESS_AUD` variables are configured.
- The Pages deployment workflow uploads the `functions/` directory.

## Current application status

The current API still authenticates with Cloudflare Access JWTs. The browser interface still contains a local demo mode. Supabase Auth with Google and email/password is the selected product direction, but it is not yet implemented. Keep Cloudflare Access protection in place until Supabase JWT verification, login/signup, platform-owner authorization and seller onboarding have been implemented, tested and deployed.

The current API's identity-derived workspace is a useful isolation foundation, but it is not yet the complete seller SaaS model. Do not onboard real sellers or enter real customer/financial data.

## Data model changes

- `migrations/0002_seller_accounts_and_public_registration.sql` has been committed.
- It adds seller account/subscription metadata, platform-owner-issued seller invitation records, seller-specific public registration links and public registration audit events.
- **Migration 0002 has not been applied to production D1.** Do not assume the new tables exist until it is deliberately applied and verified.
- Each seller must own an isolated workspace. Customers and receivables are scoped to that workspace. The same phone number in two seller workspaces must create separate customer records.
- The platform owner's administrative identity is separate from any seller wallet.

## Required implementation before launch

1. Implement Supabase Auth and server-side JWT verification using Supabase's published signing keys. Support Google and email/password. Never trust a user ID or workspace ID supplied by browser code.
2. Implement platform-owner authorization and invitation acceptance. Invitations must be high-entropy, single-use, expiring and stored only as hashes.
3. Create a seller workspace and seller account only after a valid invitation is accepted. Ensure one seller maps to one workspace.
4. Implement seller-only customer and receivable APIs, including manual customer creation and phone search scoped to that seller.
5. Implement public customer registration using a seller-specific opaque token. Validate inputs, rate-limit requests, prevent enumeration and never return seller data from this endpoint.
6. Do not implement public receivable lookup by name alone. A name is not an authentication factor and could expose another person's financial information. Customer self-service status lookup requires a separate privacy-preserving verification design.
7. Select a billing provider and implement signed webhook verification, idempotency, subscription lifecycle, monthly/annual price configuration, annual discount, grace period and cancellation.
8. Add tenant-isolation, authorization, CSRF, abuse/rate-limit, webhook, migration and API integration tests.
9. Add tested backup/restore, retention/deletion workflows, monitoring, incident response and LGPD review.
10. Run an independent security review before production onboarding.

## Existing API behavior

The current API's GET/POST/PATCH receivables endpoints remain protected by Cloudflare Access and workspace-scoped D1 queries. The API supports phone-only customer matching within the current workspace, integer minor-unit amounts, BRL/USD, audit events and soft cancellation. These behaviors must be preserved when migrating authentication and adding seller ownership.

## Safety and billing

Do not enable paid products or upgrade plans without explicit approval. Never activate a subscription based on a browser-side status update; use verified billing-provider webhooks or an audited platform-owner action. Do not enter real financial or customer data until the launch blockers above are resolved.
