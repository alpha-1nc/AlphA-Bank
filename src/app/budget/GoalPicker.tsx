"use client";

import { Check } from "lucide-react";
import { ListRow } from "@/components/ui";

export interface GoalOption {
  id: string;
  title: string;
}

/** 시트 안에서 목표 선택 step 을 여는 줄 */
export function GoalField({ name, onClick }: { name: string | null; onClick: () => void }) {
  return (
    <ListRow
      withTouchEffect
      withArrow
      border="none"
      horizontalPadding="small"
      className="rounded-control bg-divider"
      onClick={onClick}
      contents={<span className="t5 whitespace-nowrap font-medium text-fg-tertiary">연결할 목표</span>}
      right={<span className="t5 block max-w-[10rem] truncate font-medium text-foreground">{name ?? "선택 안 함"}</span>}
    />
  );
}

/** 목표 목록. 시트 본문에서 쓴다 */
export function GoalList({
  goals,
  value,
  onSelect,
}: {
  goals: GoalOption[];
  value: string | null;
  onSelect: (id: string | null) => void;
}) {
  const check = <Check className="h-5 w-5 text-primary" aria-hidden />;
  return (
    <div className="-mx-6 flex flex-col">
      <ListRow
        withTouchEffect
        border="none"
        verticalPadding="medium"
        contents={<ListRow.Texts type="1RowTypeA" top="선택 안 함" />}
        right={value === null ? check : undefined}
        onClick={() => onSelect(null)}
      />
      {goals.length === 0 && (
        <p className="t6 px-6 py-6 text-center text-fg-tertiary">머니버킷에서 목표를 먼저 추가해 주세요.</p>
      )}
      {goals.map((g) => (
        <ListRow
          key={g.id}
          withTouchEffect
          border="none"
          verticalPadding="medium"
          contents={<ListRow.Texts type="1RowTypeA" className="min-w-0" top={<span className="block truncate">{g.title}</span>} />}
          right={g.id === value ? check : undefined}
          onClick={() => onSelect(g.id)}
        />
      ))}
    </div>
  );
}
