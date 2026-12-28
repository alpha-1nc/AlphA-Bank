"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, TextButton } from "@/components/ui";
import ScheduleBoard from "@/components/work/ScheduleBoard";
import WorkBoardClient from "@/components/work/WorkBoardClient";
import WorkplaceSelector from "@/components/work/WorkplaceSelector";
import { runWorkBudgetSync } from "@/actions/workBudgetSync.actions";
import { isMonthlyWorkplace } from "@/lib/workplace-type";
import type { LeaveGrantItem, ScheduleItem } from "@/lib/work-schedule";
import type { StoredNight, Support } from "@/lib/oncall-rules";
import type { Workplace } from "@/generated/prisma";

const PAGE = "px-4 py-6 md:p-7 space-y-7 min-h-full max-w-[960px] mx-auto min-w-0 overflow-x-hidden";

type Props = {
  workplaces: Workplace[];
  schedules: (ScheduleItem & { workplaceId: string })[];
  grants: (LeaveGrantItem & { workplaceId: string })[];
  supports: (Support & { id: string; scheduleId: string })[];
  nights: (StoredNight & { id: string; workplaceId: string })[];
};

/** 월급제는 근무 일정, 재직 중인 시급 근무지는 급여 계산기. 퇴사한 시급 근무지는 설정의 지난 근무지에서 들어간다 */
export default function WorkHome({ workplaces, schedules, grants, supports, nights }: Props) {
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

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = tabs.find((w) => w.id === selectedId) ?? tabs[0] ?? null;
  const hourly = useMemo(
    () => (selected && !isMonthlyWorkplace(selected) ? [selected] : []),
    [selected]
  );

  const selector = (
    <WorkplaceSelector
      workplaces={tabs}
      selectedId={selected?.id ?? null}
      onSelect={setSelectedId}
      // 탭이 없는데 근무지가 있으면 퇴사한 시급 근무지만 남은 경우
      emptyText={
        workplaces.length > 0
          ? "재직 중인 근무지가 없어요. 지난 근무 기록은 설정에서 볼 수 있어요."
          : undefined
      }
    />
  );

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
          supports={supports.filter((s) => schedules.some((x) => x.id === s.scheduleId && x.workplaceId === selected.id))}
          nights={nights.filter((n) => n.workplaceId === selected.id)}
          selector={selector}
        />
      ) : (
        <WorkBoardClient key={selected.id} initialWorkplaces={hourly} selector={selector} />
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
            <TextButton size="small" variant="clear" onClick={() => router.push("/settings")}>
              설정으로 돌아가기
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
