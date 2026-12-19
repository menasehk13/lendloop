"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import StatusPill from "./StatusPill";
import Activity from "./Activity";
import { useRun } from "./useRun";

export default function IncomingRequests() {
  const loans = useQuery(api.loans.incomingRequests);
  const respond = useMutation(api.loans.respond);
  const markReturned = useMutation(api.loans.markReturned);
  const { pending, error, run } = useRun();

  if (loans === undefined) return <p className="muted">Loading…</p>;
  if (loans.length === 0) return <p className="muted">No requests for your tools yet.</p>;
  return (
    <section>
      {error && <p className="error">{error}</p>}
      <table>
        <thead><tr><th>Tool</th><th>Borrower</th><th>Dates</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {loans.map((l) => (
            <tr key={l._id}>
              <td>{l.toolName}<Activity items={l.activity} /></td>
              <td>{l.otherParty}</td>
              <td>{l.startDate} → {l.endDate}</td>
              <td><StatusPill status={l.status} overdue={l.overdue} /></td>
              <td className="row">
                {l.status === "pending" && (
                  <>
                    <button className="primary" disabled={pending}
                      onClick={() => run(() => respond({ loanId: l._id, decision: "approve" }))}>Approve</button>
                    <button disabled={pending}
                      onClick={() => run(() => respond({ loanId: l._id, decision: "decline" }))}>Decline</button>
                  </>
                )}
                {l.status === "approved" && (
                  <button disabled={pending} onClick={() => run(() => markReturned({ loanId: l._id }))}>
                    Mark returned
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
