import DashboardCard from "@/components/dashboard/DashboardCard";
import { ProgressBar } from "@/components/ui";

type Props = {
  goals: {
    id: string;
    title: string;
    currentAmount: number;
    targetAmount: number;
    /** 달성 예상 예산 월 "YYYY-MM" */
    etaMonth: string | null;
  }[];
  className?: string;
};

export default function GoalsCard({ goals, className }: Props) {
  return (
    <DashboardCard href="/bucket" className={className}>
      <p className="t5 font-bold text-foreground">목표</p>
      <ul className="mt-3 flex flex-col gap-4 md:grow">
        {goals.map((g) => {
          const progress = Math.min(100, (g.currentAmount / g.targetAmount) * 100);
          return (
            <li key={g.id} className="md:mt-auto">
              <div className="flex items-baseline justify-between gap-3">
                <span className="t6 min-w-0 truncate font-semibold text-foreground">{g.title}</span>
                <span className="t7 numeric shrink-0 font-semibold text-foreground">{progress.toFixed(0)}%</span>
              </div>
              <ProgressBar className="mt-2" progress={progress / 100} size="normal" />
              {g.etaMonth && (
                <p className="st12 numeric mt-1 text-fg-tertiary">
                  {g.etaMonth.slice(0, 4)}년 {Number(g.etaMonth.slice(5))}월 달성 예상
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </DashboardCard>
  );
}
