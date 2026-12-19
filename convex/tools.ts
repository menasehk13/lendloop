import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { categoryValidator, conditionValidator } from "./schema";
import { requireUser } from "./lib/auth";
import { todayUtc } from "./lib/dates";

const MAX_NAME = 80;
const MAX_DESCRIPTION = 500;

function clean(text: string, max: number, label: string): string {
  const t = text.trim();
  if (!t) throw new ConvexError(`${label} is required.`);
  if (t.length > max) throw new ConvexError(`${label} must be ${max} characters or fewer.`);
  return t;
}

async function isOnLoanToday(ctx: QueryCtx, toolId: Id<"tools">): Promise<boolean> {
  const today = todayUtc();
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
  // An approved loan blocks the tool from its start date until it is marked returned.
  return approved.some((l) => l.startDate <= today);
}

/** Public: name and category only. No owner details, no IDs of people. */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").order("desc").take(200);
    return tools.map((t) => ({ _id: t._id, name: t.name, category: t.category }));
  },
});

/** Signed-in browse view with availability, filterable by category. */
export const listAll = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, { category }) => {
    const me = await requireUser(ctx);
    const tools = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", category))
          .order("desc")
          .take(200)
      : await ctx.db.query("tools").order("desc").take(200);

    return await Promise.all(
      tools.map(async (t) => {
        const owner = await ctx.db.get(t.ownerId);
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          isMine: t.ownerId === me._id,
          ownerTrusted: owner?.trustedLender ?? false,
          available: !(await isOnLoanToday(ctx, t._id)),
        };
      }),
    );
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .collect();
    return await Promise.all(
      tools.map(async (t) => ({ ...t, available: !(await isOnLoanToday(ctx, t._id)) })),
    );
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ownerId: me._id,
      name: clean(args.name, MAX_NAME, "Name"),
      category: args.category,
      condition: args.condition,
      description: clean(args.description, MAX_DESCRIPTION, "Description"),
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, { toolId, ...fields }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Tool not found.");
    // Users edit only their own listings. Admins can remove, not edit, others' listings.
    if (tool.ownerId !== me._id) throw new ConvexError("You can only edit your own listings.");
    await ctx.db.patch(toolId, {
      name: clean(fields.name, MAX_NAME, "Name"),
      category: fields.category,
      condition: fields.condition,
      description: clean(fields.description, MAX_DESCRIPTION, "Description"),
    });
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new ConvexError("Tool not found.");
    if (tool.ownerId !== me._id && me.role !== "admin") {
      throw new ConvexError("You can only delete your own listings.");
    }
    const active = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
      .first();
    if (active && me.role !== "admin") {
      throw new ConvexError("This tool is on loan. Mark it returned before deleting it.");
    }
    // Close out open requests so nobody is left waiting on a tool that no longer exists.
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId))
      .collect();
    for (const loan of loans) {
      if (loan.status === "pending" || loan.status === "approved") {
        await ctx.db.patch(loan._id, { status: "cancelled", updatedAt: Date.now() });
      }
    }
    await ctx.db.delete(toolId);
  },
});
