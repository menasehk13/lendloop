"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import StatusPill from "./StatusPill";
import Activity from "./Activity";
import { useRun } from "./useRun";

export default function MyRequests() {
  const loans = useQuery(api.loans.myRequests);
  const cancel = useMutation(api.loans.cancel);
  const { pending, error, run } = useRun();

  if (loans === undefined) return <p className="muted">Loading…</p>;
  if (loans.length === 0) return <p className="muted">You haven&apos;t asked to borrow anything yet.</p>;
  return (
    <section>
      {error && <p className="error">{error}</p>}
      <table>
        <thead><tr><th>Tool</th><th>Lender</th><th>Dates</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {loans.map((l) => (
            <tr key={l._id}>
              <td>{l.toolName}<Activity items={l.activity} /></td>
              <td>{l.otherParty}</td>
              <td>{l.startDate} → {l.endDate}</td>
              <td><StatusPill status={l.status} overdue={l.overdue} /></td>
              <td>
                {l.status === "pending" && (
                  <button disabled={pending} onClick={() => run(() => cancel({ loanId: l._id }))}>Cancel</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
