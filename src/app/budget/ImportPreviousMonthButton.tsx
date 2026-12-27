"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import { importPreviousMonthItems } from "@/app/actions/budget";
import { BottomSheet, Button, ListRow, TextButton, useToast } from "@/components/ui";
import { CircleCheck } from "@/components/CircleCheck";
import type { ImportCandidate } from "@/lib/auto-entries";
import { getCategoryLabel, SECTION_LABELS } from "@/lib/cashflow-categories";
import { formatWon } from "@/lib/format-money";
import { runAction } from "@/lib/run-action";
import { cn } from "@/lib/utils";
import { shineNewItems } from "@/components/shine-new-items";
import CashFlowIcon from "./CashFlowIcon";

interface ImportPreviousMonthButtonProps {
  currentMonth: string;
  candidates: ImportCandidate[];
  /** 빈 예산 안내 안: 주 버튼 모양 */
  primary?: boolean;
}

export function ImportPreviousMonthButton({ currentMonth, candidates, primary = false }: ImportPreviousMonthButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { openToast } = useToast();
  const count = candidates.filter((c) => selected.has(c.id)).length;

  function setChecked(ids: string[], checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function handleOpen() {
    setSelected(new Set());
    setOpen(true);
  }

  function handleImport() {
    startTransition(async () => {
      const ok = await runAction(
        openToast,
        () => importPreviousMonthItems(currentMonth, Array.from(selected)),
        (result) => {
          shineNewItems(result.ids);
          return `${result.added}개 가져왔어요`;
        },
      );
      if (!ok) return;
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <div className={cn("min-w-0", primary && "w-full max-w-[240px]")}>
      <Button
        size="medium"
        color={primary ? "primary" : "light"}
        variant="fill"
        display="block"
        className={primary ? undefined : "bg-border px-2 min-[480px]:w-auto min-[480px]:px-4"}
        onClick={handleOpen}
      >
        <Download className="h-4 w-4 max-[359px]:hidden" aria-hidden />
        지난달에서 가져오기
      </Button>
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        header={<BottomSheet.Header>지난달에서 가져오기</BottomSheet.Header>}
        cta={
          candidates.length > 0 ? (
            <BottomSheet.CTA loading={isPending} disabled={count === 0} onClick={handleImport}>
              {count}개 가져오기
            </BottomSheet.CTA>
          ) : undefined
        }
      >
        {candidates.length === 0 ? (
          <p className="t6 py-6 text-center text-fg-tertiary">가져올 항목이 없어요.</p>
        ) : (
          (["EXPENSE", "SAVING"] as const).map((section) => {
            const items = candidates.filter((c) => c.type === section);
            if (items.length === 0) return null;
            const allChecked = items.every((c) => selected.has(c.id));
            return (
              <div key={section} className="pb-2 pt-2">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="t6 font-bold text-foreground">{SECTION_LABELS[section]}</h3>
                  <TextButton
                    size="small"
                    variant="clear"
                    onClick={() => setChecked(items.map((c) => c.id), !allChecked)}
                  >
                    {allChecked ? "전체 해제" : "전체 선택"}
                  </TextButton>
                </div>
                <div className="-mx-6">
                  {items.map((item) => (
                    <ListRow
                      key={item.id}
                      withTouchEffect
                      border="none"
                      verticalPadding="medium"
                      onClick={() => setChecked([item.id], !selected.has(item.id))}
                      left={<CashFlowIcon stored={item.emoji} title={item.title} type={item.type} />}
                      contents={
                        <ListRow.Texts
                          type="2RowTypeA"
                          className="min-w-0"
                          top={item.title}
                          bottom={
                            <span className="numeric">
                              {[getCategoryLabel(item.type, item.category), formatWon(item.amount)]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          }
                        />
                      }
                      right={
                        <CircleCheck
                          checked={selected.has(item.id)}
                          onCheckedChange={(checked) => setChecked([item.id], checked)}
                          aria-label={`가져오기: ${item.title}`}
                        />
                      }
                    />
                  ))}
                </div>
              </div>
            );
          })
        )}
      </BottomSheet>
    </div>
  );
}
