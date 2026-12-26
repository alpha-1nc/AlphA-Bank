import { formatKstDateKey } from "@/lib/kst-date-key";

/**
 * 예산 월(YYYY-MM)의 기간과 현재 예산 월 계산. 예산·대시보드·설정·알림이 모두 이 파일만 쓴다.
 *
 * - M월의 기준일: 적용 시작 월이 M 이하인 이력 중 가장 최근 것, 없으면 기본 기준일
 * - 기준일 1~15면 M월분은 M월에, 16 이상이면 전달에 시작한다. 그 달에 기준일이 없으면 말일
 * - M월분의 종료일 = (M+1월분 시작일 - 1일)
 */
export interface BudgetRule {
  /** SystemSettings.budgetStartDate */
  defaultStartDay: number;
  history: { effectiveMonth: string; startDay: number }[];
}

/** 주소 등에서 받은 값이 화면에서 고를 수 있는 범위(2000~2100)의 "YYYY-MM" 인지 */
export function isValidMonth(month: string): boolean {
  return /^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(month);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function getBudgetStartDay(month: string, rule: BudgetRule): number {
  let applied: BudgetRule["history"][number] | null = null;
  for (const h of rule.history) {
    if (h.effectiveMonth <= month && (!applied || h.effectiveMonth > applied.effectiveMonth)) applied = h;
  }
  return (applied ? applied.startDay : rule.defaultStartDay) || 1;
}

function periodStart(month: string, rule: BudgetRule): Date {
  const [y, m] = month.split("-").map(Number);
  const startDay = getBudgetStartDay(month, rule);
  const monthIndex = startDay <= 15 ? m - 1 : m - 2;
  const lastDay = new Date(y, monthIndex + 1, 0).getDate();
  return new Date(y, monthIndex, Math.min(startDay, lastDay));
}

/** 예산 월의 [시작, 끝] (로컬 달력 Date) */
export function getBudgetPeriodRange(month: string, rule: BudgetRule): { start: Date; end: Date } {
  const start = periodStart(month, rule);
  const next = periodStart(shiftMonth(month, 1), rule);
  const end = new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1);
  return { start, end };
}

const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** 오늘(KST)이 포함된 기간의 예산 월 */
export function getCurrentBudgetMonth(rule: BudgetRule, now: Date = new Date()): string {
  const today = formatKstDateKey(now);
  let month = shiftMonth(today.slice(0, 7), 2);
  while (dateKey(periodStart(month, rule)) > today) month = shiftMonth(month, -1);
  return month;
}

/** "2월 예산" */
export function budgetMonthName(month: string): string {
  return `${Number(month.split("-")[1])}월 예산`;
}

/** "1.25 ~ 2.24" */
export function budgetPeriodText(month: string, rule: BudgetRule): string {
  const { start, end } = getBudgetPeriodRange(month, rule);
  const md = (d: Date) => `${d.getMonth() + 1}.${d.getDate()}`;
  return `${md(start)} ~ ${md(end)}`;
}
