export default function StatusPill({ status, overdue }: { status: string; overdue?: boolean }) {
  if (overdue) return <span className="pill bad">overdue</span>;
  const cls = status === "pending" ? "pill warn" : status === "declined" || status === "cancelled" ? "pill bad" : "pill";
  return <span className={cls}>{status}</span>;
}
