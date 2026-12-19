"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CATEGORY_OPTIONS, categoryLabel, type Category } from "./labels";
import { useRun } from "./useRun";

function RequestForm({ toolId, onDone }: { toolId: Id<"tools">; onDone: () => void }) {
  const request = useMutation(api.loans.request);
  const today = new Date().toISOString().slice(0, 10);
  const [startDate, setStart] = useState(today);
  const [endDate, setEnd] = useState(today);
  const { pending, error, run } = useRun();

  return (
    <form
      className="row"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(() => request({ toolId, startDate, endDate }));
        if (ok) onDone();
      }}
    >
      <input type="date" value={startDate} min={today} onChange={(e) => setStart(e.target.value)} required />
      <input type="date" value={endDate} min={startDate} onChange={(e) => setEnd(e.target.value)} required />
      <button className="primary" disabled={pending}>Send request</button>
      {error && <span className="error">{error}</span>}
    </form>
  );
}

export default function Browse() {
  const [category, setCategory] = useState<Category | "">("");
  const [openFor, setOpenFor] = useState<Id<"tools"> | null>(null);
  const [sent, setSent] = useState<Id<"tools"> | null>(null);
  const tools = useQuery(api.tools.listAll, category ? { category } : {});

  return (
    <section>
      <div className="row" style={{ marginBottom: 12 }}>
        <label htmlFor="cat">Category</label>
        <select id="cat" value={category} onChange={(e) => setCategory(e.target.value as Category | "")}>
          <option value="">All</option>
          {CATEGORY_OPTIONS.map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </select>
      </div>
      {tools === undefined ? (
        <p className="muted">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="muted">No tools here yet.</p>
      ) : (
        <ul className="grid">
          {tools.map((t) => (
            <li key={t._id} className="card">
              <strong>{t.name}</strong>
              <div className="row">
                <span className="pill">{categoryLabel(t.category)}</span>
                <span className={t.available ? "pill" : "pill warn"}>{t.available ? "available" : "on loan"}</span>
                {t.ownerTrusted && <span className="pill">trusted lender</span>}
              </div>
              <span className="small muted">Condition: {t.condition}</span>
              <span>{t.description}</span>
              {t.isMine ? (
                <span className="small muted">Your listing</span>
              ) : sent === t._id ? (
                <span className="small">Request sent. You&apos;ll see it under My requests.</span>
              ) : openFor === t._id ? (
                <RequestForm
                  toolId={t._id}
                  onDone={() => {
                    setOpenFor(null);
                    setSent(t._id);
                  }}
                />
              ) : (
                <button onClick={() => setOpenFor(t._id)}>Request to borrow</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
