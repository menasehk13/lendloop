"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { CATEGORY_OPTIONS, CONDITION_OPTIONS, categoryLabel, type Category, type Condition } from "./labels";
import { useRun } from "./useRun";

type Fields = { name: string; category: Category; condition: Condition; description: string };
const EMPTY: Fields = { name: "", category: "power_tools", condition: "good", description: "" };

function ToolForm({ initial, onSubmit, submitLabel, onCancel }: {
  initial: Fields;
  onSubmit: (f: Fields) => Promise<unknown>;
  submitLabel: string;
  onCancel?: () => void;
}) {
  const [f, setF] = useState<Fields>(initial);
  const { pending, error, run } = useRun();
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(() => onSubmit(f));
        if (ok !== undefined && !onCancel) setF(EMPTY);
        if (ok !== undefined && onCancel) onCancel();
      }}
    >
      <input placeholder="Name, e.g. Cordless drill" value={f.name} maxLength={80} required
        onChange={(e) => setF({ ...f, name: e.target.value })} />
      <div className="row">
        <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as Category })}>
          {CATEGORY_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value as Condition })}>
          {CONDITION_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <textarea placeholder="Short description" value={f.description} maxLength={500} required rows={3}
        onChange={(e) => setF({ ...f, description: e.target.value })} />
      <div className="row">
        <button className="primary" disabled={pending}>{submitLabel}</button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
        {error && <span className="error">{error}</span>}
      </div>
    </form>
  );
}

function ListingRow({ tool }: { tool: Doc<"tools"> & { available: boolean } }) {
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState(false);
  const { pending, error, run } = useRun();

  if (editing) {
    return (
      <ToolForm
        initial={{ name: tool.name, category: tool.category, condition: tool.condition, description: tool.description }}
        submitLabel="Save"
        onCancel={() => setEditing(false)}
        onSubmit={(f) => update({ toolId: tool._id as Id<"tools">, ...f }).then(() => true)}
      />
    );
  }
  return (
    <li className="card">
      <strong>{tool.name}</strong>
      <div className="row">
        <span className="pill">{categoryLabel(tool.category)}</span>
        <span className={tool.available ? "pill" : "pill warn"}>{tool.available ? "available" : "on loan"}</span>
      </div>
      <span>{tool.description}</span>
      <div className="row">
        <button onClick={() => setEditing(true)}>Edit</button>
        <button className="danger" disabled={pending}
          onClick={() => run(() => remove({ toolId: tool._id }))}>Delete</button>
      </div>
      {error && <span className="error">{error}</span>}
    </li>
  );
}

export default function MyListings() {
  const tools = useQuery(api.tools.myListings);
  const create = useMutation(api.tools.create);
  return (
    <section>
      <h3>List a tool</h3>
      <ToolForm initial={EMPTY} submitLabel="Add listing" onSubmit={(f) => create(f)} />
      <h3>Your listings</h3>
      {tools === undefined ? (
        <p className="muted">Loading…</p>
      ) : tools.length === 0 ? (
        <p className="muted">You haven&apos;t listed anything yet.</p>
      ) : (
        <ul className="grid">{tools.map((t) => <ListingRow key={t._id} tool={t} />)}</ul>
      )}
    </section>
  );
}
