/** 월급제 근무의 일정·휴가 계산. 날짜는 "YYYY-MM-DD" 문자열. 화면·서버 액션이 함께 쓴다 */
import { isHoliday } from "@/lib/holidays-kr";

export const SCHEDULE_TYPE = {
  ANNUAL: "ANNUAL",
  HALF: "HALF",
  REFRESH: "REFRESH",
  ONCALL: "ONCALL",
} as const;
export type ScheduleType = (typeof SCHEDULE_TYPE)[keyof typeof SCHEDULE_TYPE];

export const SCHEDULE_LABEL: Record<ScheduleType, string> = {
  ANNUAL: "연차",
  HALF: "반차",
  REFRESH: "리프레시",
  ONCALL: "콜대기",
};

export type LeaveKind = "ANNUAL" | "REFRESH";

export const LEAVE_LABEL: Record<LeaveKind, string> = {
  ANNUAL: "연차",
  REFRESH: "리프레시 휴가",
};

export type ScheduleItem = {
  id: string;
  type: string;
  startDate: string;
  endDate: string;
  /** 리프레시 반일 */
  isHalf?: boolean | null;
};

export type LeaveGrantItem = {
  id: string;
  kind: string;
  days: number;
  grantedDate: string;
  /** null = 직접 추가, PERIODIC = 정기 지급, NIGHT = 야간 지원 */
  source?: string | null;
};

const MAX_AUTO_ANNUAL = 11;
/** 한 일정의 최대 길이(일) */
const MAX_RANGE_DAYS = 366;

const pad = (n: number) => String(n).padStart(2, "0");
const toUtc = (key: string) => new Date(`${key}T00:00:00Z`);
const fromUtc = (d: Date) => d.toISOString().slice(0, 10);

export function isDateKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const d = toUtc(key);
  return !Number.isNaN(d.getTime()) && fromUtc(d) === key;
}

export function addDays(key: string, delta: number): string {
  const d = toUtc(key);
  d.setUTCDate(d.getUTCDate() + delta);
  return fromUtc(d);
}

export function isWeekend(key: string): boolean {
  const day = toUtc(key).getUTCDay();
  return day === 0 || day === 6;
}

export function isOffDay(key: string): boolean {
  return isWeekend(key) || isHoliday(new Date(`${key}T12:00:00+09:00`));
}

/**
 * 입사 n개월을 채워 연차가 생기는 날. 보통 n개월 뒤 같은 날이고,
 * 그 달에 같은 날이 없으면(말일 입사) 그 달 말일까지 채워야 하므로 다음 달 1일.
 */
export function accrualDate(hireDate: string, n: number): string {
  const [y, m, d] = hireDate.split("-").map(Number);
  const total = m - 1 + n;
  const year = y + Math.floor(total / 12);
  const month = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (d <= lastDay) return `${year}-${pad(month)}-${pad(d)}`;
  return fromUtc(new Date(Date.UTC(year, month, 1)));
}

/** 오늘까지 자동으로 생긴 연차. 입사 1년 전까지만, 최대 11일 */
export function autoAnnualDays(hireDate: string | null | undefined, today: string): number {
  if (!hireDate || !isDateKey(hireDate)) return 0;
  let count = 0;
  while (count < MAX_AUTO_ANNUAL && accrualDate(hireDate, count + 1) <= today) count++;
  return count;
}

/** 시작일~종료일의 모든 날짜 */
export function datesInRange(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  for (let k = startDate; k <= endDate && out.length < MAX_RANGE_DAYS; k = addDays(k, 1)) out.push(k);
  return out;
}

/** 일정 하나가 쓰는 휴가 일수. 콜대기는 차감하지 않는다 */
export function usedDays(s: Omit<ScheduleItem, "id">): number {
  if (s.type === SCHEDULE_TYPE.ONCALL) return 0;
  if (s.type === SCHEDULE_TYPE.HALF) return 0.5;
  if (s.type === SCHEDULE_TYPE.REFRESH && s.isHalf) return isOffDay(s.startDate) ? 0 : 0.5;
  return datesInRange(s.startDate, s.endDate).filter((k) => !isOffDay(k)).length;
}

export type LeaveBalance = {
  auto: number;
  added: number;
  granted: number;
  used: number;
  remaining: number;
};

/** 미래에 등록한 휴가도 사용한 것으로 뺀다. 반차는 연차에서 차감 */
export function leaveBalance(
  kind: LeaveKind,
  input: {
    hireDate: string | null | undefined;
    today: string;
    schedules: Omit<ScheduleItem, "id">[];
    grants: { kind: string; days: number }[];
  }
): LeaveBalance {
  const auto = kind === "ANNUAL" ? autoAnnualDays(input.hireDate, input.today) : 0;
  const added = input.grants.filter((g) => g.kind === kind).reduce((s, g) => s + g.days, 0);
  const used = input.schedules
    .filter((s) => leaveKindOf(s.type) === kind)
    .reduce((sum, s) => sum + usedDays(s), 0);
  const granted = auto + added;
  return { auto, added, granted, used, remaining: granted - used };
}

export function leaveKindOf(type: string): LeaveKind | null {
  if (type === SCHEDULE_TYPE.ANNUAL || type === SCHEDULE_TYPE.HALF) return "ANNUAL";
  return type === SCHEDULE_TYPE.REFRESH ? "REFRESH" : null;
}

/** 휴가끼리의 겹침. 콜대기끼리의 겹침은 oncall-rules 의 findOnCallOverlap */
export function findVacationOverlap<T extends ScheduleItem>(
  next: { id?: string; type: string; startDate: string; endDate: string },
  list: T[]
): T | null {
  if (!leaveKindOf(next.type)) return null;
  return (
    list.find(
      (s) =>
        s.id !== next.id &&
        leaveKindOf(s.type) !== null &&
        s.startDate <= next.endDate &&
        s.endDate >= next.startDate
    ) ?? null
  );
}

export function validateSchedule(s: {
  type: string;
  startDate: string;
  endDate: string;
  isHalf?: boolean | null;
}): string | null {
  if (!(s.type in SCHEDULE_TYPE)) return "종류를 골라주세요.";
  if (!isDateKey(s.startDate) || !isDateKey(s.endDate)) return "날짜를 올바르게 입력해 주세요.";
  if (s.endDate < s.startDate) return "종료일은 시작일보다 빠를 수 없어요.";
  if (s.type === SCHEDULE_TYPE.HALF && s.startDate !== s.endDate) return "반차는 하루만 고를 수 있어요.";
  if (s.type === SCHEDULE_TYPE.REFRESH && s.isHalf && s.startDate !== s.endDate) {
    return "반일은 하루만 고를 수 있어요.";
  }
  if (s.endDate >= addDays(s.startDate, MAX_RANGE_DAYS)) return "일정은 1년 안으로 입력해 주세요.";
  return null;
}

/** 지금 콜대기 중이면 그 종료일, 아니면 다음 콜대기 */
export function nextOnCall(
  schedules: ScheduleItem[],
  today: string
): { active: boolean; startDate: string; endDate: string } | null {
  const list = schedules
    .filter((s) => s.type === SCHEDULE_TYPE.ONCALL && s.endDate >= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (list.length === 0) return null;
  const active = list[0].startDate <= today;
  let { startDate, endDate } = list[0];
  // 이어지거나 겹치는 콜대기는 하나로 본다
  for (const s of list.slice(1)) {
    if (s.startDate > addDays(endDate, 1)) break;
    if (s.endDate > endDate) endDate = s.endDate;
  }
  return { active, startDate, endDate };
}
