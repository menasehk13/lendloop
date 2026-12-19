import { activityText } from "./labels";

export default function Activity({ items }: { items: { kind: string; at: number }[] }) {
  if (items.length === 0) return null;
  return (
    <div className="small muted">
      {items.map((a, i) => (
        <div key={i}>{activityText(a.kind, a.at)}</div>
      ))}
    </div>
  );
}
