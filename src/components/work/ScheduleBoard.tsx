"use client";

import { useState, type ReactNode } from "react";
import { Badge, Top } from "@/components/ui";
import LeaveSheet from "@/components/work/LeaveSheet";
import ScheduleCalendar from "@/components/work/ScheduleCalendar";
import ScheduleSheet, { ScheduleRow } from "@/components/work/ScheduleSheet";
import { daysUntil, formatDays, shortDate } from "@/components/work/schedule-style";
import { formatKstDateKey } from "@/lib/kst-date-key";
import { cn } from "@/lib/utils";
import {
  LEAVE_LABEL,
  leaveBalance,
  nextOnCall,
  type LeaveGrantItem,
  type LeaveKind,
  type ScheduleItem,
} from "@/lib/work-schedule";
import type { Workplace } from "@/generated/prisma";

type Props = {
  workplace: Workplace;
  schedules: ScheduleItem[];
  grants: LeaveGrantItem[];
  selector: ReactNode;
};

const CARD = "min-w-0 rounded-card bg-card p-5 text-left";

/** 월급제 근무지의 "근무" 화면 */
export default function ScheduleBoard({ workplace, schedules, grants, selector }: Props) {
  const today = formatKstDateKey(new Date());
  const [view, setView] = useState(() => {
    const [year, month] = today.split("-").map(Number);
    return { year, month };
  });
  const [daySheet, setDaySheet] = useState<{ date: string; editing?: ScheduleItem } | null>(null);
  const [leaveKind, setLeaveKind] = useState<LeaveKind | null>(null);
  /** 닫힘 애니메이션 동안 내용이 남도록 마지막 값을 따로 둔다 */
  const [lastDay, setLastDay] = useState<{ date: string; editing?: ScheduleItem; seq: number } | null>(null);
  const [lastLeave, setLastLeave] = useState<{ kind: LeaveKind; seq: number } | null>(null);

  const input = { hireDate: workplace.hireDate, today, schedules, grants };
  const balances = {
    ANNUAL: leaveBalance("ANNUAL", input),
    REFRESH: leaveBalance("REFRESH", input),
  };
  const onCall = nextOnCall(schedules, today);

  function openDay(date: string, editing?: ScheduleItem) {
    setDaySheet({ date, editing });
    setLastDay((p) => ({ date, editing, seq: (p?.seq ?? 0) + 1 }));
  }

  function openLeave(kind: LeaveKind) {
    setLeaveKind(kind);
    setLastLeave((p) => ({ kind, seq: (p?.seq ?? 0) + 1 }));
  }

  function shift(delta: number) {
    setView(({ year, month }) => {
      const d = new Date(Date.UTC(year, month - 1 + delta, 1));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
    });
  }

  const ym = `${view.year}-${String(view.month).padStart(2, "0")}`;
  const monthItems = schedules
    .filter((s) => s.startDate <= `${ym}-31` && s.endDate >= `${ym}-01`)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  return (
    <div className="space-y-7">
      <Top
        className="hidden px-0 md:block"
        upperGap={0}
        lowerGap={0}
        title={
          <div className="flex min-w-0 items-center gap-2">
            <Top.TitleParagraph size={22}>근무 관리</Top.TitleParagraph>
            <Badge color="grey" variant="weak" size="small">
              {workplace.name}
            </Badge>
          </div>
        }
        subtitleBottom={<Top.SubtitleParagraph size={15}>휴가와 콜대기 일정을 관리해요</Top.SubtitleParagraph>}
      />

      {selector}

      {/* 모바일은 휴가 두 장을 나란히, 콜대기는 아래 한 줄 전체 */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {(["ANNUAL", "REFRESH"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => openLeave(kind)}
            className={cn(CARD, "touch-manipulation transition-transform active:scale-[0.98]")}
          >
            <p className="t7 text-fg-tertiary mb-1">{kind === "ANNUAL" ? "남은 연차" : LEAVE_LABEL.REFRESH}</p>
            <p
              className={cn(
                "t3 numeric font-bold",
                balances[kind].remaining < 0 ? "text-negative" : "text-foreground"
              )}
            >
              {formatDays(balances[kind].remaining)}
            </p>
          </button>
        ))}
        <div className={cn(CARD, "col-span-2 sm:col-span-1")}>
          <p className="t7 text-fg-tertiary mb-1">{onCall?.active ? "콜대기" : "다음 콜대기"}</p>
          <p className="t3 numeric font-bold text-foreground">
            {!onCall ? "없어요" : onCall.active ? "콜대기 중" : shortDate(onCall.startDate)}
          </p>
          {onCall && (
            <p className="st12 numeric text-fg-tertiary mt-1">
              {onCall.active
                ? `${shortDate(onCall.endDate)}까지`
                : `${daysUntil(today, onCall.startDate)}일 뒤 시작`}
            </p>
          )}
        </div>
      </div>

      <ScheduleCalendar
        year={view.year}
        month={view.month}
        today={today}
        schedules={schedules}
        onPrevMonth={() => shift(-1)}
        onNextMonth={() => shift(1)}
        onJumpToMonth={(year, month) => setView({ year, month })}
        onDayClick={(date) => openDay(date)}
      />

      <section className="overflow-hidden rounded-card bg-card py-2">
        <h2 className="t5 numeric px-6 pb-1 pt-4 font-bold text-foreground">{view.month}월 일정</h2>
        {monthItems.length === 0 ? (
          <p className="t7 px-6 py-4 text-center text-fg-tertiary">이번 달 일정이 없어요. 날짜를 눌러 추가해요.</p>
        ) : (
          monthItems.map((s, i) => (
            <ScheduleRow
              key={s.id}
              item={s}
              border={i === monthItems.length - 1 ? "none" : "indented"}
              onClick={() => openDay(s.startDate, s)}
            />
          ))
        )}
      </section>

      {lastDay && (
        <ScheduleSheet
          key={lastDay.seq}
          open={daySheet !== null}
          onClose={() => setDaySheet(null)}
          workplaceId={workplace.id}
          hireDate={workplace.hireDate}
          today={today}
          date={lastDay.date}
          editing={lastDay.editing}
          schedules={schedules}
          grants={grants}
        />
      )}
      {lastLeave && (
        <LeaveSheet
          key={lastLeave.seq}
          open={leaveKind !== null}
          onClose={() => setLeaveKind(null)}
          workplaceId={workplace.id}
          kind={lastLeave.kind}
          balance={balances[lastLeave.kind]}
          hasHireDate={!!workplace.hireDate}
          today={today}
          grants={grants}
        />
      )}
    </div>
  );
}
