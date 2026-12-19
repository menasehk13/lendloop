import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "other",
] as const;

export const categoryValidator = v.union(
  v.literal("power_tools"),
  v.literal("hand_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("cleaning"),
  v.literal("other"),
);

export const conditionValidator = v.union(
  v.literal("new"),
  v.literal("good"),
  v.literal("fair"),
  v.literal("worn"),
);

export const loanStatusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    // ISO dates, YYYY-MM-DD, inclusive
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatusValidator,
    updatedAt: v.number(),
    lastReminderAt: v.optional(v.number()),
  })
    .index("by_tool", ["toolId"])
    .index("by_tool_status", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_status_end", ["status", "endDate"]),

  // Idempotency ledger for overdue reminders written back by n8n.
  reminders: defineTable({
    loanId: v.id("loans"),
    reminderKey: v.string(), // `${loanId}:${YYYY-MM-DD}`
    status: v.union(v.literal("sent"), v.literal("failed")),
    at: v.number(),
  })
    .index("by_key", ["reminderKey"])
    .index("by_loan", ["loanId"]),

  // Automation activity shown on each loan ("Reminder sent 2 days ago").
  activity: defineTable({
    loanId: v.id("loans"),
    kind: v.union(
      v.literal("request_notified"),
      v.literal("notify_failed"),
      v.literal("reminder_sent"),
      v.literal("reminder_failed"),
    ),
    at: v.number(),
  }).index("by_loan", ["loanId"]),
});
