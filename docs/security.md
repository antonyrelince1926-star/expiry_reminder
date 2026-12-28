# Security Notes

- SQL values are passed through JDBC `PreparedStatement` parameters.
- Product queries and changes are scoped to the demo user's ID.
- Product text rendered by JSP is escaped by `Html.escape`.
- Mutating forms use a per-session random token checked with a constant-time comparison.
- CSV restore limits upload size and row count, validates product fields, uses prepared statements, and imports each file in one database transaction.
- Application responses set a restrictive Content Security Policy, `X-Content-Type-Options`, `X-Frame-Options`, and a referrer policy.
- The session cookie is HttpOnly. Enable secure cookies when deploying behind HTTPS.

This app currently uses a single seeded demo user and has no login or account authorization. Do not expose it as a multi-user or public production service without implementing authentication and authorization first.
