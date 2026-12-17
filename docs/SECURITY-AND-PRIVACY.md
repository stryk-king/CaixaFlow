# CaixaFlow security and privacy

## Current state

The Supabase seller-first implementation is in feat/supabase-seller-auth and is not deployed to production. Production currently uses the earlier Cloudflare Access-gated API and a browser-local demo. Do not enter real customer, payment, banking, tax or other sensitive data.

## Implemented in the feature branch

- Supabase JWT verification against project JWKS for ES256/RS256.
- HS256 token validation by a request to Supabase Auth /auth/v1/user, without embedding a shared JWT secret.
- Validation of issuer, authenticated audience, role, subject, expiration, not-before and issued-at bounds.
- Platform-owner authorization from a server-side PLATFORM_OWNER_USER_ID; no authorization from user-editable metadata.
- Seller workspace resolution from the authenticated user ID and seller_accounts.
- High-entropy seller invites stored as SHA-256 hashes, conditional single-use acceptance, expiration and revocation fields.
- Platform-owner-only seller listing and audited plan/status overrides with a mandatory reason.
- Seller APIs and public registration require an `active` or `trialing` subscription; new sellers start pending.
- Seller-scoped customer and receivable APIs; all database queries are constrained by server-resolved workspace ID.
- Same-origin checks on authenticated mutation endpoints and request-body size limits.
- Public registration token stored as a hash; endpoint only creates a customer in the linked workspace and does not return receivables or payment data.
- D1-backed per-registration-token/per-IP rate counter (five attempts per minute).
- Prepared SQL statements, integer minor-unit amounts and audit events.

## Remaining before production

- Apply reviewed migrations 0002 and 0003 to D1 after backup.
- Configure Supabase, Google OAuth, Pages environment variables and platform-owner UUID.
- Transition Cloudflare Access from its current /api/* login gate after the new API is deployed and validated.
- Run end-to-end auth, token tampering, cross-tenant access, CSRF, invitation replay, public registration and D1 tests.
- Configure backup/restore, operational monitoring, incident response and retention/deletion workflows.
- Complete LGPD privacy notice, terms, lawful-basis and processor review.
- Complete independent security review.

## Design requirements

- Every customer and receivable query/mutation must be scoped to the authenticated seller workspace.
- Never trust tenant IDs, roles or subscription status sent by the browser.
- Store money as integer minor units.
- Keep provider secrets in Cloudflare secret storage, never in source code or browser JavaScript.
- Do not store card data or process payments until a provider and signed webhook design are implemented.
- Do not claim LGPD compliance until operational and legal controls have been reviewed.
