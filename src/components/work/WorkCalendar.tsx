"use client";

import { useMemo } from "react";
import CalendarMonthHeader from "@/components/work/CalendarMonthHeader";
import { cn } from "@/lib/utils";
import { formatKstDateKey } from "@/lib/kst-date-key";
import { effectivePaydayDay } from "@/lib/work-pay-schedule";
import { calculateDailyBasePay, getGrossWorkMinutes } from "@/utils/calculator";
import type { WorkRecord } from "@/generated/prisma";

const WEEK_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

function parseDateSafe(d: unknown): Date {
  return d instanceof Date ? d : new Date(d as string);
}

function buildDayStats(
  records: WorkRecord[]
): Map<string, { totalMinutes: number; totalPay: number }> {
  const map = new Map<string, { totalMinutes: number; totalPay: number }>();
  for (const r of records) {
    const dk = formatKstDateKey(parseDateSafe(r.date));
    const start = parseDateSafe(r.startTime);
    const end = parseDateSafe(r.endTime);
    const gross = getGrossWorkMinutes({
      startTime: start,
      endTime: end,
      breakTimeMinutes: r.breakTimeMinutes ?? 0,
    });
    const base = calculateDailyBasePay({
      startTime: start,
      endTime: end,
      breakTimeMinutes: r.breakTimeMinutes ?? 0,
      hourlyWage: r.hourlyWage,
    });
    const prev = map.get(dk) ?? {
      totalMinutes: 0,
      totalPay: 0,
    };
    prev.totalMinutes += gross;
    prev.totalPay += base;
    map.set(dk, prev);
  }
  return map;
}

type Props = {
  year: number;
  month: number;
  records: WorkRecord[];
  paydayOfMonth: number;
  payPeriodCaption: string;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onDayClick: (day: Date) => void;
  /** 예산 화면과 같은 월·연도 빠른 이동 */
  onJumpToMonth?: (year: number, month: number) => void;
};

export default function WorkCalendar({
  year,
  month,
  records,
  paydayOfMonth,
  payPeriodCaption,
  onPrevMonth,
  onNextMonth,
  onDayClick,
  onJumpToMonth,
}: Props) {
  const effPayday = useMemo(
    () => effectivePaydayDay(year, month, paydayOfMonth),
    [year, month, paydayOfMonth]
  );

  const stats = useMemo(
    () => buildDayStats(records),
    [records]
  );

  const todayKey = formatKstDateKey(new Date());

  const cells = useMemo(() => {
    const first = new Date(year, month - 1, 1);
    const startWeekday = first.getDay();
    const daysInMonth = new Date(year, month, 0).getDate();
    const out: {
      key: string;
      date: Date | null;
      inMonth: boolean;
    }[] = [];

    for (let i = 0; i < startWeekday; i++) {
      out.push({ key: `pad-${i}`, date: null, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(year, month - 1, d);
      out.push({
        key: formatKstDateKey(date),
        date,
        inMonth: true,
      });
    }
    while (out.length % 7 !== 0) {
      out.push({ key: `trail-${out.length}`, date: null, inMonth: false });
    }

    return out;
  }, [year, month]);

  return (
    <div className="rounded-card bg-card p-3 sm:p-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <CalendarMonthHeader
        year={year}
        month={month}
        onPrevMonth={onPrevMonth}
        onNextMonth={onNextMonth}
        onJumpToMonth={onJumpToMonth}
      />

      <p className="st12 text-fg-tertiary text-center px-1 mb-5">
        {payPeriodCaption}
      </p>

      <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center">
        {WEEK_LABELS.map((w, i) => (
          <div
            key={w}
            className={cn(
              "t7 font-medium py-1 sm:py-2",
              // 일·토만 색 구분 유지 (날짜 인식용)
              i === 0 ? "text-negative" : i === 6 ? "text-primary" : "text-fg-tertiary"
            )}
          >
            {w}
          </div>
        ))}

        {cells.map((cell) => {
          if (!cell.date) {
            return (
              <div
                key={cell.key}
                className="min-h-[3.5rem] sm:min-h-[5.25rem]"
              />
            );
          }

          const dk = cell.key;
          const s = stats.get(dk);
          const isToday = dk === todayKey;
          const dayNum = cell.date.getDate();
          const isPayday = dayNum === effPayday;
          const nSameDay = records.filter(
            (r) => formatKstDateKey(parseDateSafe(r.date)) === dk
          ).length;

          return (
            <button
              key={cell.key}
              type="button"
              onClick={() => onDayClick(cell.date!)}
              className={cn(
                "relative group flex min-h-[3.5rem] sm:min-h-[5.25rem] flex-col rounded-control border p-1 sm:p-2 text-left transition-all duration-200 touch-manipulation select-none",
                "md:hover:bg-accent-soft active:scale-[0.98]",
                isToday ? "border-accent-soft bg-accent-soft" : "border-divider bg-card"
              )}
            >
              <span className="flex items-start justify-between gap-1 w-full">
                <span
                  className={cn(
                    "t7 numeric font-bold",
                    isToday ? "text-primary" : "text-foreground"
                  )}
                >
                  {dayNum}
                </span>
                {isPayday && (
                  <>
                    <span
                      className="st13 hidden sm:inline-flex shrink-0 rounded-pill bg-primary px-1 py-0.5 font-bold text-primary-foreground leading-none"
                      aria-hidden
                    >
                      월급
                    </span>
                    <span
                      className="sm:hidden h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                      title="월급일"
                      aria-label="월급일"
                    />
                  </>
                )}
              </span>

              {s && s.totalMinutes > 0 && (
                <div className="mt-auto flex flex-col gap-1 items-center sm:items-stretch">
                  <span
                    className={cn("st13 numeric hidden sm:inline-flex max-w-full items-center justify-center rounded-pill px-1 py-0.5 font-semibold text-primary leading-none truncate", isToday ? "bg-card" : "bg-accent-soft")}
                  >
                    {(s.totalMinutes / 60).toFixed(1)}h
                  </span>
                  <span
                    className="sm:hidden h-2 w-2 rounded-full shrink-0 bg-primary"
                    title={`${(s.totalMinutes / 60).toFixed(1)}시간 · ${s.totalPay.toLocaleString("ko-KR")}원`}
                    aria-hidden
                  />
                  <span
                    className="st12 numeric hidden sm:inline text-fg-tertiary truncate text-center"
                    title={`예상 일급 ${s.totalPay.toLocaleString("ko-KR")}원`}
                  >
                    {s.totalPay >= 10000
                      ? `${(s.totalPay / 10000).toFixed(1)}만`
                      : `${s.totalPay.toLocaleString()}원`}
                  </span>
                </div>
              )}

              {nSameDay > 1 && (
                <span
                  className="absolute top-1 right-1 sm:top-1.5 sm:right-1.5 flex h-3 min-w-3 sm:h-4 sm:min-w-4 items-center justify-center rounded-full bg-primary px-0.5 sm:px-1 text-[0.5rem] sm:text-[0.55rem] font-bold text-primary-foreground"
                  title={`같은 날 근무 ${nSameDay}건`}
                >
                  {nSameDay}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
