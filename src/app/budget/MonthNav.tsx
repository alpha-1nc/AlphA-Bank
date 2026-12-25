"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useRef, useEffect, useState } from "react";
import { BottomSheet, IconButton } from "@/components/ui";
import { useIsDesktopMd } from "@/hooks/use-is-desktop-md";
import { ChevronLeft, ChevronRight, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  budgetMonthName,
  budgetPeriodText,
  getCurrentBudgetMonth,
  type BudgetRule,
} from "@/lib/budget-period";

function prevMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, "0")}`;
}

function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  if (m === 12) return `${y + 1}-01`;
  return `${y}-${String(m + 1).padStart(2, "0")}`;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

export function MonthNav({
  currentMonth,
  budgetRule,
  className,
}: {
  currentMonth: string;
  budgetRule: BudgetRule;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(() => Number(currentMonth.split("-")[0]));
  const isDesktop = useIsDesktopMd();
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const todayMonth = getCurrentBudgetMonth(budgetRule);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  function goTo(month: string) {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    params.set("month", month);
    router.push(`${pathname}?${params.toString()}`);
    setOpen(false);
  }

  function toggle() {
    if (!open) setViewYear(Number(currentMonth.split("-")[0]));
    setOpen(!open);
  }

  const picker = (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <IconButton
          aria-label="이전 연도"
          icon={ChevronLeft}
          variant="clear"
          disabled={viewYear <= MIN_YEAR}
          onClick={() => setViewYear((y) => y - 1)}
        />
        <p className="t5 numeric font-bold text-foreground" aria-live="polite">
          {viewYear}년
        </p>
        <IconButton
          aria-label="다음 연도"
          icon={ChevronRight}
          variant="clear"
          disabled={viewYear >= MAX_YEAR}
          onClick={() => setViewYear((y) => y + 1)}
        />
      </div>
      <div className="grid grid-cols-3 gap-1">
        {MONTHS.map((mo) => {
          const month = `${viewYear}-${mo}`;
          const selected = month === currentMonth;
          const isToday = month === todayMonth;
          return (
            <button
              key={mo}
              type="button"
              aria-current={selected ? "date" : undefined}
              onClick={() => goTo(month)}
              className={cn(
                "relative flex flex-col items-center rounded-control py-2 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
                selected ? "bg-accent-soft" : "hover:bg-divider"
              )}
            >
              {isToday && (
                <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-primary">
                  <span className="sr-only">이번 예산 월</span>
                </span>
              )}
              <span className="t6 numeric font-bold text-foreground">{Number(mo)}월</span>
              <span className="st12 numeric whitespace-nowrap text-fg-tertiary">
                {budgetPeriodText(month, budgetRule)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className={cn("flex items-center gap-1", className)}>
      <IconButton
        aria-label="이전 달"
        icon={ChevronLeft}
        variant="clear"
        onClick={() => goTo(prevMonth(currentMonth))}
      />

      <div className="relative shrink-0">
        <button
          ref={triggerRef}
          type="button"
          onClick={toggle}
          className={cn(
            "t5 numeric flex items-center justify-center gap-2 font-bold text-foreground min-w-[140px] py-2 px-3 rounded-control transition-colors touch-manipulation",
            "hover:bg-divider focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          )}
        >
          <span className="flex flex-col items-center">
            <span>
              {currentMonth.split("-")[0]}년 {budgetMonthName(currentMonth)}
            </span>
            <span className="t7 font-medium text-fg-tertiary">{budgetPeriodText(currentMonth, budgetRule)}</span>
          </span>
          <ChevronDown
            className={cn("h-5 w-5 text-fg-tertiary transition-transform", open && "rotate-180")}
          />
        </button>

        {open && isDesktop && (
          <div
            ref={panelRef}
            className="absolute -right-11 top-full mt-2 z-50 w-[320px] rounded-control border border-divider bg-card p-3 animate-in fade-in-0 zoom-in-95"
          >
            {picker}
          </div>
        )}
      </div>

      <BottomSheet open={open && !isDesktop} onClose={() => setOpen(false)}>
        {picker}
      </BottomSheet>

      <IconButton
        aria-label="다음 달"
        icon={ChevronRight}
        variant="clear"
        onClick={() => goTo(nextMonth(currentMonth))}
      />
    </div>
  );
}
