# CaixaFlow security and privacy requirements

## Current status
The current `index.html` is a local demonstration. It stores demo entries in the browser's localStorage. It is not a production financial application.

Do not enter real customer, payment, banking, tax, or other sensitive information into the current demo.

## Production security baseline
- Authentication must be provided by a maintained identity provider or a carefully reviewed authentication implementation.
- Every business must be represented by a tenant/workspace.
- Every read and write must be scoped to the authenticated tenant on the server.
- Never trust a tenant ID supplied by the browser without checking membership server-side.
- Use parameterized SQL statements.
- Validate all input on the server, including amount, currency, dates, and identifiers.
- Store money as integer minor units (centavos/cents), never binary floating point.
- Keep an immutable audit trail for important financial state changes.
- Use least-privilege access for administrators and support personnel.
- Do not store card data or process payments in the first release.
- Use HTTPS for all production traffic.
- Protect state-changing requests against CSRF where cookie-based sessions are used.
- Rate-limit authentication and sensitive endpoints.
- Keep secrets in platform secret storage, never in source code or client-side JavaScript.
- Define backup, restore, retention, and incident-response procedures before production use.

## Privacy / LGPD
- Collect only data necessary to manage receivables.
- Explain purpose, legal basis, retention, and user rights in a clear privacy notice.
- Provide a process for data export and deletion where legally appropriate.
- Restrict access to personal data and log administrative access.
- Define a retention policy instead of keeping records indefinitely.
- Review processors and subprocessors before production.
- Do not claim LGPD compliance until the operational and legal controls have been reviewed.

## Release blockers
- [ ] Authentication and account recovery
- [ ] Tenant isolation tests
- [ ] Authorization tests for every endpoint
- [ ] Server-side validation and parameterized queries
- [ ] Audit log
- [ ] Backup and restore test
- [ ] Privacy notice and retention policy
- [ ] Security review and dependency scanning
- [ ] Production monitoring and incident response
