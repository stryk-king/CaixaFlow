# CaixaFlow

CaixaFlow is a receivables SaaS for independent sellers.

## Product model

- Sellers are the paying users and each one has an individual login and private customer wallet.
- The platform owner has a separate administrative identity and does not share a seller wallet.
- Each seller workspace stores only that seller's customers and receivables.
- A seller can manually register customers, search their own wallet by phone, and create or update receivables.
- A seller can generate an opaque public registration link. Customers use it to submit name and phone without an account; the record enters only the linked seller's wallet.
- Customers do not pay, do not receive a dashboard login, and cannot query receivables by name.

## Authentication and onboarding

The Supabase implementation in the feature branch adds Google OAuth with PKCE and email/password. Pages Functions verify access tokens server-side using the project's JWKS for ES256/RS256, and verify HS256 tokens against Supabase Auth's /auth/v1/user endpoint. Browser user metadata is never used to grant roles.

The platform owner is configured with the server-side PLATFORM_OWNER_USER_ID setting. Only that identity can generate seller invitations. Invitation tokens are high-entropy, stored as SHA-256 hashes, single-use and expire after seven days by default. A seller workspace is created only after a valid invitation is accepted.

## Implementation status

- Seller-scoped receivables API and manual customer create/search endpoints are implemented in the feature branch.
- Seller-specific public registration-link rotation and a public name/phone form are implemented.
- The platform owner can list sellers and change their plan/status with a mandatory audit reason.
- Seller APIs and public registration are enabled only for `active` or `trialing` subscriptions; new invitations begin in `pending` state.
- Anonymous registration uses D1-backed per-link/per-IP rate counters and does not expose receivables.
- Supabase configuration, migration application, Cloudflare Access policy transition, Google OAuth provider setup and end-to-end production tests are still required.
- The feature branch is not yet merged or deployed to production. Do not enter real customer or financial data until setup and security review are complete.

## Data migrations

- 0001_initial.sql: original workspace/customer/receivable/audit schema; previously applied to the production D1 database.
- 0002_seller_accounts_and_public_registration.sql: seller accounts, invitations, public links, registration events and plan metadata. Not yet applied to production.
- 0003_public_registration_rate_limits.sql: D1 storage for anonymous public-registration rate limits. Not yet applied to production.

Apply migrations in order only after reviewing the live D1 database and making a backup. See docs/PRODUCTION-SETUP.md.

## Privacy boundary

Public lookup of receivables by customer name alone is intentionally not implemented. Names are not unique and do not prove identity; a name-only lookup could disclose another person's financial information. A separate privacy-preserving verification method is required before customer self-service debt lookup can be launched.

## Safety

Do not enter real customer, payment, banking, tax or sensitive financial data until authentication, tenant isolation, public endpoint protections, backup/restore, monitoring and LGPD review are complete.
