import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { firstName } from "./lib/auth";

/**
 * Who gets told about a loan event, and the least data needed to tell them.
 * New request -> the owner. Approved/declined -> the borrower. Cancelled -> the owner.
 * Returned -> the borrower (confirmation).
 */
export const loanEventPayload = internalQuery({
  args: { loanId: v.id("loans"), eventId: v.string() },
  handler: async (ctx, { loanId, eventId }) => {
    const loan = await ctx.db.get(loanId);
    if (!loan) return null;
    const tool = await ctx.db.get(loan.toolId);
    const recipientId =
      loan.status === "pending" || loan.status === "cancelled" ? loan.ownerId : loan.borrowerId;
    const recipient = await ctx.db.get(recipientId);
    if (!recipient) return null;
    return {
      eventId,
      event: loan.status === "pending" ? "request_created" : `request_${loan.status}`,
      loanId: loan._id,
      toolName: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipient: { name: firstName(recipient.name), email: recipient.email },
    };
  },
});

/** Overdue approved loans that have not had a reminder for `today` yet. */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const overdue = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(500);

    const results = [];
    for (const loan of overdue) {
      const reminderKey = `${loan._id}:${today}`;
      const already = await ctx.db
        .query("reminders")
        .withIndex("by_key", (q) => q.eq("reminderKey", reminderKey))
        .unique();
      if (already?.status === "sent") continue;
      const borrower = await ctx.db.get(loan.borrowerId);
      const tool = await ctx.db.get(loan.toolId);
      if (!borrower) continue;
      results.push({
        loanId: loan._id,
        reminderKey,
        toolName: tool?.name ?? "a tool",
        endDate: loan.endDate,
        borrower: { name: firstName(borrower.name), email: borrower.email },
      });
    }
    return results;
  },
});

/** Idempotent write-back: the same reminderKey is only ever recorded once as sent. */
export const recordReminder = internalMutation({
  args: {
    loanId: v.id("loans"),
    reminderKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
  },
  handler: async (ctx, { loanId, reminderKey, status }) => {
    if (!reminderKey.startsWith(`${loanId}:`)) {
      return { ok: false as const, reason: "reminderKey does not match loanId" };
    }
    const loan = await ctx.db.get(loanId);
    if (!loan) return { ok: false as const, reason: "loan not found" };

    const existing = await ctx.db
      .query("reminders")
      .withIndex("by_key", (q) => q.eq("reminderKey", reminderKey))
      .unique();
    const now = Date.now();

    if (existing) {
      if (existing.status === "sent") return { ok: true as const, duplicate: true };
      // A previous attempt failed; allow it to be upgraded to sent once.
      await ctx.db.patch(existing._id, { status, at: now });
    } else {
      await ctx.db.insert("reminders", { loanId, reminderKey, status, at: now });
    }
    await ctx.db.insert("activity", {
      loanId,
      kind: status === "sent" ? "reminder_sent" : "reminder_failed",
      at: now,
    });
    if (status === "sent") await ctx.db.patch(loanId, { lastReminderAt: now });
    return { ok: true as const, duplicate: false };
  },
});

export const logActivity = internalMutation({
  args: {
    loanId: v.id("loans"),
    kind: v.union(v.literal("request_notified"), v.literal("notify_failed")),
  },
  handler: async (ctx, { loanId, kind }) => {
    if (!(await ctx.db.get(loanId))) return;
    await ctx.db.insert("activity", { loanId, kind, at: Date.now() });
  },
});
