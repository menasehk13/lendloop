"use node";
// Plain Convex runtime would also work (Web Crypto), but "use node" keeps fetch/timeouts predictable.
import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { getSecret, hmacHex } from "./lib/hmac";

const MAX_ATTEMPTS = 5;

/**
 * Sends one loan event to the n8n "request notification" webhook.
 * - Payload is minimal: only what the notification needs.
 * - Signed with HMAC-SHA256 over `${timestamp}.${body}`.
 * - eventId is stable per (loan, status, updatedAt), so n8n can drop duplicates on retry.
 * - Failures retry with exponential backoff, then get recorded as `notify_failed` activity.
 */
export const sendLoanEvent = internalAction({
  args: { loanId: v.id("loans"), eventId: v.string(), attempt: v.number() },
  handler: async (ctx, { loanId, eventId, attempt }) => {
    const url = process.env.N8N_REQUEST_WEBHOOK_URL;
    if (!url) {
      console.warn("N8N_REQUEST_WEBHOOK_URL not set; skipping notification", { eventId });
      return;
    }
    const payload = await ctx.runQuery(internal.automation.loanEventPayload, { loanId, eventId });
    if (!payload) return; // loan deleted meanwhile

    const body = JSON.stringify(payload);
    const timestamp = String(Date.now());
    const signature = await hmacHex(getSecret(), `${timestamp}.${body}`);

    let ok = false;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-LendLoop-Timestamp": timestamp,
          "X-LendLoop-Signature": signature,
          "Idempotency-Key": eventId,
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      ok = res.ok;
      if (!ok) console.error("n8n webhook returned", res.status, { eventId, attempt });
    } catch (err) {
      console.error("n8n webhook request failed", { eventId, attempt, err: String(err) });
    }

    if (ok) {
      await ctx.runMutation(internal.automation.logActivity, { loanId, kind: "request_notified" });
      return;
    }
    if (attempt < MAX_ATTEMPTS) {
      const delayMs = 2 ** attempt * 1000; // 2s, 4s, 8s, 16s
      await ctx.scheduler.runAfter(delayMs, internal.notify.sendLoanEvent, {
        loanId,
        eventId,
        attempt: attempt + 1,
      });
    } else {
      await ctx.runMutation(internal.automation.logActivity, { loanId, kind: "notify_failed" });
    }
  },
});
