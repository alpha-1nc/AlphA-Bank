import { getBudgetPeriodRange, getCurrentBudgetMonth, shiftMonth, type BudgetRule } from "@/lib/budget-period";
import { formatKstDateKey } from "@/lib/kst-date-key";
import { getNextPayday, resolvePayday, salaryPaydayKey } from "@/lib/payday";
import { getLastPaydayKey, isPaydayTracked } from "@/lib/retirement";
import { addDaysToKey, getKstNow, localDateToKey } from "@/lib/kst-now";
import { isMonthlyWorkplace } from "@/lib/workplace-type";
import { ONCALL_RULES, onCallPushBody } from "@/lib/oncall-rules";

export type NotificationType = "budget_start" | "uncompleted" | "payday_eve" | "mid_cycle" | "oncall";

export interface NotificationRuleSettings {
  notifyBudgetStart: boolean;
  notifyUncompleted: boolean;
  notifyPaydayEve: boolean;
  notifyMidCycle: boolean;
  /** null·생략이면 켜짐 */
  notifyOnCall?: boolean | null;
}

export interface RuleWorkplace {
  name: string;
  isActive: boolean;
  paydayOfMonth: number;
  type?: string | null;
  resignDate?: string | null;
}

export interface RuleInput {
  now: Date;
  settings: NotificationRuleSettings;
  budgetRule: BudgetRule;
  /** 현재 예산 월의 현금흐름 항목. 미집행 개수는 지출·저축만 센다(수입은 기간 뒤에 들어오므로 제외). */
  currentItems: Array<{ type: string; isCompleted: boolean }>;
  workplaces: RuleWorkplace[];
  /** 월급제 근무지의 콜대기 */
  onCalls?: { startDate: string; endDate: string }[];
}

export interface DueNotification {
  type: NotificationType;
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** 이번 시각에 보낼 것만. 콜대기는 오전 10시, 나머지는 설정한 알림 시각 */
export function dueAtHour(due: DueNotification[], hour: number, notifyHour: number): DueNotification[] {
  return due.filter((n) => hour === (n.type === "oncall" ? ONCALL_RULES.pushHour : notifyHour));
}

function joinNames(names: string[]): string {
  return names.length <= 2 ? names.join(", ") : `${names[0]} 외 ${names.length - 1}곳`;
}

export function getDueNotifications(input: RuleInput): DueNotification[] {
  const { now, settings, budgetRule } = input;
  const uncompletedCount = input.currentItems.filter(
    (i) => !i.isCompleted && (i.type === "EXPENSE" || i.type === "SAVING"),
  ).length;
  const today = getKstNow(now);
  const due: DueNotification[] = [];

  const month = getCurrentBudgetMonth(budgetRule, now);
  const range = getBudgetPeriodRange(month, budgetRule);
  const periodEndKey = localDateToKey(range.end);
  const nextStartKey = addDaysToKey(periodEndKey, 1);

  // 다음 예산 기간 시작 7일 전
  if (settings.notifyBudgetStart && addDaysToKey(nextStartKey, -7) === today.key) {
    due.push({
      type: "budget_start",
      title: "곧 새 예산 기간이 시작돼요",
      body: "7일 뒤부터 새 기간이에요. 미리 예산을 짜두면 편해요",
      url: "/budget",
      tag: "budget_start",
    });
  }

  // 기간 끝 하루 전 미집행 항목
  if (settings.notifyUncompleted && addDaysToKey(periodEndKey, -1) === today.key && uncompletedCount > 0) {
    due.push({
      type: "uncompleted",
      title: `아직 집행 안 한 항목이 ${uncompletedCount}개 있어요`,
      body: "이번 예산 기간이 내일 끝나요",
      url: "/budget",
      tag: "uncompleted",
    });
  }

  // 콜대기 시작일
  const onCall = input.onCalls?.find((s) => s.startDate === today.key);
  if (settings.notifyOnCall !== false && onCall) {
    due.push({ type: "oncall", title: "콜대기 알림", body: onCallPushBody(onCall), url: "/work", tag: "oncall" });
  }

  // 재직 중이거나, 퇴사했어도 마지막 급여가 남은 근무지
  const active = input.workplaces.filter((w) => isPaydayTracked(w, now));

  // 월급 전날 (보정된 실제 지급일 - 1일)
  if (settings.notifyPaydayEve && active.length > 0) {
    const paying = active.filter(
      (w) => addDaysToKey(formatKstDateKey(getNextPayday(w.paydayOfMonth, now).date), -1) === today.key,
    );
    const names = paying.map((w) => w.name);
    if (names.length > 0) {
      // 월급제가 있으면 곧 받을 월급의 예산 월 이체 화면으로, 시급만이면 근무 화면으로
      const monthly = paying.find(isMonthlyWorkplace);
      const tomorrow = addDaysToKey(today.key, 1);
      const salaryMonth =
        monthly &&
        [-1, 0, 1, 2]
          .map((d) => shiftMonth(month, d))
          .find((m) => salaryPaydayKey(m, monthly.paydayOfMonth, budgetRule) === tomorrow);
      due.push({
        type: "payday_eve",
        title: "내일 월급날이에요",
        body: `${joinNames(names)}에서 입금될 예정이에요`,
        url: monthly ? (salaryMonth ? `/asset?month=${salaryMonth}` : "/asset") : "/work",
        tag: "payday_eve",
      });
    }
  }

  // 월급 +15일 (가장 최근 보정된 지급일 기준)
  const paid = input.workplaces.filter((w) => w.isActive || w.resignDate);
  if (settings.notifyMidCycle && paid.length > 0) {
    const hit = paid.some((w) => {
      const thisMonth = formatKstDateKey(resolvePayday(today.year, today.month, w.paydayOfMonth));
      const pm = today.month === 1 ? { y: today.year - 1, m: 12 } : { y: today.year, m: today.month - 1 };
      const prevMonth = formatKstDateKey(resolvePayday(pm.y, pm.m, w.paydayOfMonth));
      const latest = thisMonth <= today.key ? thisMonth : prevMonth;
      const last = w.isActive ? null : getLastPaydayKey(w);
      if (last && latest > last) return false;
      return addDaysToKey(latest, 15) === today.key;
    });
    if (hit) {
      due.push({
        type: "mid_cycle",
        title: "월급 받은 지 15일 지났어요",
        body: "이번 기간 예산을 한 번 점검해 보세요",
        url: "/budget",
        tag: "mid_cycle",
      });
    }
  }

  return due;
}
