# CaixaFlow production setup — Supabase rollout

## Existing infrastructure

- Cloudflare Pages project: caixaflow-35g.
- Production URL: https://caixaflow-35g.pages.dev.
- D1 database: caixaflow-db, Pages binding: DB.
- Migration 0001_initial.sql was previously applied and verified.
- Cloudflare Access currently protects /api/*. Do not remove it until the replacement rollout is ready.
- Deploy workflow publishes functions/ through Cloudflare Pages.

## Feature branch status

The Supabase implementation is in feat/supabase-seller-auth, not yet merged or deployed. It adds server-side token verification, Google OAuth PKCE and email/password UI, platform-owner-only invitations, individual seller workspaces, manual customer create/search by phone, receivables API, seller-specific public registration links and anonymous customer registration with D1 rate limits.

The existing production site remains unchanged until the feature branch is reviewed, configured and merged. Seller API access requires an `active` or `trialing` subscription; new sellers default to `pending`. The platform owner can set a manual trial or active status with an audited reason, but this is not a payment integration.

## Supabase project configuration

1. Create or select the Supabase project for CaixaFlow. Copy its project URL and public publishable key (or legacy anon key) from the dashboard.
2. In Cloudflare Pages caixaflow-35g production environment variables, add:
   - SUPABASE_URL: project URL, for example https://project-ref.supabase.co.
   - SUPABASE_PUBLISHABLE_KEY: public publishable key. SUPABASE_ANON_KEY is also supported as a fallback.
   - PLATFORM_OWNER_USER_ID: the UUID (auth.users.id) of the platform-owner account. Store it as a secret/secure environment variable. Do not use email or editable user metadata for this authorization.
3. In Supabase Authentication, enable email/password and Google provider. Configure Google's OAuth client credentials in the Supabase dashboard; never commit the client secret.
4. Add the production URL and any intended preview/custom domains to Supabase's allowed redirect URLs. The app's OAuth callback returns to the same site path.
5. Create the platform-owner Auth user through the Supabase dashboard, retrieve its exact user UUID and set PLATFORM_OWNER_USER_ID. This user is not provisioned as a seller and has no customer wallet.

## D1 migrations

Migration 0002 and 0003 have not been applied to production. Review and back up the live database, then apply in order:

- migrations/0002_seller_accounts_and_public_registration.sql
- migrations/0003_public_registration_rate_limits.sql

Do not reapply 0001_initial.sql to the existing database. Verify that seller_accounts, seller_invites, public_registration_links, public_registration_events and public_registration_rate_limits exist before deploying the new API.

## Cloudflare Access transition

The Supabase client needs to reach /api/config before login, so an Access login gate in front of all /api/* will block the new authentication flow. After the new code is deployed and the production variables/migrations are in place, change the Access policy for /api/* to bypass the Access interstitial. The API must then rely on its server-side Supabase JWT verification; the public registration route relies on its opaque, unguessable link token and D1 rate limiting. Do not bypass Access before the new API is actually deployed and tested.

Keep any unrelated Cloudflare Access applications/policies intact. Remove old ACCESS_ISSUER / ACCESS_AUD variables only after confirming no other route uses them.

## Rollout test checklist

- [ ] Public /api/config returns only the Supabase URL and public key.
- [ ] Invalid, expired, wrong-issuer, wrong-audience and forged tokens are rejected.
- [ ] ES256/RS256 tokens validate against JWKS; HS256 tokens are verified by Supabase Auth.
- [ ] Platform owner can sign in but receives no seller wallet.
- [ ] Platform owner can create a seller invite; the token is random, returned once, expiring and single-use.
- [ ] A seller without a valid invitation cannot create a wallet.
- [ ] Two seller users receive different workspaces; the same phone in each wallet remains separate.
- [ ] Seller A cannot read/update Seller B's customers or receivables by guessing IDs.
- [ ] Manual customer create and phone search work only inside the authenticated seller's wallet.
- [ ] Public registration creates a customer only in the workspace bound to its token; repeat attempts are limited to five per minute per link/IP.
- [ ] Public registration never returns receivables, amounts, payment status or other customer records.
- [ ] Password login, Google PKCE callback, token refresh and sign-out work end-to-end.
- [ ] Cloudflare Access does not intercept the new API once the migration is live.

## Known items not finished

- Billing provider selection, payment collection, signed webhooks, subscription activation/suspension and annual pricing.
- QR-code rendering UI for the public customer link (the link itself is generated).
- Customer debt/status self-service. Public lookup by name alone is intentionally excluded because it could disclose financial information.
- Automated integration tests against a real D1 preview database, backup/restore verification, monitoring and independent security/LGPD review.

Do not enter real customer or financial data until the rollout tests and remaining safety controls are complete.
