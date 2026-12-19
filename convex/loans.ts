import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { firstName, requireAdmin, requireUser } from "./lib/auth";
import { assertIsoDate, rangesOverlap, todayUtc } from "./lib/dates";

const MAX_LOAN_DAYS = 30;

async function hasApprovedOverlap(
  ctx: QueryCtx,
  toolId: Id<"tools">,
  startDate: string,
  endDate: string,
  ignoreLoanId?: Id<"loans">,
) {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
  return approved.some(
    (l) => l._id !== ignoreLoanId && rangesOverlap(startDate, endDate, l.startDate, l.endDate),
  );
}

/** Queue the "request created / status changed" webhook to n8n. Runs after the mutation commits. */
async function queueNotification(ctx: MutationCtx, loan: Doc<"loans">) {
  await ctx.scheduler.runAfter(0, internal.notify.sendLoanEvent, {
    loanId: loan._id,
    eventId: `${loan._id}:${loan.status}:${loan.updatedAt}`,
    attempt: 1,
  });
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const me = await requireUser(ctx);
    assertIsoDate(startDate, "Start date");
    assertIsoDate(endDate, "End date");
    if (endDate < startDate) throw new ConvexError("End date must be on or after the start date.");
    if (startDate < todayUtc()) throw new ConvexError("Start date can't be in the past.");
    const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1;
    if (days > MAX_LOAN_DAYS) throw new ConvexError(`Loans can be at most ${MAX_LOAN_DAYS} days.`);

    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Tool not found.");
    if (tool.ownerId === me._id) throw new ConvexError("You can't borrow your own tool.");

    const mine = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .collect();
    if (mine.some((l) => l.toolId === toolId && l.status === "pending")) {
      throw new ConvexError("You already have a pending request for this tool.");
    }
    if (await hasApprovedOverlap(ctx, toolId, startDate, endDate)) {
      throw new ConvexError("That tool is already lent out for some of those dates.");
    }

    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: me._id,
      startDate,
      endDate,
      status: "pending",
      updatedAt: now,
    });
    await queueNotification(ctx, (await ctx.db.get(loanId))!);
    return loanId;
  },
});

export const respond = mutation({
  args: { loanId: v.id("loans"), decision: v.union(v.literal("approve"), v.literal("decline")) },
  handler: async (ctx, { loanId, decision }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new ConvexError("Request not found.");
    if (loan.ownerId !== me._id) throw new ConvexError("Only the tool's owner can answer this request.");
    if (loan.status !== "pending") throw new ConvexError("This request has already been answered.");

    if (decision === "approve") {
      if (await hasApprovedOverlap(ctx, loan.toolId, loan.startDate, loan.endDate, loan._id)) {
        throw new ConvexError("Those dates now clash with another approved loan.");
      }
    }
    await ctx.db.patch(loanId, {
      status: decision === "approve" ? "approved" : "declined",
      updatedAt: Date.now(),
    });
    await queueNotification(ctx, (await ctx.db.get(loanId))!);
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new ConvexError("Request not found.");
    if (loan.borrowerId !== me._id) throw new ConvexError("Only the borrower can cancel this request.");
    if (loan.status !== "pending") throw new ConvexError("Only pending requests can be cancelled.");
    await ctx.db.patch(loanId, { status: "cancelled", updatedAt: Date.now() });
    await queueNotification(ctx, (await ctx.db.get(loanId))!);
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new ConvexError("Loan not found.");
    if (loan.ownerId !== me._id) throw new ConvexError("Only the tool's owner can mark it returned.");
    if (loan.status !== "approved") throw new ConvexError("Only an active loan can be marked returned.");
    await ctx.db.patch(loanId, { status: "returned", updatedAt: Date.now() });
    await queueNotification(ctx, (await ctx.db.get(loanId))!);
  },
});

async function withDetails(ctx: QueryCtx, loan: Doc<"loans">, viewer: "owner" | "borrower" | "admin") {
  const tool = await ctx.db.get(loan.toolId);
  const otherId = viewer === "owner" ? loan.borrowerId : loan.ownerId;
  const other = await ctx.db.get(otherId);
  const recent = await ctx.db
    .query("activity")
    .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
    .order("desc")
    .take(3);
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Deleted tool",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    overdue: loan.status === "approved" && loan.endDate < todayUtc(),
    otherParty: other ? firstName(other.name) : "Unknown",
    activity: recent.map((a) => ({ kind: a.kind, at: a.at })),
  };
}

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => withDetails(ctx, l, "borrower")));
  },
});

export const incomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((l) => withDetails(ctx, l, "owner")));
  },
});

/** Admin: every loan, with both parties' first names and the lender's trusted flag. */
export const adminListLoans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(200);
    return await Promise.all(
      loans.map(async (l) => {
        const base = await withDetails(ctx, l, "admin");
        const owner = await ctx.db.get(l.ownerId);
        const borrower = await ctx.db.get(l.borrowerId);
        return {
          ...base,
          ownerId: l.ownerId,
          lender: owner ? firstName(owner.name) : "Unknown",
          lenderTrusted: owner?.trustedLender ?? false,
          borrower: borrower ? firstName(borrower.name) : "Unknown",
        };
      }),
    );
  },
});
