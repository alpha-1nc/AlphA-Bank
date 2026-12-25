import { addDays, SCHEDULE_LABEL, type ScheduleType } from "@/lib/work-schedule";

/** 종류별 색 (--tk-* 토큰) */
export const SCHEDULE_COLOR: Record<ScheduleType, string> = {
  ANNUAL: "bg-primary text-primary-foreground",
  HALF: "bg-primary/40 text-foreground",
  REFRESH: "bg-positive text-primary-foreground",
  ONCALL: "bg-[var(--tk-badge-yellow-fill)] text-[var(--tk-badge-yellow-on)]",
};

export const SCHEDULE_TYPES = Object.keys(SCHEDULE_LABEL) as ScheduleType[];

/** "2027-01-16" → "1월 16일" */
export function shortDate(key: string): string {
  const [, m, d] = key.split("-").map(Number);
  return `${m}월 ${d}일`;
}

export function rangeLabel(startDate: string, endDate: string): string {
  return startDate === endDate ? shortDate(startDate) : `${shortDate(startDate)} ~ ${shortDate(endDate)}`;
}

export function daysUntil(from: string, to: string): number {
  let n = 0;
  for (let k = from; k < to; k = addDays(k, 1)) n++;
  return n;
}

export function formatDays(n: number): string {
  return `${n}일`;
}
