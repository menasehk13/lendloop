import { ConvexError } from "convex/values";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function assertIsoDate(value: string, label: string) {
  if (!ISO.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw new ConvexError(`${label} must be a date in YYYY-MM-DD format.`);
  }
}

export function todayUtc(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** Inclusive date ranges overlap. ISO strings compare correctly as text. */
export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return aStart <= bEnd && bStart <= aEnd;
}
