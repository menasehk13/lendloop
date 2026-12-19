# LendLoop

A small tool-lending app for neighbours: list a drill, borrow a ladder, get a reminder when something is overdue.

Built with **Next.js (App Router)**, **Clerk** (auth), **Convex** (database, functions, HTTP endpoints) and **n8n** (notifications and scheduled reminders), all in TypeScript.

## What it does

**Public page (`/`)**: a tagline, a read-only list of tools (name and category only) and a "Sign in to lend or borrow" button.

**Signed in (`/app`)**:

- List a tool (name, category, condition, description), edit it or delete it
- Browse all tools, filter by category, request to borrow for a date range
- See **My listings**, **My requests** and **Incoming requests**
- Approve or decline requests on your own tools, and mark a loan returned
- Each loan shows its recent automation activity (notification sent, reminder sent, failures)

**Admins** (emails listed in `ADMIN_EMAILS`) also get an **Admin** tab: remove any listing, view all loans, and mark a user as a **Trusted Lender** (shown as a "trusted lender" badge on their tools).

**Automations (n8n)**:

1. **Request notification**: when a request is created, approved, declined, cancelled or returned, Convex calls an n8n webhook, which notifies the right person (mocked as a log line).
2. **Daily overdue reminders**: every day n8n asks Convex for overdue loans, reminds each borrower (mocked), and writes the reminder status back to Convex.
3. **Error handler**: any failed workflow run is logged in one place.

## Project layout

```
app/                    Next.js pages (public list, signed-in app)
components/             UI pieces (Browse, MyListings, MyRequests, IncomingRequests, AdminPanel, Activity)
middleware.ts           Clerk middleware, protects /app
convex/
  schema.ts             users, tools, loans, reminders, activity
  auth.config.ts        Clerk as the Convex auth provider
  users.ts tools.ts loans.ts   public queries and mutations, all with role checks
  notify.ts             action that calls the n8n webhook (signed, retried)
  automation.ts         internal queries/mutations used by n8n endpoints
  http.ts               signed HTTP endpoints for n8n: GET /n8n/overdue, POST /n8n/reminders
  lib/                  auth helpers, date helpers, HMAC helpers
  lendloop.test.ts      backend tests (convex-test + Vitest)
n8n/workflows/          exported workflow JSON (no secrets inside)
docker-compose.yml      self-hosted n8n
PRODUCTION.md           what I would change before real users
```

## Setup

You need Node 20+, Docker, and free accounts on Clerk and Convex.

### 1. Install

```bash
npm install
```

### 2. Clerk

1. Create an application in the Clerk dashboard (email sign-in is enough).
2. Copy the publishable key and secret key into `.env.local`:
   ```
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ```
3. Go to **Configure > JWT templates > New template > Convex**. Keep the name `convex`. Make sure the claims include `email` and `name` (the Convex preset does). Copy the **Issuer** URL; you need it in the next step.

### 3. Convex

```bash
npx convex dev
```

The first run asks you to log in and create a project. It writes `NEXT_PUBLIC_CONVEX_URL` to `.env.local` and generates `convex/_generated`. Leave it running.

In another terminal, set the server-side variables (these live in Convex, not in any file):

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
npx convex env set ADMIN_EMAILS you@example.com
npx convex env set LENDLOOP_WEBHOOK_SECRET "$(openssl rand -hex 32)"
```

Keep a copy of the secret; n8n needs the same value.

### 4. Run the app

```bash
npm run dev
```

Open http://localhost:3000, sign in, list a tool. Sign in as a second user in a private window to request it.

### 5. n8n

```bash
cp .env.n8n.example .env.n8n
# put the same LENDLOOP_WEBHOOK_SECRET in .env.n8n
# CONVEX_SITE_URL is your deployment URL ending in .convex.site (shown in the Convex dashboard)
docker compose up -d
```

Open http://localhost:5678 and create the owner account.

**Import the workflows**: Workflows > Import from file, once for each file in `n8n/workflows/`:

- `error-handler.json`
- `request-notification.json`
- `overdue-reminders.json`

Then, in **Request notification** and **Daily overdue reminders**, open Settings and set **Error workflow** to "LendLoop - Error handler". Activate both workflows.

**Let Convex reach n8n.** Convex runs in the cloud, so it can't call `localhost`. Expose n8n with a tunnel, for example:

```bash
cloudflared tunnel --url http://localhost:5678
```

and tell Convex where the webhook is:

```bash
npx convex env set N8N_REQUEST_WEBHOOK_URL https://<your-tunnel>.trycloudflare.com/webhook/lendloop-request
```

If `N8N_REQUEST_WEBHOOK_URL` is not set, the app still works; it just skips notifications.

### 6. Try the automations

- **Notification**: request a tool as user B. The loan shows "Notification sent" in its activity. (Successful runs of this workflow are not kept in n8n's Executions list on purpose; failed ones are.)
- **Overdue reminder**: approve a loan, then make it overdue by editing its `endDate` to a past date in the Convex dashboard (Data > loans). In n8n, open "Daily overdue reminders" and click **Execute workflow**. The loan's activity shows "Reminder sent". Run it again: nothing new is recorded, because the write-back is idempotent per loan per day.

## Tests

Backend tests use Convex's official `convex-test` harness with Vitest, so they run without a deployment. After `npx convex dev` has generated `convex/_generated`, run:

```bash
npm test
```

They cover: the public list exposing name and category only; role checks (owner-only actions, admin-only views, admin role from `ADMIN_EMAILS`); first-name-only data for other users; loan rules (no self-borrowing, no past dates, no duplicate or overlapping loans); the signed request webhook with its `Idempotency-Key`; 5 retries then `notify_failed`; and the overdue and reminder endpoints rejecting bad, old or tampered signatures while recording each reminder only once.

## Environment variables

| Where | Name | What |
|---|---|---|
| `.env.local` | `NEXT_PUBLIC_CONVEX_URL` | Written by `npx convex dev` |
| `.env.local` | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key |
| `.env.local` | `CLERK_SECRET_KEY` | Clerk secret key |
| Convex env | `CLERK_JWT_ISSUER_DOMAIN` | Issuer from the Clerk `convex` JWT template |
| Convex env | `ADMIN_EMAILS` | Comma-separated emails that get the admin role |
| Convex env | `LENDLOOP_WEBHOOK_SECRET` | Shared HMAC secret, at least 32 characters |
| Convex env | `N8N_REQUEST_WEBHOOK_URL` | Public URL of the n8n request webhook |
| `.env.n8n` | `LENDLOOP_WEBHOOK_SECRET` | Same value as in Convex |
| `.env.n8n` | `CONVEX_SITE_URL` | `https://<deployment>.convex.site` |

`.env.local`, `.env.n8n` and `n8n-data/` are git-ignored.

## Architecture

```
 Browser ──Clerk session──▶ Next.js ──Clerk JWT──▶ Convex queries/mutations
                                                     │
                       loan created/changed          │ scheduler (after commit)
                                                     ▼
                                        convex/notify.ts (action)
                                                     │ POST, HMAC-signed, Idempotency-Key
                                                     ▼
                                        n8n: Request notification ──▶ notify (mock)

 n8n: Daily overdue reminders (08:00 UTC)
   │ GET /n8n/overdue  (signed)            ──▶ Convex HTTP action ──▶ overdue loans
   │ remind each borrower (mock)
   └ POST /n8n/reminders (signed, per loan) ──▶ Convex HTTP action ──▶ reminders + activity

 Any failed n8n run ──▶ Error handler workflow
```

- **Convex is the source of truth.** n8n holds no business data; it only reacts to events and asks Convex what to do.
- **Notifications are queued after the mutation commits** (`ctx.scheduler.runAfter(0, ...)`), so a slow or down n8n never blocks or rolls back a user action.
- **Activity per loan** is stored in Convex and shown on each loan card, so users and admins can see what the automations did.

## Security decisions

**Authentication and roles**

- Clerk handles sign-in; Convex verifies the Clerk JWT on every call (`auth.config.ts`).
- Every public Convex function checks the caller itself (`requireUser` / `requireAdmin`). Hiding a button in the UI is not relied on.
- Owners can only edit, delete, approve, decline or mark returned on their own tools. Borrowers can only cancel their own pending requests. Admin-only functions check the role on the server.
- The admin role comes from `ADMIN_EMAILS` in the Convex environment, never from the client or from user metadata the client can change.
- `/app` is protected by Clerk middleware, and the data behind it is protected again in Convex.

**Convex ↔ n8n**

- Both directions are signed with **HMAC-SHA256** over `timestamp.rawBody`, sent as `X-LendLoop-Timestamp` and `X-LendLoop-Signature`. The receiver recomputes it on the exact raw bytes and compares in constant time.
- Requests older than **5 minutes** are rejected, which limits replay.
- The secret is at least 32 characters and lives only in the Convex environment and the n8n container environment. **The exported workflow JSON contains no secrets or URLs**; Code nodes read `$env`.
- The Convex endpoints only accept the exact shape they expect, cap the body size (10 KB), and check that a `reminderKey` belongs to the `loanId` it's sent with.

**Reliability**

- **Idempotent write-backs**: each reminder has a key `loanId:YYYY-MM-DD`. Recording the same key twice is a no-op, so n8n retries or a manual rerun never double-count. Convex also skips loans that already got today's reminder.
- **Duplicate notifications**: each event has a stable `eventId` (`loanId:status:updatedAt`), sent as `Idempotency-Key`. n8n remembers handled ids for 7 days and drops repeats.
- **Retries**: Convex retries a failed webhook call with exponential backoff (2s, 4s, 8s, 16s, 5 attempts) and then records `notify_failed` on the loan. n8n's HTTP nodes retry 3 times, 2 seconds apart. After that the error workflow logs the failure.

**Data minimisation**

- The public page and unauthenticated queries return tool name and category only: no owner, no description, no availability.
- Signed-in users see other people by **first name only**. No email address is ever sent to the browser, including your own; Convex keeps emails server-side for notifications.
- Webhook payloads carry only what a notification needs: event type, loan id, tool name, dates, and the recipient's first name and email. No user ids, no other party's email, no descriptions.
- The n8n mock logs first names, not email addresses. Successful request-notification executions are not saved in n8n (`saveDataSuccessExecution: none`), so payloads don't pile up there.

## Production changes

See [PRODUCTION.md](./PRODUCTION.md).
