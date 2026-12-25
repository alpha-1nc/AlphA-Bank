/** 퇴사한 근무지의 마지막 급여일 계산. 화면·알림·자동 입력이 함께 쓴다 */
import { formatKstDateKey, getKstCalendarYearMonth } from "@/lib/kst-date-key";
import { getNextPayday, resolvePayday } from "@/lib/payday";
import { addMonths } from "@/lib/work-pay-schedule";
import { isMonthlyWorkplace } from "@/lib/workplace-type";

export interface PaydaySource {
  type?: string | null;
  isActive: boolean;
  paydayOfMonth: number;
  resignDate?: string | null;
}

/**
 * 마지막 급여일(KST 날짜 키, 주말·공휴일 보정 후). 퇴사일이 없으면 null.
 * - 시급: 퇴사한 달의 다음 달 월급일
 * - 월급: 퇴사일 당일 또는 그 뒤 처음 오는 월급일
 */
export function getLastPaydayKey(w: Omit<PaydaySource, "isActive">): string | null {
  if (!w.resignDate) return null;
  const [y, m] = w.resignDate.split("-").map(Number);
  const payKey = (delta: number) => {
    const t = addMonths(y, m, delta);
    return formatKstDateKey(resolvePayday(t.year, t.month, w.paydayOfMonth));
  };
  if (!isMonthlyWorkplace(w)) return payKey(1);
  const thisMonth = payKey(0);
  return thisMonth >= w.resignDate ? thisMonth : payKey(1);
}

/** 월급날 카운트다운을 보여줄 근무지인지. 퇴사일 없이 비활성인 예전 데이터는 제외 */
export function isPaydayTracked(w: PaydaySource, now: Date = new Date()): boolean {
  if (w.isActive) return true;
  const last = getLastPaydayKey(w);
  if (!last) return false;
  // getNextPayday 는 이번 달·다음 달만 보므로, 지난 마지막 급여는 여기서 먼저 거른다
  const { year, month } = getKstCalendarYearMonth(now);
  if (last < `${year}-${String(month).padStart(2, "0")}-01`) return false;
  return formatKstDateKey(getNextPayday(w.paydayOfMonth, now).date) <= last;
}
