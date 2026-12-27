"use client";

import { Top } from "@/components/ui";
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
          <Top.TitleParagraph size={22}>월별 예산</Top.TitleParagraph>
        }
        subtitleBottom={<Top.SubtitleParagraph size={15}>월간 예산을 세우고 집행을 확인해요</Top.SubtitleParagraph>}
        // 화살표 아이콘 끝을 아래 카드 끝선에 맞춘다 (버튼 여백 8 + 아이콘 안 여백 8)
        right={<MonthNav currentMonth={month} budgetRule={budgetRule} className="-mr-4" />}
      />
    </>
  );
}
