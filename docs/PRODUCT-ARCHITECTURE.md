# CaixaFlow — product architecture

## Product model

CaixaFlow is a SaaS operated by a platform owner. Sellers are the paying users; customers are free public users and never receive a dashboard login.

### Roles

- **Platform owner:** manages seller onboarding, accounts and subscription operations. This role is not a seller wallet.
- **Seller:** has an individual login and an isolated workspace/customer wallet. A seller can register customers manually or share their own public registration link/QR code.
- **Customer:** has no login. They can submit their name and phone through the seller's public registration page. They do not get access to seller features.

### Isolation rules

- Every seller maps to exactly one workspace.
- Every customer and receivable belongs to exactly one seller workspace.
- The same phone number used by two sellers creates two separate customer records.
- Seller search by phone is limited to the authenticated seller's workspace.
- A public registration token resolves to exactly one seller workspace and can only create a customer in that workspace.
- No browser-supplied workspace ID is trusted.
- Platform-owner administration must use a separate server-side authorization check and must never turn the owner's personal wallet into a shared seller wallet.

### Customer registration and lookup

There are two customer-registration paths that feed the same seller wallet:

1. Seller manually enters customer name and phone while authenticated.
2. Customer opens the seller's public link/QR code and enters name and phone without creating an account.

A seller can search their own wallet by phone. Public customer debt lookup by name alone is **not implemented**: names are not unique and do not authenticate a person. Exposing receivables from a name-only public search could disclose another person's financial information. Before enabling customer self-service status lookup, the product needs a privacy-preserving verification method and a reviewed abuse-control design.

### Plans and billing

- Sellers are the paying accounts; customers do not pay.
- Monthly and annual plans are supported by the data model; annual pricing/discount is a commercial setting.
- Subscription state is stored separately from receivables.
- Payment processing provider, plan prices, grace period, cancellation policy and webhook verification must be selected and implemented before billing is enabled.
- Never activate a seller subscription based only on a browser request; subscription status must be updated from verified billing-provider events or a controlled platform-owner action.

## Implementation status

- D1's original workspace model already scopes customers and receivables to a workspace.
- Migration `0002_seller_accounts_and_public_registration.sql` adds seller-account, invitation, public-registration-link, registration-event and subscription foundations.
- Migration 0002 has been committed but **has not been applied to production D1**.
- Supabase Auth (Google and email/password) is the selected direction, but JWT verification, signup/invitation acceptance, platform-owner authorization, public registration endpoints and the UI are not yet implemented.
- The current API still validates Cloudflare Access JWTs. Do not remove the existing Access configuration until the Supabase Auth replacement is implemented, tested and deployed.
- Do not enter real customer or financial data until authentication, isolation, public endpoint abuse controls, backup/restore and privacy review are complete.
