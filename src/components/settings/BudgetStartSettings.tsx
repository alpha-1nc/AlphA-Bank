"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, Check, ChevronLeft } from "lucide-react";
import { BottomSheet, IconButton, ListRow, useToast } from "@/components/ui";
import SettingsSection, { SettingsIconBox } from "@/components/settings/SettingsSection";
import { saveBudgetStartDay } from "@/app/actions/settings";
import {
  budgetMonthName,
  budgetPeriodText,
  getBudgetStartDay,
  getCurrentBudgetMonth,
  shiftMonth,
  type BudgetRule,
} from "@/lib/budget-period";

const yearMonth = (month: string) => `${month.split("-")[0]}년 ${Number(month.split("-")[1])}월`;
const label = (month: string, rule: BudgetRule) => `${budgetMonthName(month)} · ${budgetPeriodText(month, rule)}`;

/** 예산 기준일: 적용 시작 월과 기준일을 고르고, 적용될 기간을 보여준 뒤 저장 */
export default function BudgetStartSettings({ budgetRule }: { budgetRule: BudgetRule }) {
  const router = useRouter();
  const { openToast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"form" | "day" | "month">("form");
  const currentMonth = getCurrentBudgetMonth(budgetRule);
  const [effectiveMonth, setEffectiveMonth] = useState(shiftMonth(currentMonth, 1));
  const [day, setDay] = useState(getBudgetStartDay(currentMonth, budgetRule));

  /** 저장했을 때의 규칙 */
  const nextRule: BudgetRule = {
    ...budgetRule,
    history: [
      ...budgetRule.history.filter((h) => h.effectiveMonth !== effectiveMonth),
      { effectiveMonth, startDay: day },
    ],
  };
  /** 다음 예산 월 앞뒤 1년 */
  const monthOptions = Array.from({ length: 25 }, (_, i) => shiftMonth(currentMonth, i - 12));

  function openSheet() {
    const next = shiftMonth(currentMonth, 1);
    setEffectiveMonth(next);
    setDay(getBudgetStartDay(next, budgetRule));
    setStep("form");
    setOpen(true);
  }

  function save() {
    startTransition(async () => {
      try {
        await saveBudgetStartDay(effectiveMonth, day);
      } catch {
        openToast("저장하지 못했어요", { type: "bottom" });
        return;
      }
      setOpen(false);
      router.refresh();
      openToast("저장했어요", { type: "bottom" });
    });
  }

  function pickRow(key: string, text: string, selected: boolean, onPick: () => void) {
    return (
      <ListRow
        key={key}
        withTouchEffect
        border="none"
        verticalPadding="medium"
        contents={<ListRow.Texts type="1RowTypeA" top={text} />}
        right={selected ? <Check className="h-5 w-5 text-primary" aria-hidden /> : undefined}
        onClick={() => {
          onPick();
          setStep("form");
        }}
      />
    );
  }

  return (
    <SettingsSection
      title="예산 기준일"
      note="기준일이 1~15일이면 그 달에, 16일 이후면 전달에 예산 기간이 시작돼요. 고른 적용 시작 월분부터 바뀌어요."
    >
      <ListRow
        withTouchEffect
        withArrow
        border="none"
        verticalPadding="medium"
        onClick={openSheet}
        left={
          <SettingsIconBox>
            <CalendarDays className="h-5 w-5 text-fg-tertiary" aria-hidden />
          </SettingsIconBox>
        }
        contents={<ListRow.Texts type="2RowTypeA" top="월간 예산 기준일" bottom={label(currentMonth, budgetRule)} />}
        right={
          <span className="t5 numeric font-medium text-fg-secondary">
            {getBudgetStartDay(currentMonth, budgetRule)}일
          </span>
        }
      />

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        header={
          step === "form" ? (
            <BottomSheet.Header>예산 기준일 변경</BottomSheet.Header>
          ) : (
            <div className="flex items-center gap-1">
              <IconButton aria-label="뒤로가기" icon={ChevronLeft} variant="clear" iconSize={24} onClick={() => setStep("form")} />
              <BottomSheet.Header>{step === "day" ? "기준일" : "적용 시작 월"}</BottomSheet.Header>
            </div>
          )
        }
        cta={
          step === "form" ? (
            <BottomSheet.CTA loading={pending} onClick={save}>
              저장
            </BottomSheet.CTA>
          ) : undefined
        }
      >
        <div className="-mx-6 flex flex-col">
          {step === "day" &&
            Array.from({ length: 31 }, (_, i) => i + 1).map((d) =>
              pickRow(String(d), `${d}일`, d === day, () => setDay(d))
            )}
          {step === "month" &&
            monthOptions.map((m) =>
              pickRow(m, `${yearMonth(m)}분부터`, m === effectiveMonth, () => setEffectiveMonth(m))
            )}
          {step === "form" && (
            <>
              <ListRow
                withTouchEffect
                withArrow
                border="none"
                verticalPadding="medium"
                contents={<ListRow.Texts type="1RowTypeA" top="기준일" />}
                right={<span className="t5 numeric text-fg-secondary">{day}일</span>}
                onClick={() => setStep("day")}
              />
              <ListRow
                withTouchEffect
                withArrow
                border="none"
                verticalPadding="medium"
                contents={<ListRow.Texts type="1RowTypeA" top="적용 시작 월" />}
                right={<span className="t5 numeric text-fg-secondary">{yearMonth(effectiveMonth)}</span>}
                onClick={() => setStep("month")}
              />
              <div className="mx-6 mt-2 rounded-card bg-divider p-4">
                <p className="t7 text-fg-tertiary">적용될 기간</p>
                {[-1, 0, 1].map((delta) => {
                  const m = shiftMonth(effectiveMonth, delta);
                  return (
                    <p key={m} className="t6 numeric mt-1 text-foreground">
                      {label(m, nextRule)}
                    </p>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </BottomSheet>
    </SettingsSection>
  );
}
