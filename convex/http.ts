import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { verifySignedRequest } from "./lib/hmac";
import { todayUtc } from "./lib/dates";

const http = httpRouter();

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function authorized(req: Request, rawBody: string) {
  return verifySignedRequest(
    req.headers.get("X-LendLoop-Timestamp"),
    req.headers.get("X-LendLoop-Signature"),
    rawBody,
  );
}

/** n8n daily job: list overdue loans that still need today's reminder. Signed over an empty body. */
http.route({
  path: "/n8n/overdue",
  method: "GET",
  handler: httpAction(async (ctx, req) => {
    if (!(await authorized(req, ""))) return json(401, { error: "invalid signature" });
    const today = todayUtc();
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today });
    return json(200, { today, loans });
  }),
});

/** n8n write-back after each reminder. Idempotent on reminderKey. */
http.route({
  path: "/n8n/reminders",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const raw = await req.text();
    if (raw.length > 10_000) return json(413, { error: "payload too large" });
    if (!(await authorized(req, raw))) return json(401, { error: "invalid signature" });

    let parsed: { loanId?: unknown; reminderKey?: unknown; status?: unknown };
    try {
      parsed = JSON.parse(raw);
    } catch {
      return json(400, { error: "invalid json" });
    }
    const { loanId, reminderKey, status } = parsed;
    if (
      typeof loanId !== "string" ||
      typeof reminderKey !== "string" ||
      (status !== "sent" && status !== "failed")
    ) {
      return json(400, { error: "expected { loanId, reminderKey, status: 'sent' | 'failed' }" });
    }
    try {
      const result = await ctx.runMutation(internal.automation.recordReminder, {
        loanId: loanId as Id<"loans">,
        reminderKey,
        status,
      });
      return json(result.ok ? 200 : 404, result);
    } catch {
      // e.g. a malformed loan id fails validation
      return json(400, { error: "invalid loanId" });
    }
  }),
});

export default http;
