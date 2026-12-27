import { Repeat } from "lucide-react";
import DashboardCard from "@/components/dashboard/DashboardCard";
import { formatWon } from "@/lib/format-money";
import { SUBSCRIPTION_CATEGORY_ICONS } from "@/lib/subscription-constants";

type Props = {
  items: { id: string; name: string; amount: number; category: string; daysLeft: number }[];
  className?: string;
};

const when = (days: number) => (days === 0 ? "오늘" : days === 1 ? "내일" : `${days}일 뒤`);

export default function UpcomingSubscriptions({ items, className }: Props) {
  return (
    <DashboardCard href="/subscription" className={className}>
      <p className="t5 font-bold text-foreground">곧 나갈 구독</p>
      <ul className="mt-3 flex flex-col gap-3 md:grow">
        {items.map((s) => {
          const Icon = SUBSCRIPTION_CATEGORY_ICONS[s.category] ?? Repeat;
          return (
            <li key={s.id} className="flex items-center gap-3 md:mt-auto">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-divider">
                <Icon className="h-5 w-5 text-fg-tertiary" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="t6 block truncate font-semibold text-foreground">{s.name}</span>
                <span className="t7 numeric block text-fg-tertiary">{when(s.daysLeft)}</span>
              </span>
              <span className="t6 numeric shrink-0 font-bold text-foreground">{formatWon(s.amount)}</span>
            </li>
          );
        })}
      </ul>
    </DashboardCard>
  );
}
