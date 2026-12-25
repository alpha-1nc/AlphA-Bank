"use client";

import CalendarMonthHeader from "@/components/work/CalendarMonthHeader";
import { SCHEDULE_COLOR, SCHEDULE_TYPES } from "@/components/work/schedule-style";
import { cn } from "@/lib/utils";
import { getHolidayName } from "@/lib/holidays-kr";
import {
  addDays,
  SCHEDULE_LABEL,
  SCHEDULE_TYPE,
  type ScheduleItem,
  type ScheduleType,
} from "@/lib/work-schedule";

const WEEK_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

type Props = {
  year: number;
  month: number;
  today: string;
  schedules: ScheduleItem[];
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onJumpToMonth: (year: number, month: number) => void;
  onDayClick: (dateKey: string) => void;
};

const covers = (s: ScheduleItem, key: string) => s.startDate <= key && s.endDate >= key;

export default function ScheduleCalendar({
  year,
  month,
  today,
  schedules,
  onPrevMonth,
  onNextMonth,
  onJumpToMonth,
  onDayClick,
}: Props) {
  const startWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const ym = `${year}-${String(month).padStart(2, "0")}`;
  const cells: (string | null)[] = [
    ...Array.from({ length: startWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const vacations = schedules.filter((s) => s.type !== SCHEDULE_TYPE.ONCALL);
  const onCalls = schedules.filter((s) => s.type === SCHEDULE_TYPE.ONCALL);

  /** 휴가 한 줄, 콜대기 한 줄. 여러 날은 칸 사이 여백까지 막대를 늘려 이어 보이게 한다 */
  function bar(list: ScheduleItem[], key: string, column: number) {
    const s = list.find((x) => covers(x, key));
    if (!s) return <span className="h-1.5 sm:h-5" aria-hidden />;
    const prev = addDays(key, -1);
    const next = addDays(key, 1);
    const inMonth = (k: string) => k.startsWith(ym);
    const fromLeft = column > 0 && inMonth(prev) && list.some((x) => x.id === s.id && covers(x, prev));
    const toRight = column < 6 && inMonth(next) && list.some((x) => x.id === s.id && covers(x, next));
    const type = s.type as ScheduleType;
    return (
      <span
        className={cn(
          "st13 flex h-1.5 items-center justify-center whitespace-nowrap font-semibold leading-none sm:h-5",
          SCHEDULE_COLOR[type],
          fromLeft ? "-ml-[7px] sm:-ml-[13px]" : s.startDate === key && "rounded-l-full",
          toRight ? "-mr-[7px] sm:-mr-[13px]" : s.endDate === key && "rounded-r-full"
        )}
      >
        {/* 좁은 화면에서는 색 막대만, 글자는 시작일과 주 첫날에 */}
        {(s.startDate === key || column === 0 || key.endsWith("-01")) && (
          <span className="hidden sm:inline">{SCHEDULE_LABEL[type]}</span>
        )}
      </span>
    );
  }

  return (
    <div className="rounded-card bg-card p-3 sm:p-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <CalendarMonthHeader
        year={year}
        month={month}
        onPrevMonth={onPrevMonth}
        onNextMonth={onNextMonth}
        onJumpToMonth={onJumpToMonth}
      />

      <div className="mb-5 flex flex-wrap justify-center gap-x-3 gap-y-1">
        {SCHEDULE_TYPES.map((t) => (
          <span key={t} className="st12 flex items-center gap-1 text-fg-tertiary">
            <span className={cn("h-2 w-2 rounded-full", SCHEDULE_COLOR[t])} aria-hidden />
            {SCHEDULE_LABEL[t]}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center">
        {WEEK_LABELS.map((w, i) => (
          <div
            key={w}
            className={cn(
              "t7 font-medium py-1 sm:py-2",
              i === 0 ? "text-negative" : i === 6 ? "text-primary" : "text-fg-tertiary"
            )}
          >
            {w}
          </div>
        ))}

        {cells.map((key, index) => {
          if (!key) return <div key={`pad-${index}`} className="min-h-[3.5rem] sm:min-h-[5.25rem]" />;
          const column = index % 7;
          const holiday = getHolidayName(key);
          const isToday = key === today;
          const names = schedules
            .filter((s) => covers(s, key))
            .map((s) => SCHEDULE_LABEL[s.type as ScheduleType]);
          return (
            <button
              key={key}
              type="button"
              onClick={() => onDayClick(key)}
              aria-label={[`${month}월 ${Number(key.slice(8))}일`, holiday, ...names].filter(Boolean).join(", ")}
              className={cn(
                "flex min-h-[3.5rem] sm:min-h-[5.25rem] min-w-0 flex-col rounded-control border p-1 sm:p-2 text-left transition-all duration-200 touch-manipulation select-none",
                "md:hover:bg-accent-soft active:scale-[0.98]",
                isToday ? "border-accent-soft bg-accent-soft" : "border-divider bg-card"
              )}
            >
              <span className="flex w-full min-w-0 items-baseline gap-1">
                <span
                  className={cn(
                    "t7 numeric font-bold",
                    holiday || column === 0 ? "text-negative" : isToday ? "text-primary" : "text-foreground"
                  )}
                >
                  {Number(key.slice(8))}
                </span>
                {holiday && (
                  <span className="st13 hidden min-w-0 truncate text-negative sm:inline">{holiday}</span>
                )}
              </span>
              <span className="mt-auto flex flex-col gap-0.5">
                {bar(vacations, key, column)}
                {bar(onCalls, key, column)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
