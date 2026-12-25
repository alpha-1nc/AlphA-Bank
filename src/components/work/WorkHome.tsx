"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, ListRow, TextButton } from "@/components/ui";
import SettingsSection from "@/components/settings/SettingsSection";
import ScheduleBoard from "@/components/work/ScheduleBoard";
import WorkBoardClient from "@/components/work/WorkBoardClient";
import WorkplaceSelector from "@/components/work/WorkplaceSelector";
import { runWorkBudgetSync } from "@/actions/workBudgetSync.actions";
import { isMonthlyWorkplace } from "@/lib/workplace-type";
import type { LeaveGrantItem, ScheduleItem } from "@/lib/work-schedule";
import type { Workplace } from "@/generated/prisma";

const PAGE = "px-4 py-6 md:p-7 space-y-7 min-h-full max-w-[960px] mx-auto min-w-0 overflow-x-hidden";

type Props = {
  workplaces: Workplace[];
  schedules: (ScheduleItem & { workplaceId: string })[];
  grants: (LeaveGrantItem & { workplaceId: string })[];
};

/** 월급제는 근무 일정, 재직 중인 시급 근무지는 급여 계산기. 퇴사한 시급 근무지는 맨 아래에서 들어간다 */
export default function WorkHome({ workplaces, schedules, grants }: Props) {
  const router = useRouter();

  /** 예산 수입 동기화는 Server Action에서만 수행. 지난 기록 보기(PastWork)에서는 실행하지 않는다 */
  useEffect(() => {
    void runWorkBudgetSync();
  }, []);

  const tabs = useMemo(() => {
    const monthly = workplaces.filter(isMonthlyWorkplace);
    return [
      ...monthly.filter((w) => w.isActive),
      ...workplaces.filter((w) => !isMonthlyWorkplace(w) && w.isActive),
      ...monthly.filter((w) => !w.isActive),
    ];
  }, [workplaces]);
  const past = workplaces.filter((w) => !isMonthlyWorkplace(w) && !w.isActive);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = tabs.find((w) => w.id === selectedId) ?? tabs[0] ?? null;
  const hourly = useMemo(
    () => (selected && !isMonthlyWorkplace(selected) ? [selected] : []),
    [selected]
  );

  const selector = <WorkplaceSelector workplaces={tabs} selectedId={selected?.id ?? null} onSelect={setSelectedId} />;

  return (
    <div className={PAGE}>
      {!selected ? (
        selector
      ) : isMonthlyWorkplace(selected) ? (
        <ScheduleBoard
          key={selected.id}
          workplace={selected}
          schedules={schedules.filter((s) => s.workplaceId === selected.id)}
          grants={grants.filter((g) => g.workplaceId === selected.id)}
          selector={selector}
        />
      ) : (
        <WorkBoardClient key={selected.id} initialWorkplaces={hourly} selector={selector} />
      )}

      {past.length > 0 && (
        <SettingsSection title="지난 알바 기록">
          {past.map((w, i) => (
            <ListRow
              key={w.id}
              withTouchEffect
              withArrow
              border={i === past.length - 1 ? "none" : "indented"}
              verticalPadding="medium"
              onClick={() => router.push(`/work?past=${w.id}`)}
              contents={
                <ListRow.Texts
                  type="2RowTypeA"
                  top={w.name}
                  bottom={
                    <span className="numeric">
                      {w.resignDate ? `${w.resignDate.replaceAll("-", ".")} 퇴사` : "퇴사"}
                    </span>
                  }
                />
              }
            />
          ))}
        </SettingsSection>
      )}
    </div>
  );
}

/** 퇴사한 시급 근무지: 급여 계산기를 보기 전용으로 */
export function PastWork({ workplace }: { workplace: Workplace }) {
  const router = useRouter();
  const list = useMemo(() => [workplace], [workplace]);
  return (
    <div className={PAGE}>
      <WorkBoardClient
        readOnly
        initialWorkplaces={list}
        selector={
          <div className="flex items-center justify-between gap-3">
            <TextButton size="small" variant="clear" onClick={() => router.push("/work")}>
              근무로 돌아가기
            </TextButton>
            <span className="flex min-w-0 items-center gap-2">
              <span className="t6 truncate font-semibold text-foreground">{workplace.name}</span>
              <Badge color="grey" variant="weak" size="small">
                보기 전용
              </Badge>
            </span>
          </div>
        }
      />
    </div>
  );
}
