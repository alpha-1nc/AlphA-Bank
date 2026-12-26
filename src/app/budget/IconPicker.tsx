import { autoIconKey, CASHFLOW_ICONS, chosenIconKey, toStoredIcon, type CashFlowIconKey } from "@/lib/cashflow-icons";
import { cn } from "@/lib/utils";

const CELL =
  "flex h-12 items-center justify-center gap-1 rounded-control touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30";

/** 아이콘 격자. 맨 앞 "자동"은 이름으로 정하는 아이콘을 쓴다 */
export default function IconPicker({
  value,
  title,
  type,
  disabled,
  onSelect,
}: {
  /** 직접 고른 저장값. null 이면 자동 */
  value: string | null;
  title: string;
  type: string;
  disabled?: boolean;
  onSelect: (value: string | null) => void;
}) {
  const selected = chosenIconKey(value);
  const AutoIcon = CASHFLOW_ICONS[autoIconKey(title, type)].icon;
  const cell = (on: boolean) => cn(CELL, on ? "bg-accent-soft text-primary" : "bg-divider text-fg-tertiary");

  return (
    <div className="grid grid-cols-6 gap-2 pb-1 pt-2">
      <button
        type="button"
        aria-pressed={!selected}
        disabled={disabled}
        className={cn(cell(!selected), "col-span-2")}
        onClick={() => onSelect(null)}
      >
        <AutoIcon className="h-5 w-5" aria-hidden />
        <span className="t7 font-medium">자동</span>
      </button>
      {(Object.keys(CASHFLOW_ICONS) as CashFlowIconKey[]).map((key) => {
        const { icon: Icon, label } = CASHFLOW_ICONS[key];
        return (
          <button
            key={key}
            type="button"
            aria-label={label}
            aria-pressed={selected === key}
            disabled={disabled}
            className={cell(selected === key)}
            onClick={() => onSelect(toStoredIcon(key))}
          >
            <Icon className="h-5 w-5" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
