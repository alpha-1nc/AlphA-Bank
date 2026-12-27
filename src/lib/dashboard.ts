/** 대시보드 카드에 올릴 내용 고르기 */
import { getKstNow } from "@/lib/kst-now";
import { daysUntilBilling } from "@/lib/subscription-billing";

/** 집행 체크를 안 한 지출·저축. 없으면 null */
export function pendingSummary(items: { type: string; amount: number; isCompleted: boolean }[]) {
  const pending = items.filter((i) => !i.isCompleted && (i.type === "EXPENSE" || i.type === "SAVING"));
  if (pending.length === 0) return null;
  return { count: pending.length, amount: pending.reduce((sum, i) => sum + i.amount, 0) };
}

/** 오늘(KST)부터 7일 뒤까지 결제되는 이용 중인 구독. 가까운 날짜순, 같은 날은 이름순 */
export function upcomingSubscriptions<T extends { name: string; billingDay: number; isActive: boolean }>(
  subscriptions: T[],
  now: Date = new Date()
): (T & { daysLeft: number })[] {
  const { year, month, day } = getKstNow(now);
  const today = new Date(year, month - 1, day);
  return subscriptions
    .filter((s) => s.isActive)
    .map((s) => ({ ...s, daysLeft: daysUntilBilling(s.billingDay, today) }))
    .filter((s) => s.daysLeft <= 7)
    .sort((a, b) => a.daysLeft - b.daysLeft || a.name.localeCompare(b.name, "ko"));
}

/** 아직 달성하지 않은 목표 금액이 있는 머니버킷 */
export function openGoals<T extends { targetAmount: number; isAchieved: boolean; isCompleted: boolean }>(buckets: T[]): T[] {
  return buckets.filter((b) => b.targetAmount > 0 && !b.isAchieved && !b.isCompleted);
}

/** 매달 반복 저축이 연결된 목표(달성 예상이 있는 목표)를 먼저, 그 안에서는 받은 순서대로 3개 */
export function pickGoals<T extends { id: string }>(goals: T[], plans: ReadonlyMap<string, unknown>): T[] {
  return [...goals].sort((a, b) => Number(plans.has(b.id)) - Number(plans.has(a.id))).slice(0, 3);
}
