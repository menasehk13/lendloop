"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { categoryLabel } from "./labels";
import StatusPill from "./StatusPill";
import Activity from "./Activity";
import { useRun } from "./useRun";

export default function AdminPanel() {
  const tools = useQuery(api.tools.listAll, {});
  const loans = useQuery(api.loans.adminListLoans);
  const remove = useMutation(api.tools.remove);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { pending, error, run } = useRun();

  return (
    <section>
      {error && <p className="error">{error}</p>}
      <h3>All listings</h3>
      {tools === undefined ? <p className="muted">Loading…</p> : (
        <table>
          <thead><tr><th>Tool</th><th>Category</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {tools.map((t) => (
              <tr key={t._id}>
                <td>{t.name}</td>
                <td>{categoryLabel(t.category)}</td>
                <td>{t.available ? "available" : "on loan"}</td>
                <td><button className="danger" disabled={pending}
                  onClick={() => run(() => remove({ toolId: t._id }))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3>All loans</h3>
      {loans === undefined ? <p className="muted">Loading…</p> : (
        <table>
          <thead><tr><th>Tool</th><th>Lender</th><th>Borrower</th><th>Dates</th><th>Status</th></tr></thead>
          <tbody>
            {loans.map((l) => (
              <tr key={l._id}>
                <td>{l.toolName}<Activity items={l.activity} /></td>
                <td>
                  {l.lender}{" "}
                  <button className="small" disabled={pending}
                    onClick={() => run(() => setTrusted({ userId: l.ownerId, trusted: !l.lenderTrusted }))}>
                    {l.lenderTrusted ? "Remove Trusted Lender" : "Mark Trusted Lender"}
                  </button>
                </td>
                <td>{l.borrower}</td>
                <td>{l.startDate} → {l.endDate}</td>
                <td><StatusPill status={l.status} overdue={l.overdue} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
