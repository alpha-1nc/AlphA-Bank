import DashboardCard from "@/components/dashboard/DashboardCard";
import { formatWon } from "@/lib/format-money";

type Props = {
  payday: { month: number; day: number; weekday: string; daysUntil: number };
  netPay: number;
  /** 입금 예정일 옆에 쓸 근무지 이름. 재직 중인 근무지가 하나면 null */
  workplaceLabel: string | null;
  /** 대상 근무월에 근무 기록이 없음 → 실수령 대신 "근무 기록 없음" */
  noRecords: boolean;
  /** 월급제면 계좌 관리 */
  href?: string;
  className?: string;
};

export default function PaydayHero({ payday, netPay, workplaceLabel, noRecords, href, className }: Props) {
  return (
    <DashboardCard href={href} className={className}>
      <p className="t7 text-fg-tertiary">
        {payday.month}월 {payday.day}일 {payday.weekday} 입금 예정
        {workplaceLabel && ` · ${workplaceLabel}`}
      </p>
      <p className="t3 mt-1 font-bold text-foreground">
        {payday.daysUntil === 0 ? (
          <>
            오늘 <span className="text-primary">월급날</span>이에요
          </>
        ) : (
          <>
            월급까지 <span className="numeric text-primary">{payday.daysUntil}일</span> 남았어요
          </>
        )}
      </p>
      <div className="mt-3 flex items-center justify-between gap-3 md:mt-auto md:pt-3">
        <span className="t6 font-medium text-fg-secondary">예상 실수령</span>
        {noRecords ? (
          <span className="t6 text-fg-tertiary">근무 기록 없음</span>
        ) : (
          <span className="t4 numeric font-bold text-foreground">{formatWon(netPay)}</span>
        )}
      </div>
    </DashboardCard>
  );
}
