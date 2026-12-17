# CaixaFlow

A lightweight receivables tracker for small businesses.

## MVP status

The current MVP is a static, browser-local prototype with receivable creation/deletion, paid/unpaid status, search, filters, overdue calculation, BRL/USD display without mixing currencies, CSV export, and Portuguese/English interface toggle.

## Important data limitation

Records are stored in browser `localStorage`. There is no account system, server database, backup, synchronization, access control, or dedicated security layer. Browser data can be lost or accessed by someone with access to the device/profile. **Do not enter real customer, payment, or sensitive financial information.** This prototype does not process payments or send collection messages.

## Run locally

Open `index.html` in a browser or serve this folder with any static web server.

## Production requirements

Before real customer use, build and test a backend API, managed database, authentication and tenant isolation, server-side validation, audit trail, encryption, backups, privacy/terms and LGPD review, monitoring, and security controls. Payment processing must be separately selected and reviewed.

## Deployment

GitHub Actions performs static-file sanity checks. Production hosting and backend services are not configured.

## Roadmap

1. Validate workflow with fictional data.
2. Define data model and tenant/security boundaries.
3. Build backend, authentication, and persistence.
4. Add reminders and reports after privacy and consent requirements are defined.
5. Complete security and usability testing before onboarding real businesses.
