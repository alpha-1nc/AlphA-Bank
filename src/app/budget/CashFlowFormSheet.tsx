"use client";

import { useState, useTransition } from "react";
import { AMOUNT_INPUT_FORMAT } from "@/lib/number-input";
import { ChevronLeft } from "lucide-react";
import { BottomSheet, IconButton, ListRow, SegmentedControl, Switch, TextButton, TextField, useToast } from "@/components/ui";
import { addCashFlow, updateCashFlow, type AddCashFlowData, type RepeatScope } from "@/app/actions/budget";
import {
  CASHFLOW_SECTIONS,
  CATEGORY_LABELS,
  SECTION_LABELS,
  getCategoryKeys,
  getDefaultCategory,
  sectionHasCategories,
  type CashFlowSection,
} from "@/lib/cashflow-categories";

import { autoIconKey, CASHFLOW_ICONS, chosenIconKey } from "@/lib/cashflow-icons";
import { runAction } from "@/lib/run-action";
import { shineNewItems } from "@/components/shine-new-items";
import IconPicker from "./IconPicker";
import { GoalField, GoalList, type GoalOption } from "./GoalPicker";
import { AccountField, AccountList } from "@/components/AccountPicker";
import type { AccountOption } from "@/lib/account-options";

export interface CashFlowItem {
  id: string;
  type: string;
  category: string | null;
  emoji: string | null;
  title: string;
  amount: number;
  isCompleted: boolean;
  /** 알바 근무지 실수령 동기화 항목 — 수정·삭제는 근무에서만 반영 */
  workplaceId?: string | null;
  /** 월급제 급여면 "1월 급여" — 금액·아이콘만 수정 */
  salaryLabel?: string | null;
  /** 콜대기 수당이면 근무지 id — 금액·아이콘만 수정 */
  allowanceWorkplaceId?: string | null;
  /** 이 예산 월에 매달 반복 중 */
  repeating?: boolean;
  /** 구독에서 자동으로 들어온 항목 */
  fromSubscription?: boolean;
  /** 월급날 보내둘 통장 */
  accountId?: string | null;
  /** 연결한 목표 */
  bucketId?: string | null;
  bucketName?: string | null;
}

/** 저장된 type 이 알 수 없는 값이면 지출로 */
function toSection(type: string): CashFlowSection {
  return (CASHFLOW_SECTIONS as readonly string[]).includes(type) ? (type as CashFlowSection) : "EXPENSE";
}

function initialCategory(item: CashFlowItem | undefined, section: CashFlowSection | null): string | null {
  if (!section || !sectionHasCategories(section)) return null;
  if (item && getCategoryKeys(section).includes(item.category ?? "")) return item.category;
  return getDefaultCategory(section);
}

/** 내역 추가 / 수정 공용 시트. 구분 → 카테고리(분류별 선택지가 3개라 SegmentedControl) → 아이콘(같은 시트 안 step 전환) */
export default function CashFlowFormSheet({
  item,
  monthlyBudgetId,
  canRepeat,
  accounts,
  goals,
  open,
  onClose,
  onDelete,
}: {
  /** 있으면 수정, 없으면 추가 */
  item?: CashFlowItem;
  monthlyBudgetId: string;
  /** 현재 예산 월 이후의 시트 */
  canRepeat: boolean;
  accounts: AccountOption[];
  goals: GoalOption[];
  open: boolean;
  onClose: () => void;
  /** 수정 모드 전용: 확인을 받은 뒤 호출할 삭제 처리 */
  onDelete?: (item: CashFlowItem, scope?: RepeatScope) => Promise<void> | void;
}) {
  const isEdit = !!item;
  const isSalary = !!item?.salaryLabel || !!item?.allowanceWorkplaceId;
  const [pending, startTransition] = useTransition();
  const initialSection = item ? toSection(item.type) : null;
  const [type, setType] = useState<CashFlowSection | null>(initialSection);
  const [category, setCategory] = useState<string | null>(initialCategory(item, initialSection));
  /** 직접 고른 아이콘 저장값. null 이면 자동 */
  const initialIcon = chosenIconKey(item?.emoji) ? item!.emoji : null;
  const [icon, setIcon] = useState<string | null>(initialIcon);
  const { openToast } = useToast();
  const [title, setTitle] = useState(item?.title ?? "");
  const [amount, setAmount] = useState(item ? String(item.amount) : "");
  const [step, setStep] = useState<"form" | "icon" | "scope" | "account" | "goal">("form");
  const [accountId, setAccountId] = useState(item?.accountId ?? null);
  const [bucketId, setBucketId] = useState(item?.bucketId ?? null);
  const [repeat, setRepeat] = useState(!!item?.repeating);
  const [scope, setScope] = useState<RepeatScope>("this");
  /** 범위를 묻는 이유 */
  const [scopeFor, setScopeFor] = useState<"save" | "delete">("save");

  const showAccount = !!type && type !== "INCOME" && !isSalary;
  const showGoal = type === "SAVING" && !item?.workplaceId;
  const goalName =
    goals.find((g) => g.id === bucketId)?.title ?? (bucketId === item?.bucketId ? item?.bucketName ?? null : null);
  const showRepeat = showAccount && canRepeat && !item?.fromSubscription;

  const PreviewIcon = CASHFLOW_ICONS[chosenIconKey(icon) ?? autoIconKey(title, type ?? "EXPENSE")].icon;

  const parsedAmount = parseInt(amount, 10);
  const valid =
    !!type &&
    (!sectionHasCategories(type) || !!category) &&
    !!title.trim() &&
    !!amount.trim() &&
    !isNaN(parsedAmount) &&
    (isEdit ? parsedAmount >= 0 : parsedAmount > 0);

  function resetToInitial() {
    setStep("form");
    setType(initialSection);
    setCategory(initialCategory(item, initialSection));
    setIcon(initialIcon);
    setTitle(item?.title ?? "");
    setAmount(item ? String(item.amount) : "");
    setRepeat(!!item?.repeating);
    setScope("this");
    setAccountId(item?.accountId ?? null);
    setBucketId(item?.bucketId ?? null);
  }

  function handleClose() {
    onClose();
    resetToInitial();
  }

  function handleSectionChange(v: string) {
    const section = v as CashFlowSection;
    setType(section);
    setCategory(getDefaultCategory(section));
  }

  function askScope(reason: "save" | "delete") {
    setScopeFor(reason);
    setScope("this");
    setStep("scope");
  }

  function handleSubmit() {
    if (!valid || !type) return;
    const changed =
      !!item &&
      (type !== initialSection ||
        category !== initialCategory(item, initialSection) ||
        icon !== initialIcon ||
        title.trim() !== item.title ||
        parsedAmount !== item.amount);
    const stopping = showRepeat && !repeat;
    // 지난 달은 묻지 않고, 통장만 바꿀 때도 묻지 않는다
    if (step === "form" && canRepeat && item?.repeating && changed && !stopping && type !== "INCOME") {
      askScope("save");
      return;
    }
    const base = {
      type,
      category: sectionHasCategories(type) ? category : null,
      emoji: icon,
      title: title.trim(),
      amount: parsedAmount,
      repeat: showRepeat ? repeat : undefined,
      accountId: showAccount ? accountId : undefined,
      bucketId: showGoal ? bucketId : undefined,
    };
    startTransition(async () => {
      const data: AddCashFlowData = { ...base, monthlyBudgetId };
      let addedId: string | null = null;
      const ok = await runAction<{ goalSkipped: boolean } | { id: string }>(
        openToast,
        async () => {
          if (item) return updateCashFlow(item.id, step === "scope" ? { ...base, scope } : base);
          const result = await addCashFlow(data);
          if (result.success) addedId = result.data.id;
          return result;
        },
        (result) => ("goalSkipped" in result && result.goalSkipped ? "이미 집행한 저축은 목표에 더하지 않아요" : "저장했어요"),
      );
      if (!ok) return;
      if (addedId) shineNewItems([addedId]);
      if (!item) resetToInitial();
      onClose();
    });
  }

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      hasTextField
      header={
        step !== "form" ? (
          <div className="flex items-center gap-1">
            <IconButton aria-label="뒤로가기" icon={ChevronLeft} variant="clear" iconSize={24} onClick={() => setStep("form")} />
            <BottomSheet.Header>
              {step === "icon" ? "아이콘 선택" : step === "account" ? "통장 선택" : step === "goal" ? "목표 선택" : scopeFor === "save" ? "어디까지 바꿀까요?" : "어디까지 삭제할까요?"}
            </BottomSheet.Header>
          </div>
        ) : (
          <BottomSheet.Header>{isEdit ? "내역 수정" : "새 내역 추가"}</BottomSheet.Header>
        )
      }
      cta={
        step === "form" ? (
          <div className="flex flex-col gap-3">
            <BottomSheet.CTA loading={pending} disabled={!valid} onClick={handleSubmit}>
              저장
            </BottomSheet.CTA>
            {isEdit && item && onDelete && (
              <div className="flex justify-center">
                <TextButton
                  size="small"
                  variant="clear"
                  disabled={pending}
                  style={{ color: "var(--tk-negative)" }}
                  onClick={() => (canRepeat && item.repeating ? askScope("delete") : onDelete(item))}
                >
                  내역 삭제
                </TextButton>
              </div>
            )}
          </div>
        ) : step === "scope" ? (
          scopeFor === "save" ? (
            <BottomSheet.CTA loading={pending} onClick={handleSubmit}>
              저장
            </BottomSheet.CTA>
          ) : (
            <BottomSheet.CTA color="danger" onClick={() => item && onDelete?.(item, scope)}>
              삭제
            </BottomSheet.CTA>
          )
        ) : undefined
      }
    >
      {step === "icon" ? (
        <IconPicker
          value={icon}
          title={title}
          type={type ?? "EXPENSE"}
          onSelect={(value) => {
            setIcon(value);
            setStep("form");
          }}
        />
      ) : step === "account" ? (
        <AccountList
          accounts={accounts}
          value={accountId}
          onSelect={(value) => {
            setAccountId(value);
            setStep("form");
          }}
        />
      ) : step === "goal" ? (
        <GoalList
          goals={goals}
          value={bucketId}
          onSelect={(value) => {
            setBucketId(value);
            setStep("form");
          }}
        />
      ) : step === "scope" ? (
        <div className="flex flex-col gap-3 pb-1 pt-2">
          <SegmentedControl size="large" alignment="fixed" value={scope} onChange={(v) => setScope(v as RepeatScope)} aria-label="적용 범위">
            <SegmentedControl.Item value="this">이번 달만</SegmentedControl.Item>
            <SegmentedControl.Item value="forward">앞으로 계속</SegmentedControl.Item>
          </SegmentedControl>
          <p className="t7 px-1 text-fg-tertiary">
            {scope === "this"
              ? "다른 달은 그대로예요."
              : scopeFor === "save"
                ? "이후 달은 집행 전이고 따로 고치지 않은 항목만 바뀌어요."
                : "반복을 멈추고 이후 달의 집행 전 항목도 지워요."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4 pb-1 pt-2">
          {!isSalary && (
            <SegmentedControl size="large" alignment="fixed" value={type ?? ""} onChange={handleSectionChange} aria-label="구분">
              {CASHFLOW_SECTIONS.map((s) => (
                <SegmentedControl.Item key={s} value={s}>
                  {SECTION_LABELS[s]}
                </SegmentedControl.Item>
              ))}
            </SegmentedControl>
          )}
          {type && sectionHasCategories(type) && (
            <SegmentedControl size="large" alignment="fixed" value={category ?? ""} onChange={setCategory} aria-label="카테고리">
              {getCategoryKeys(type).map((key) => (
                <SegmentedControl.Item key={key} value={key}>
                  {(CATEGORY_LABELS[type] as Record<string, string>)[key]}
                </SegmentedControl.Item>
              ))}
            </SegmentedControl>
          )}
          <ListRow
            withTouchEffect
            withArrow
            border="none"
            horizontalPadding="small"
            className="rounded-control bg-divider"
            onClick={() => setStep("icon")}
            contents={<span className="t5 font-medium text-fg-tertiary">아이콘</span>}
            right={
              <span className="t5 flex items-center gap-2 font-medium text-foreground">
                <PreviewIcon className="h-5 w-5 text-fg-tertiary" aria-hidden />
                {icon ? "" : "자동"}
              </span>
            }
          />
          {!isSalary && (
            <TextField variant="box" label="내역" labelOption="sustain" value={title} onChange={(e) => setTitle(e.target.value)} />
          )}
          <TextField
            variant="box"
            label="금액"
            labelOption="sustain"
            type="text"
            inputMode="numeric"
            format={AMOUNT_INPUT_FORMAT}
            suffix="원"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {showAccount && <AccountField accounts={accounts} value={accountId} onClick={() => setStep("account")} />}
          {showGoal && <GoalField name={goalName} onClick={() => setStep("goal")} />}
          {showRepeat && (
            <ListRow
              border="none"
              horizontalPadding="small"
              className="rounded-control bg-divider"
              contents={<span className="t5 font-medium text-fg-tertiary">매달 반복</span>}
              right={<Switch aria-label="매달 반복" checked={repeat} onCheckedChange={setRepeat} />}
            />
          )}
        </div>
      )}
    </BottomSheet>
  );
}
