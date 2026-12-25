"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button, IconButton } from "@/components/ui";
import { cn } from "@/lib/utils";

/** 연도 입력과 월 셀렉트가 같은 모양으로 보이도록 공유하는 필드 스타일 (/budget MonthNav 와 동일) */
const POPOVER_FIELD_CLASS =
  "t6 h-11 w-full min-w-0 rounded-control border-0 bg-divider px-3 text-foreground outline-none placeholder:text-fg-disabled focus-visible:ring-2 focus-visible:ring-primary/30";

const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1).padStart(2, "0"),
  label: `${i + 1}월`,
}));

type Props = {
  year: number;
  month: number;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  /** 예산 화면과 같은 월·연도 빠른 이동 */
  onJumpToMonth?: (year: number, month: number) => void;
};

/** 근무 달력 공용 머리: 이전·다음 달과 연월 선택 */
export default function CalendarMonthHeader({
  year,
  month,
  onPrevMonth,
  onNextMonth,
  onJumpToMonth,
}: Props) {
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [yearInput, setYearInput] = useState(String(year));
  const [monthInput, setMonthInput] = useState(String(month).padStart(2, "0"));
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const yearInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setYearInput(String(year));
    setMonthInput(String(month).padStart(2, "0"));
  }, [year, month]);

  useEffect(() => {
    if (monthPickerOpen) {
      yearInputRef.current?.focus();
    }
  }, [monthPickerOpen]);

  useEffect(() => {
    if (!monthPickerOpen) return;
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setMonthPickerOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [monthPickerOpen]);

  function applyMonthJump() {
    const y = Number(yearInput);
    const m = parseInt(monthInput, 10);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) {
      onJumpToMonth?.(y, m);
      setMonthPickerOpen(false);
    }
  }

  const label = new Date(year, month - 1, 1).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
  });

  return (
    <div className="flex items-stretch justify-between gap-2 sm:gap-3 mb-6 p-2 sm:p-3 rounded-control bg-background">
      <IconButton aria-label="이전 달" icon={ChevronLeft} variant="clear" onClick={onPrevMonth} />
      <div className="relative flex-1 flex items-center justify-center min-w-0">
        {onJumpToMonth ? (
          <>
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setMonthPickerOpen((o) => !o)}
              className={cn(
                "t5 numeric flex items-center justify-center gap-1 font-bold text-foreground py-2 px-2 sm:px-3 rounded-control transition-all min-w-0 max-w-full",
                "hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 active:scale-[0.98]"
              )}
            >
              <span className="truncate">{label}</span>
              <ChevronDown
                className={cn(
                  "h-4 w-4 shrink-0 text-fg-tertiary transition-transform duration-200",
                  monthPickerOpen && "rotate-180"
                )}
              />
            </button>
            {monthPickerOpen && (
              <div
                ref={panelRef}
                className="absolute left-1/2 top-full z-50 mt-2 w-[220px] -translate-x-1/2 rounded-control border border-divider bg-card p-4 animate-in fade-in-0 zoom-in-95"
                onKeyDown={(e) => e.key === "Enter" && applyMonthJump()}
              >
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <label htmlFor="work-year" className="t7 w-8 shrink-0 text-left font-medium text-fg-tertiary">
                      연도
                    </label>
                    <div className="relative min-w-0 flex-1">
                      <input
                        id="work-year"
                        ref={yearInputRef}
                        type="number"
                        inputMode="numeric"
                        min={2000}
                        max={2100}
                        step={1}
                        value={yearInput}
                        onChange={(e) => setYearInput(e.target.value)}
                        className={POPOVER_FIELD_CLASS}
                        placeholder="2026"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="work-month" className="t7 w-8 shrink-0 text-left font-medium text-fg-tertiary">
                      월
                    </label>
                    <div className="relative min-w-0 flex-1">
                      <select
                        id="work-month"
                        value={monthInput}
                        onChange={(e) => e.target.value && setMonthInput(e.target.value)}
                        className={cn(POPOVER_FIELD_CLASS, "appearance-none pr-9")}
                      >
                        {MONTHS.map((mo) => (
                          <option key={mo.value} value={mo.value}>
                            {mo.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2"
                        style={{ color: "var(--tk-tertiary-fg)" }}
                        aria-hidden
                      />
                    </div>
                  </div>
                  <div className="pl-10 pt-1">
                    <Button size="small" color="primary" variant="fill" display="block" onClick={applyMonthJump}>
                      해당 월로 이동
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <h2 className="t5 numeric font-bold text-foreground text-center truncate px-1">
            {label}
          </h2>
        )}
      </div>
      <IconButton aria-label="다음 달" icon={ChevronRight} variant="clear" onClick={onNextMonth} />
    </div>
  );
}
