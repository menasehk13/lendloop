/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "s".repeat(48);

function day(offset: number) {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}
async function hmac(message: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function signed(body: string) {
  const ts = String(Date.now());
  return { "X-LendLoop-Timestamp": ts, "X-LendLoop-Signature": await hmac(`${ts}.${body}`) };
}

async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ tokenIdentifier: "clerk|owner", email: "owner@example.com", name: "Olivia Owner" });
  const borrower = t.withIdentity({ tokenIdentifier: "clerk|borrower", email: "bo@example.com", name: "Ben Borrower" });
  const admin = t.withIdentity({ tokenIdentifier: "clerk|admin", email: "admin@example.com", name: "Ada Admin" });
  await owner.mutation(api.users.store, {});
  await borrower.mutation(api.users.store, {});
  await admin.mutation(api.users.store, {});
  const toolId = await owner.mutation(api.tools.create, { name: "Cordless drill", category: "power_tools", condition: "good", description: "18V with two batteries" });
  return { t, owner, borrower, admin, toolId };
}

beforeEach(() => {
  vi.stubEnv("LENDLOOP_WEBHOOK_SECRET", SECRET);
  vi.stubEnv("ADMIN_EMAILS", "admin@example.com");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("public page", () => {
  test("shows name and category only", async () => {
    const { t } = await setup();
    const list = await t.query(api.tools.listPublic, {});
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]).sort()).toEqual(["_id", "category", "name"]);
  });
});

describe("roles", () => {
  test("signed-out users can't list tools", async () => {
    const { t } = await setup();
    await expect(t.mutation(api.tools.create, { name: "x", category: "other", condition: "good", description: "" })).rejects.toThrow();
  });
  test("admin role only comes from ADMIN_EMAILS", async () => {
    const { owner, admin } = await setup();
    expect((await owner.query(api.users.me, {}))?.role).toBe("user");
    expect((await admin.query(api.users.me, {}))?.role).toBe("admin");
  });
  test("non-owners can't delete or approve, admins can remove listings", async () => {
    const { borrower, admin, owner, toolId } = await setup();
    await expect(borrower.mutation(api.tools.remove, { toolId })).rejects.toThrow();
    const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    await expect(borrower.mutation(api.loans.respond, { loanId, decision: "approve" })).rejects.toThrow();
    await expect(owner.query(api.loans.adminListLoans, {})).rejects.toThrow();
    expect(await admin.query(api.loans.adminListLoans, {})).toHaveLength(1);
    await admin.mutation(api.tools.remove, { toolId });
    expect(await owner.query(api.tools.myListings, {})).toHaveLength(0);
  });
  test("users see other people by first name only, no emails", async () => {
    const { borrower, owner, toolId } = await setup();
    await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    const incoming = await owner.query(api.loans.incomingRequests, {});
    expect(JSON.stringify(incoming)).not.toContain("@");
    expect(JSON.stringify(incoming)).toContain("Ben");
    expect(JSON.stringify(incoming)).not.toContain("Borrower");
  });
});

describe("loan rules", () => {
  test("request, approve, overlap blocked, return", async () => {
    const { t, owner, borrower, toolId } = await setup();
    await expect(owner.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) })).rejects.toThrow(/own tool/);
    await expect(borrower.mutation(api.loans.request, { toolId, startDate: day(-2), endDate: day(1) })).rejects.toThrow(/past/);
    const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    await expect(borrower.mutation(api.loans.request, { toolId, startDate: day(5), endDate: day(6) })).rejects.toThrow(/pending/);
    await owner.mutation(api.loans.respond, { loanId, decision: "approve" });
    const other = t.withIdentity({ tokenIdentifier: "clerk|c", email: "c@example.com", name: "Cara" });
    await other.mutation(api.users.store, {});
    await expect(other.mutation(api.loans.request, { toolId, startDate: day(2), endDate: day(4) })).rejects.toThrow(/lent out/);
    await owner.mutation(api.loans.markReturned, { loanId });
    expect((await borrower.query(api.loans.myRequests, {}))[0].status).toBe("returned");
  });
});

describe("n8n integration", () => {
  test("request webhook is signed, minimal, and logs activity", async () => {
    vi.useFakeTimers();
    vi.stubEnv("N8N_REQUEST_WEBHOOK_URL", "https://n8n.example/webhook/lendloop-request");
    const calls: { headers: Record<string, string>; body: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      calls.push({ headers: init.headers as Record<string, string>, body: init.body as string });
      return new Response("{}", { status: 200 });
    }));
    const { t, owner, borrower, toolId } = await setup();
    await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(calls).toHaveLength(1);
    const { headers, body } = calls[0];
    expect(headers["X-LendLoop-Signature"]).toBe(await hmac(`${headers["X-LendLoop-Timestamp"]}.${body}`));
    const payload = JSON.parse(body);
    expect(payload.event).toBe("request_created");
    expect(payload.recipient).toEqual({ name: "Olivia", email: "owner@example.com" });
    expect(headers["Idempotency-Key"]).toBe(payload.eventId);
    const incoming = await owner.query(api.loans.incomingRequests, {});
    expect(JSON.stringify(incoming)).toContain("request_notified");
  });

  test("webhook failures retry, then record notify_failed", async () => {
    vi.useFakeTimers();
    vi.stubEnv("N8N_REQUEST_WEBHOOK_URL", "https://n8n.example/webhook/lendloop-request");
    const fetchMock = vi.fn(async () => new Response("down", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const { t, owner, borrower, toolId } = await setup();
    await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(JSON.stringify(await owner.query(api.loans.incomingRequests, {}))).toContain("notify_failed");
  });

  test("overdue endpoint rejects bad signatures and write-back is idempotent", async () => {
    const { t, owner, borrower, toolId } = await setup();
    const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    await owner.mutation(api.loans.respond, { loanId, decision: "approve" });
    // Make it overdue
    await t.run(async (ctx) => { await ctx.db.patch(loanId, { startDate: day(-5), endDate: day(-1) }); });

    const bad = await t.fetch("/n8n/overdue", { method: "GET", headers: { "X-LendLoop-Timestamp": String(Date.now()), "X-LendLoop-Signature": "00" } });
    expect(bad.status).toBe(401);

    const res = await t.fetch("/n8n/overdue", { method: "GET", headers: await signed("") });
    expect(res.status).toBe(200);
    const { loans } = await res.json();
    expect(loans).toHaveLength(1);
    expect(loans[0].borrower.name).toBe("Ben");

    const body = JSON.stringify({ loanId: loans[0].loanId, reminderKey: loans[0].reminderKey, status: "sent" });
    const first = await t.fetch("/n8n/reminders", { method: "POST", headers: await signed(body), body });
    expect(await first.json()).toEqual({ ok: true, duplicate: false });
    const again = await t.fetch("/n8n/reminders", { method: "POST", headers: await signed(body), body });
    expect(await again.json()).toEqual({ ok: true, duplicate: true });

    const tampered = await t.fetch("/n8n/reminders", { method: "POST", headers: await signed(body), body: body.replace("sent", "failed") });
    expect(tampered.status).toBe(401);

    const after = await t.fetch("/n8n/overdue", { method: "GET", headers: await signed("") });
    expect((await after.json()).loans).toHaveLength(0);
    const reminders = await t.run((ctx) => ctx.db.query("reminders").collect());
    expect(reminders).toHaveLength(1);
  });

  test("old timestamps are rejected", async () => {
    const { t } = await setup();
    const ts = String(Date.now() - 10 * 60 * 1000);
    const res = await t.fetch("/n8n/overdue", { method: "GET", headers: { "X-LendLoop-Timestamp": ts, "X-LendLoop-Signature": await hmac(`${ts}.`) } });
    expect(res.status).toBe(401);
  });
});
