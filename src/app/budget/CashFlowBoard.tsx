"use client";

import { useState, useTransition } from "react";
import { toggleCashFlow, deleteCashFlow, type RepeatScope } from "@/app/actions/budget";
import { Repeat } from "lucide-react";
import { Button, ListRow, useDialog, useToast } from "@/components/ui";
import { CircleCheck } from "@/components/CircleCheck";
import { CASHFLOW_SECTIONS, SECTION_LABELS, getCategoryLabel, type CashFlowSection } from "@/lib/cashflow-categories";
import { cn } from "@/lib/utils";
import { formatWon } from "@/lib/format-money";
import { executionLabel } from "@/lib/execution-label";
import { SortControl, useSortState, type SortOption } from "@/components/SortControl";
import IconOnlySheet from "./IconOnlySheet";
import CashFlowIcon from "./CashFlowIcon";
import { runAction } from "@/lib/run-action";
import { DELETE_CONFIRM_BUTTONS } from "@/components/delete-confirm";
import CashFlowFormSheet, { type CashFlowItem } from "./CashFlowFormSheet";
import type { AccountOption } from "@/lib/account-options";
import type { GoalOption } from "./GoalPicker";
import { ImportPreviousMonthButton } from "./ImportPreviousMonthButton";
import { EMPTY_CARD, EmptyMessage } from "@/components/EmptyState";
import { emptyBudgetButtons } from "@/lib/empty-budget";
import { budgetMonthName } from "@/lib/budget-period";
import type { ImportCandidate } from "@/lib/auto-entries";

type BudgetSort = "amountDesc" | "amountAsc" | "created";
const SORT_OPTIONS: readonly SortOption<BudgetSort>[] = [
  { value: "amountDesc", label: "금액 큰 순" },
  { value: "amountAsc", label: "금액 작은 순" },
  { value: "created", label: "등록순" },
];

/** 금액 색: 수입만 하늘색, 지출·저축은 기본 글자색 */
const SECTION_COLORS: Record<CashFlowSection, string> = {
  INCOME: "text-primary",
  EXPENSE: "text-foreground",
  SAVING: "text-foreground",
};

const EMPTY_SECTION_TEXT: Record<CashFlowSection, string> = {
  INCOME: "아직 수입이 없어요",
  EXPENSE: "아직 지출이 없어요",
  SAVING: "아직 저축·투자가 없어요",
};

/** 금액 정렬은 동액이면 원래(등록) 순서 유지 — Array.sort 는 stable */
function sortItems(items: CashFlowItem[], sort: BudgetSort): CashFlowItem[] {
  if (sort === "created") return items;
  const dir = sort === "amountDesc" ? -1 : 1;
  return [...items].sort((a, b) => dir * (a.amount - b.amount));
}

/** 예산 항목 한 줄 — 탭하면 수정 모달, 오른쪽 원형 체크로 집행 완료 토글 */
function CashFlowRow({
  item,
  section,
  last,
  pending,
  onEdit,
  onToggle,
}: {
  item: CashFlowItem;
  section: CashFlowSection;
  last: boolean;
  pending: boolean;
  onEdit: () => void;
  onToggle: () => void;
}) {
  const done = item.isCompleted;
  const infoLine = [
    getCategoryLabel(item.type, item.category),
    item.salaryLabel ?? (item.workplaceId ? "알바" : null),
    item.allowanceWorkplaceId ? "세전 예상" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <ListRow
      withTouchEffect
      border={last ? "none" : "indented"}
      verticalPadding="medium"
      className={cn(pending && "opacity-70")}
      /* 알바 동기화 항목은 금액·제목을 근무에서만 수정 → 탭하면 아이콘 전용 시트 */
      onClick={onEdit}
      left={
        <span className={cn("flex", done && "opacity-60")}>
          <CashFlowIcon stored={item.emoji} title={item.title} type={item.type} />
        </span>
      }
      contents={
        <div className="flex min-w-0 items-center gap-3">
          <ListRow.Texts
            type="2RowTypeA"
            className="min-w-0 flex-1"
            top={
              <span className={cn(done && "text-foreground/65")}>
                {item.title}
                {item.repeating && (
                  <Repeat className="ml-1 inline-block h-3.5 w-3.5 align-[-2px] text-fg-tertiary" aria-label="매달 반복" />
                )}
              </span>
            }
            bottom={
              <span className="flex min-w-0 gap-1">
                <span className="shrink-0">{infoLine}</span>
                {item.bucketName && <span className="min-w-0 truncate">· {item.bucketName}</span>}
              </span>
            }
          />
          <ListRow.Texts
            type="Right1RowTypeA"
            className="shrink-0"
            top={
              <span className={cn("numeric", done ? "text-foreground/65" : SECTION_COLORS[section])}>
                {section === "INCOME" && "+"}
                {formatWon(item.amount)}
              </span>
            }
          />
        </div>
      }
      right={
        <CircleCheck checked={done} onCheckedChange={onToggle} aria-label={`집행 완료: ${item.title}`} />
      }
    />
  );
}

interface CashFlowBoardProps {
  monthlyBudgetId: string;
  transactions: CashFlowItem[];
  /** 현재 예산 월 이후면 매달 반복을 켤 수 있다 */
  canRepeat: boolean;
  accounts: AccountOption[];
  /** 연결할 수 있는 목표 */
  goals: GoalOption[];
  /** 예산 월 "YYYY-MM" */
  month: string;
  importCandidates: ImportCandidate[];
}

export function CashFlowBoard({ monthlyBudgetId, transactions, canRepeat, accounts, goals, month, importCandidates }: CashFlowBoardProps) {
  const [adding, setAdding] = useState(false);
  const [editingItem, setEditingItem] = useState<CashFlowItem | null>(null);
  const [iconItem, setIconItem] = useState<CashFlowItem | null>(null);
  const [togglePending, startToggleTransition] = useTransition();
  const { openConfirm } = useDialog();
  const { openToast } = useToast();
  const [sort, setSort] = useSortState("alpha-bank:budget-sort", SORT_OPTIONS);

  function handleToggle(item: CashFlowItem) {
    startToggleTransition(async () => {
      await runAction(openToast, () => toggleCashFlow(item.id, item.isCompleted));
    });
  }

  function handleDelete(id: string, scope?: RepeatScope) {
    startToggleTransition(async () => {
      if (await runAction(openToast, () => deleteCashFlow(id, scope), "삭제했어요")) setEditingItem(null);
    });
  }

  function handleEdit(item: CashFlowItem) {
    if (item.workplaceId && !item.salaryLabel) setIconItem(item);
    else setEditingItem(item);
  }

  /** 범위를 골라서 온 반복 항목은 그 선택이 곧 확인이다 */
  async function handleDeleteWithConfirm(item: CashFlowItem, scope?: RepeatScope) {
    if (!scope) {
      const ok = await openConfirm({
        title: `"${item.title}" 내역을 삭제할까요?`,
        ...DELETE_CONFIRM_BUTTONS,
      });
      if (!ok) return;
    }
    handleDelete(item.id, scope);
  }

  const grouped = CASHFLOW_SECTIONS.map((t) => ({
    type: t,
    label: SECTION_LABELS[t],
    // 서버가 createdAt 오름차순으로 내려주므로 filter 결과 순서 = 등록순. 완료 여부는 정렬에 반영하지 않음
    items: sortItems(transactions.filter((c) => c.type === t), sort),
  }));

  // 비어 있으면 버튼이 위 도구 줄 대신 안내 카드에 놓인다 (두 번 보이지 않게)
  const empty = transactions.length === 0;
  const emptyButtons = emptyBudgetButtons(importCandidates.length);
  const importFirst = empty && emptyButtons[0] === "import";

  const addButton = (
    <Button
      key="add"
      size="medium"
      color={importFirst ? "light" : "primary"}
      variant="fill"
      display="block"
      className={
        empty
          ? cn("max-w-[240px]", importFirst && "bg-border")
          : "px-2 min-[480px]:w-auto min-[480px]:px-4"
      }
      onClick={() => setAdding(true)}
    >
      새 내역 추가
    </Button>
  );
  // key 를 고정해 빈 상태에서 가져와도 가져오기 시트가 새로 만들어지지 않는다
  const importButton =
    !empty || emptyButtons.includes("import") ? (
      <ImportPreviousMonthButton key="import" currentMonth={month} candidates={importCandidates} primary={empty} />
    ) : null;

  return (
    <div className="space-y-7">
      {/* 480px 미만: 두 버튼을 같은 너비로 한 줄, 정렬은 아래 오른쪽 */}
      <div
        className={
          empty ? EMPTY_CARD : "grid grid-cols-2 gap-x-2 gap-y-3 min-[480px]:flex min-[480px]:items-center"
        }
      >
        {empty && <EmptyMessage>아직 {budgetMonthName(month)}이 없어요</EmptyMessage>}
        {importFirst ? [importButton, addButton] : [addButton, importButton]}
        {!empty && (
          <div className="col-span-2 justify-self-end min-[480px]:ml-auto">
            <SortControl value={sort} options={SORT_OPTIONS} onChange={setSort} />
          </div>
        )}
      </div>
      <CashFlowFormSheet
        monthlyBudgetId={monthlyBudgetId}
        canRepeat={canRepeat}
        accounts={accounts}
        goals={goals}
        open={adding}
        onClose={() => setAdding(false)}
      />
      {!empty && (
        <div className="space-y-7">
          {grouped.map(({ type: groupType, label, items }) => (
            <div key={groupType} className="flex flex-col gap-3">
              <div className="flex items-baseline gap-2">
                <h3 className="t5 font-bold text-foreground">{label}</h3>
                <span className="t7 numeric text-fg-tertiary">
                  {groupType === "INCOME" ? items.length : executionLabel(items.length, items.filter((c) => c.isCompleted).length)}
                </span>
              </div>
              {items.length === 0 ? (
                <div className="rounded-card bg-card px-4 py-6 text-center">
                  <p className="t7 text-fg-tertiary">{EMPTY_SECTION_TEXT[groupType]}</p>
                </div>
              ) : (
                <div className="overflow-hidden rounded-card bg-card">
                  {items.map((item, i) => (
                    <div key={item.id} data-item-id={item.id}>
                      <CashFlowRow
                        item={item}
                        section={groupType}
                        last={i === items.length - 1}
                        pending={togglePending}
                        onEdit={() => handleEdit(item)}
                        onToggle={() => handleToggle(item)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {iconItem && <IconOnlySheet key={iconItem.id} item={iconItem} onClose={() => setIconItem(null)} />}

      {editingItem && (
        <CashFlowFormSheet
          key={editingItem.id}
          item={editingItem}
          monthlyBudgetId={monthlyBudgetId}
          canRepeat={canRepeat}
          accounts={accounts}
          goals={goals}
          open
          onClose={() => setEditingItem(null)}
          onDelete={handleDeleteWithConfirm}
        />
      )}
    </div>
  );
}
