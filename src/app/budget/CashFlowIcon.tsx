import { autoIconKey, CASHFLOW_ICONS, chosenIconKey } from "@/lib/cashflow-icons";

/** 예산 항목 아이콘 (SubscriptionBoard 와 동일 규격) */
export default function CashFlowIcon({ stored, title, type }: { stored: string | null; title: string; type: string }) {
  const Icon = CASHFLOW_ICONS[chosenIconKey(stored) ?? autoIconKey(title, type)].icon;
  return (
    <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-divider">
      <Icon className="h-5 w-5 text-fg-tertiary" aria-hidden />
    </span>
  );
}
