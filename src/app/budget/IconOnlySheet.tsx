"use client";

import { useTransition } from "react";
import { BottomSheet, useToast } from "@/components/ui";
import { updateCashFlowIcon } from "@/app/actions/budget";
import { chosenIconKey } from "@/lib/cashflow-icons";
import { runAction } from "@/lib/run-action";
import IconPicker from "./IconPicker";
import type { CashFlowItem } from "./CashFlowFormSheet";

/** 알바 동기화 수입처럼 금액·제목을 못 바꾸는 항목의 아이콘 전용 시트 */
export default function IconOnlySheet({ item, onClose }: { item: CashFlowItem; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  const { openToast } = useToast();

  function save(choice: string | null) {
    startTransition(async () => {
      if (await runAction(openToast, () => updateCashFlowIcon(item.id, choice), "저장했어요")) onClose();
    });
  }

  return (
    <BottomSheet open onClose={onClose} header={<BottomSheet.Header>아이콘 선택</BottomSheet.Header>}>
      <IconPicker
        value={chosenIconKey(item.emoji) ? item.emoji : null}
        title={item.title}
        type={item.type}
        disabled={pending}
        onSelect={save}
      />
    </BottomSheet>
  );
}
