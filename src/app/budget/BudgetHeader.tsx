"use client";

import { Top } from "@/components/ui";
import BudgetMonthLabel from "@/components/BudgetMonthLabel";
import type { BudgetRule } from "@/lib/budget-period";
import { MonthNav } from "./MonthNav";

/** 월별 예산 상단. md 이상은 Top, md 미만은 월 이동만 (모바일 상단 바에 제목이 있음) */
export function BudgetHeader({ month, budgetRule }: { month: string; budgetRule: BudgetRule }) {
  return (
    <>
      <div className="space-y-2 md:hidden">
        <MonthNav currentMonth={month} budgetRule={budgetRule} className="w-full justify-between" />
      </div>
      <Top
        className="hidden px-0 md:block"
        upperGap={0}
        lowerGap={0}
        title={
          <Top.TitleParagraph size={22}>
            <BudgetMonthLabel month={month} budgetRule={budgetRule} />
          </Top.TitleParagraph>
        }
        subtitleBottom={<Top.SubtitleParagraph size={15}>월간 예산 수립, 집행 추적</Top.SubtitleParagraph>}
        right={<MonthNav currentMonth={month} budgetRule={budgetRule} />}
      />
    </>
  );
}
