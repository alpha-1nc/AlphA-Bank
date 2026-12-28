/** 회사 콜대기 규칙. 금액·시간 기준은 이 파일에만 둔다. 날짜는 한국 달력의 "YYYY-MM-DD" */
import { getCurrentBudgetMonth, shiftMonth, type BudgetRule } from "@/lib/budget-period";
import { effectivePaydayDay } from "@/lib/work-pay-schedule";
import { accrualDate, addDays, isDateKey, isOffDay } from "@/lib/work-schedule";

export const ONCALL_RULES = {
  /** 콜대기 시작·종료 시각 */
  startTime: "18:00",
  endTime: "09:00",
  /** 야간 지원으로 세는 시간: 20시 ~ 다음 날 6시 */
  nightStartTime: "20:00",
  nightEndTime: "06:00",
  /** 한 달에 한 건이라도 콜대기가 있으면 */
  monthlyAllowance: 100_000,
  /** 한 밤의 지원 시간이 이 분 이하면 short, 넘으면 long */
  nightShortMaxMinutes: 240,
  nightShort: { amount: 50_000, leaveDays: 0.5 },
  nightLong: { amount: 100_000, leaveDays: 1 },
  /** 리프레시 정기 지급 */
  refreshDays: 3,
  refreshEveryMonths: 4,
  /** 리프레시를 쓸 수 없는 요일(5=금)과 달 */
  refreshBlockedWeekday: 5,
  refreshBlockedMonth: 12,
  /** 시작일 알림을 보내는 시(KST) */
  pushHour: 10,
} as const;

export const PAY_TIMING = { NEXT_MONTH: "NEXT_MONTH", SAME_MONTH: "SAME_MONTH" } as const;
export type PayTiming = (typeof PAY_TIMING)[keyof typeof PAY_TIMING];
export const PAY_TIMING_LABEL: Record<PayTiming, string> = {
  NEXT_MONTH: "다음 달 월급날",
  SAME_MONTH: "같은 달 월급날",
};
export const payTimingOf = (raw: string | null | undefined): PayTiming =>
  raw === PAY_TIMING.SAME_MONTH ? PAY_TIMING.SAME_MONTH : PAY_TIMING.NEXT_MONTH;

export const allowanceTitle = (workplaceName: string) => `${workplaceName} 수당`;

const WEEKDAY_LABEL = ["일", "월", "화", "수", "목", "금", "토"];
const weekdayOf = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();

type Range = { startDate: string; endDate: string };

/** 고른 날의 콜대기 기간. 금·토·일은 그 주 금~일 주말대기 한 건 */
export function onCallDates(picked: string): Range {
  const back = { 5: 0, 6: 1, 0: 2 }[weekdayOf(picked)];
  if (back === undefined) return { startDate: picked, endDate: picked };
  const startDate = addDays(picked, -back);
  return { startDate, endDate: addDays(startDate, 2) };
}

export const isWeekendOnCall = (s: Range) => weekdayOf(s.startDate) === 5 && s.endDate === addDays(s.startDate, 2);

const stamp = (key: string) => {
  const [, m, d] = key.split("-").map(Number);
  return `${m}월 ${d}일(${WEEKDAY_LABEL[weekdayOf(key)]})`;
};

/** "1월 8일(금) 18:00 ~ 1월 11일(월) 09:00" */
export function onCallWindowLabel(s: Range): string {
  return `${stamp(s.startDate)} ${ONCALL_RULES.startTime} ~ ${stamp(addDays(s.endDate, 1))} ${ONCALL_RULES.endTime}`;
}

export function findOnCallOverlap<T extends Range & { id: string; type: string }>(
  next: Range & { id?: string },
  list: T[]
): T | null {
  return (
    list.find(
      (s) => s.type === "ONCALL" && s.id !== next.id && s.startDate <= next.endDate && s.endDate >= next.startDate
    ) ?? null
  );
}

// ── 야간 현장 지원 ──────────────────────────────────────────

export interface Support {
  date: string;
  startTime: string;
  endTime: string;
}

export interface NightValue {
  amount: number;
  leaveDays: number;
}

export interface StoredNight extends NightValue {
  nightDate: string;
  amountEdited?: boolean | null;
  leaveEdited?: boolean | null;
}

const isTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

/** 날짜+시각을 분 단위 숫자로 (시간대와 무관한 달력 계산) */
const minuteOf = (date: string, time: string) => {
  const [h, m] = time.split(":").map(Number);
  return Date.parse(`${date}T00:00:00Z`) / 60_000 + h * 60 + m;
};

/** 종료 시각이 시작 이하이면 다음 날까지 */
function supportRange(s: Support): [number, number] {
  const start = minuteOf(s.date, s.startTime);
  const end = minuteOf(s.date, s.endTime);
  return [start, end > start ? end : end + 24 * 60];
}

export function validateSupport(onCall: Range, s: Support): string | null {
  if (!isDateKey(s.date) || !isTime(s.startTime) || !isTime(s.endTime)) return "날짜와 시각을 입력해 주세요.";
  if (s.startTime === s.endTime) return "시작 시각과 종료 시각이 같아요.";
  const [a, b] = supportRange(s);
  const from = minuteOf(onCall.startDate, ONCALL_RULES.startTime);
  const to = minuteOf(addDays(onCall.endDate, 1), ONCALL_RULES.endTime);
  return a < from || b > to ? "콜대기 시간 안에서 입력해 주세요." : null;
}

const nightWindow = (night: string): [number, number] => [
  minuteOf(night, ONCALL_RULES.nightStartTime),
  minuteOf(addDays(night, 1), ONCALL_RULES.nightEndTime),
];

/** 한 밤에 지원한 시간(분). 겹쳐 적은 시간은 한 번만 센다 */
export function nightMinutes(night: string, supports: Support[]): number {
  const [from, to] = nightWindow(night);
  const parts = supports
    .map(supportRange)
    .map(([a, b]) => [Math.max(a, from), Math.min(b, to)])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  let total = 0;
  let covered = from;
  for (const [a, b] of parts) {
    total += Math.max(0, b - Math.max(a, covered));
    covered = Math.max(covered, b);
  }
  return total;
}

/** 지원 한 건이 걸친 밤들 (밤이 시작된 날짜) */
export function nightsOf(s: Support): string[] {
  return [-1, 0, 1].map((d) => addDays(s.date, d)).filter((n) => nightMinutes(n, [s]) > 0);
}

/** 자동 계산한 보상. 겹친 시간이 없으면 null. 휴가는 밤이 끝나는 날이 출근일일 때만 */
export function nightReward(night: string, minutes: number): NightValue | null {
  if (minutes <= 0) return null;
  const tier = minutes <= ONCALL_RULES.nightShortMaxMinutes ? ONCALL_RULES.nightShort : ONCALL_RULES.nightLong;
  return { amount: tier.amount, leaveDays: isOffDay(addDays(night, 1)) ? 0 : tier.leaveDays };
}

/**
 * 지원 기록으로 그 밤에 저장할 보상. 직접 고친 값은 유지한다.
 * 지원 시간이 없으면 null (고친 값이 있어도 보상을 없앤다).
 */
export function resolveNight(
  night: string,
  supports: Support[],
  stored?: StoredNight | null,
  overrides?: Partial<NightValue>
): (Required<Omit<StoredNight, "amountEdited" | "leaveEdited">> & { amountEdited: boolean; leaveEdited: boolean }) | null {
  const auto = nightReward(night, nightMinutes(night, supports));
  if (!auto) return null;
  const amountEdited = overrides?.amount !== undefined || !!stored?.amountEdited;
  const leaveEdited = overrides?.leaveDays !== undefined || !!stored?.leaveEdited;
  return {
    nightDate: night,
    amount: overrides?.amount ?? (stored?.amountEdited ? stored.amount : auto.amount),
    leaveDays: overrides?.leaveDays ?? (stored?.leaveEdited ? stored.leaveDays : auto.leaveDays),
    amountEdited,
    leaveEdited,
  };
}

// ── 입사일 전 콜대기 ─────────────────────────────────────

/** 입사일 전에 시작한 콜대기. 기록은 두고 수당·보상·리프레시 계산에서만 뺀다. 입사일이 없으면 false */
export const isBeforeHire = (startDate: string, hireDate: string | null | undefined) =>
  !!hireDate && startDate < hireDate;

/** 입사일 전에 시작한 콜대기의 밤을 뺀 보상 */
export function countedNights<T extends { nightDate: string }>(
  nights: T[],
  schedules: (Range & { type: string })[],
  hireDate: string | null | undefined
): T[] {
  const excluded = schedules.filter((s) => s.type === "ONCALL" && isBeforeHire(s.startDate, hireDate));
  return nights.filter((n) => !excluded.some((s) => s.startDate <= n.nightDate && n.nightDate <= s.endDate));
}

// ── 수당 ────────────────────────────────────────────────

/** 근무 월 수당: 그 달에 시작한 콜대기가 있으면 월 수당 한 번 + 그 달에 시작한 밤의 지원 금액 */
export function monthAllowance(
  workMonth: string,
  schedules: (Range & { type: string })[],
  nights: { nightDate: string; amount: number }[],
  hireDate?: string | null
): number {
  const onCall = schedules.some(
    (s) => s.type === "ONCALL" && s.startDate.startsWith(workMonth) && !isBeforeHire(s.startDate, hireDate)
  );
  return (
    (onCall ? ONCALL_RULES.monthlyAllowance : 0) +
    countedNights(nights, schedules, hireDate)
      .filter((n) => n.nightDate.startsWith(workMonth))
      .reduce((sum, n) => sum + n.amount, 0)
  );
}

/** 근무 월 수당이 들어갈 예산 월. 월급과 같이 보정 전 월급일이 속한 기간 */
export function allowanceBudgetMonth(
  workMonth: string,
  paydayOfMonth: number,
  timing: string | null | undefined,
  rule: BudgetRule
): string {
  const payMonth = payTimingOf(timing) === PAY_TIMING.SAME_MONTH ? workMonth : shiftMonth(workMonth, 1);
  const [y, m] = payMonth.split("-").map(Number);
  const day = String(effectivePaydayDay(y, m, paydayOfMonth)).padStart(2, "0");
  return getCurrentBudgetMonth(rule, new Date(`${payMonth}-${day}T12:00:00+09:00`));
}

// ── 리프레시 휴가 ────────────────────────────────────────

/** 첫 콜대기가 시작된 달부터 4개월을 채운 다음 달 1일 */
export function autoRefreshFirstDate(
  schedules: { type: string; startDate: string }[],
  hireDate?: string | null
): string | null {
  const first = schedules
    .filter((s) => s.type === "ONCALL" && !isBeforeHire(s.startDate, hireDate))
    .map((s) => s.startDate)
    .sort()[0];
  return first ? `${shiftMonth(first.slice(0, 7), ONCALL_RULES.refreshEveryMonths)}-01` : null;
}

/** 오늘까지 돌아온 지급 회차 (0 = 첫 지급). 퇴사일 뒤에는 주지 않는다 */
export function dueRefreshGrants(
  first: string,
  today: string,
  resignDate?: string | null
): { seq: number; date: string }[] {
  const out: { seq: number; date: string }[] = [];
  for (let seq = 0; seq < 120; seq++) {
    const date = accrualDate(first, seq * ONCALL_RULES.refreshEveryMonths);
    if (date > today || (resignDate && date > resignDate)) break;
    out.push({ seq, date });
  }
  return out;
}

export function refreshRestriction(startDate: string, endDate: string): string | null {
  for (let k = startDate; k <= endDate; k = addDays(k, 1)) {
    if (Number(k.slice(5, 7)) === ONCALL_RULES.refreshBlockedMonth) return "리프레시 휴가는 12월에는 쓸 수 없어요.";
    if (weekdayOf(k) === ONCALL_RULES.refreshBlockedWeekday) return "리프레시 휴가는 금요일에는 쓸 수 없어요.";
  }
  return null;
}

// ── 알림 ────────────────────────────────────────────────

export function onCallPushBody(s: Range): string {
  return isWeekendOnCall(s)
    ? "오늘부터 월요일 9시까지 주말대기예요. 18시까지 집에 도착하세요"
    : "오늘 콜대기예요. 18시까지 집에 도착하세요";
}
