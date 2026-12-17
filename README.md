# CaixaFlow

CaixaFlow is a receivables SaaS for independent sellers.

## Product model

- Sellers are the paying users and have individual logins.
- Each seller has a private workspace and customer wallet.
- Customers do not pay and do not have a dashboard login.
- Customers can register through their seller's public link/QR code by entering name and phone.
- Sellers can also register customers manually.
- A seller can search only their own customer wallet by phone.
- A phone number used by different sellers represents separate customer records.

The platform owner has a separate administrative role. The platform owner's account is not a shared seller wallet.

## Important privacy boundary

Public lookup of receivables by customer name alone is not enabled. Names are not unique and do not prove identity; a name-only lookup could disclose another person's financial information. A privacy-preserving verification method is required before customer self-service debt lookup can be launched.

## Backend and deployment status

The current application still uses a Cloudflare Access JWT in its API and includes a browser-local demo. Supabase Auth (Google and email/password) is the selected replacement direction, but the new authentication flow is not yet implemented. Keep existing Cloudflare Access protection until its replacement has been deployed and tested.

D1 migration `0002_seller_accounts_and_public_registration.sql` adds the seller-account, invitation, public registration and subscription data model. It is committed but has **not** been applied to production.

Read [the production setup guide](docs/PRODUCTION-SETUP.md) and [the product architecture](docs/PRODUCT-ARCHITECTURE.md) before provisioning or applying migrations.

## Safety

Do not enter real customer, payment, banking, tax or sensitive financial data until authentication, tenant isolation, public endpoint protections, backup/restore, monitoring and LGPD review are complete.
