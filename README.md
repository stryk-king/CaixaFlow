# CaixaFlow

A receivables tracker prototype for small businesses.

## Current live experience

The public interface remains a browser-local demonstration. It supports creating and deleting demo receivables, marking and reopening payments, search, status filters, overdue calculation, BRL/USD display without mixing currencies, CSV export, and PT/EN interface text.

## Data safety — important

The public demo stores records in this browser's `localStorage`. It has no active account system, server-side persistence, backup, synchronization or access control. **Do not enter real customer, payment, banking, tax or sensitive financial information.** Browser data may be lost or accessed by someone using the same device/profile. The product does not process payments or send collection messages.

## Backend foundation

A fail-closed Cloudflare Pages Function is present at `functions/api/receivables.js`. It validates Cloudflare Access JWTs, derives workspace identity server-side, scopes database queries by workspace, uses parameterized D1 statements and writes audit events. It requires a D1 database binding and Cloudflare Access configuration before it can serve authenticated requests.

Follow [the production setup guide](docs/PRODUCTION-SETUP.md). The backend is not yet connected to the browser interface and must not be treated as production-ready.

## Development

Open `index.html` locally for the demo. Apply the SQL migration only to a deliberately provisioned D1 database after reviewing the production setup guide.

## Remaining launch blockers

- Provision D1 and bind it as `DB`.
- Configure a default-deny Cloudflare Access application for `/api/*` and set the issuer/audience variables.
- Connect the UI to the API; remove demo persistence from authenticated production mode.
- Add integration, tenant-isolation, authorization, CSRF and backup/restore tests.
- Complete LGPD/privacy, retention, monitoring and independent security reviews.
