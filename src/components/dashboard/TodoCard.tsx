import Link from "next/link";
import { ChevronRight } from "lucide-react";
import DashboardCard, { FOCUS_RING } from "@/components/dashboard/DashboardCard";
import { formatWon } from "@/lib/format-money";
import { cn } from "@/lib/utils";

type Props = {
  transfer: { month: string; count: number } | null;
  pending: { count: number; amount: number } | null;
  className?: string;
};

function Row({ href, label, value }: { href: string; label: string; value?: string }) {
  return (
    <Link href={href} className={cn("flex items-center gap-2 rounded-control px-3 py-3 md:mt-auto", FOCUS_RING)}>
      <span className="t6 min-w-0 flex-1 font-semibold text-foreground">{label}</span>
      {value && <span className="t6 numeric shrink-0 font-bold text-foreground">{value}</span>}
      <ChevronRight className="h-4 w-4 shrink-0 text-fg-tertiary" aria-hidden />
    </Link>
  );
}

export default function TodoCard({ transfer, pending, className }: Props) {
  return (
    <DashboardCard className={cn("px-3 pb-2", className)}>
      <p className="t5 mb-1 px-3 font-bold text-foreground">할 일</p>
      {transfer && <Row href={`/asset?month=${transfer.month}`} label={`보낼 통장 ${transfer.count}곳 남았어요`} />}
      {pending && (
        <Row href="/budget" label={`아직 집행 안 한 항목 ${pending.count}개`} value={formatWon(pending.amount)} />
      )}
    </DashboardCard>
  );
}
