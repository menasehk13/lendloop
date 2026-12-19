# What I would change for production

This build is meant to run locally and show the design. Before real users, I would change these things.

## Notifications

- **Real delivery.** Replace the mock Code nodes with an email provider (for example Resend or Postmark) using an n8n credential, with templates and an unsubscribe link. Respect a per-user notification preference stored in Convex.
- **Durable de-duplication.** n8n's workflow static data is fine for a demo but not shared across workers and only saved for active workflows. In production I'd keep handled event ids in a small table (Postgres or Redis) with a TTL, or let the email provider's idempotency key do it.
- **Outbox in Convex.** Today an event is scheduled straight from the mutation. I'd add an `outbox` table written in the same transaction, with a cron that re-sends anything stuck, so a failed final retry can still be recovered and replayed from an admin screen.

## n8n hosting

- Run n8n with **Postgres** instead of SQLite, in **queue mode** with Redis if volume grows, behind HTTPS with a real domain instead of a tunnel.
- Set `N8N_ENCRYPTION_KEY` explicitly and back it up, turn on n8n user management with SSO or at least 2FA, and restrict the editor to a VPN or IP allow-list. Only `/webhook/*` should be public.
- Pin the n8n image version instead of `latest`, and keep workflows in git, deployed through the n8n API rather than edited by hand in production.
- Move the shared secret into n8n's credential store or an external secrets manager instead of a container env variable, and re-enable `N8N_BLOCK_ENV_ACCESS_IN_NODE`.

## Security

- **Key rotation.** Support two active signing secrets (current and previous) so the secret can be rotated without downtime, and add a key id header.
- **Replay protection on Convex endpoints.** The 5-minute window limits replay; I'd also store recent signature nonces for that window and reject repeats.
- **Rate limiting** on mutations (requests per user per hour, listings per user) using a Convex rate-limiter component, and on the HTTP endpoints.
- **Admin management.** Replace the `ADMIN_EMAILS` env list with roles managed in Clerk organizations or an admin table with an audit log of admin actions (removals, Trusted Lender changes).
- Add a Content Security Policy and the usual security headers in Next.js, and turn on Clerk bot protection for sign-up.

## Data and privacy

- A retention policy: delete `activity` and `reminders` rows older than, say, 12 months, and anonymise loans when a user deletes their account (Clerk `user.deleted` webhook into Convex).
- A privacy notice explaining that first names are shown to other users and emails are used only for notifications.
- Mask or drop emails from any logs and error reports (Sentry `beforeSend`), and keep n8n execution data for failed runs only, with a short retention (`EXECUTIONS_DATA_MAX_AGE`).

## Product and correctness

- Time zones: due dates are compared in UTC today. I'd store a user time zone and send reminders in the borrower's morning.
- Pagination for tool lists and admin views instead of loading everything.
- Photos of tools via Convex file storage, with size and type checks.

## Testing and operations

- The repo has backend tests (`npm test`). I would add tests for the n8n Code nodes against fixed signature vectors, and a Playwright happy-path test in the browser (list, request, approve, return).
- CI running typecheck, tests and `next build` on every pull request; separate Convex dev and prod deployments with their own secrets.
- Monitoring: send the n8n error workflow to Slack or PagerDuty, alert on `notify_failed` counts in Convex, and add uptime checks on the webhook and the HTTP endpoints.
