export const CATEGORY_OPTIONS = [
  ["power_tools", "Power tools"],
  ["hand_tools", "Hand tools"],
  ["garden", "Garden"],
  ["kitchen", "Kitchen"],
  ["camping", "Camping"],
  ["cleaning", "Cleaning"],
  ["other", "Other"],
] as const;

export type Category = (typeof CATEGORY_OPTIONS)[number][0];

export const CONDITION_OPTIONS = [
  ["new", "New"],
  ["good", "Good"],
  ["fair", "Fair"],
  ["worn", "Worn"],
] as const;

export type Condition = (typeof CONDITION_OPTIONS)[number][0];

export function categoryLabel(c: string) {
  return CATEGORY_OPTIONS.find(([k]) => k === c)?.[1] ?? c;
}

export function timeAgo(ms: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

const ACTIVITY_TEXT: Record<string, string> = {
  request_notified: "Notification sent",
  notify_failed: "Notification failed",
  reminder_sent: "Reminder sent",
  reminder_failed: "Reminder failed",
};

export function activityText(kind: string, at: number) {
  return `${ACTIVITY_TEXT[kind] ?? kind} ${timeAgo(at)}`;
}

export function errorMessage(err: unknown): string {
  // ConvexError carries a user-facing message in `data`
  const data = (err as { data?: unknown })?.data;
  if (typeof data === "string") return data;
  return "Something went wrong. Please try again.";
}
