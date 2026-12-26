import { isMonthlyWorkplace } from "@/lib/workplace-type";

/**
 * 대시보드 월급 카드에 올릴 근무지.
 * 퇴사한 시급 근무지의 마지막 월급에 계산된 금액이 없으면, 재직 중인 근무지가 있는 한 뺀다.
 */
export function paydayCardWorkplaces<T extends { type: string; isActive: boolean; netPay: number }>(list: T[]): T[] {
  if (!list.some((w) => w.isActive)) return list;
  return list.filter((w) => w.isActive || isMonthlyWorkplace(w) || w.netPay > 0);
}
