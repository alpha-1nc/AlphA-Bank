"use client";

import { useRouter } from "next/navigation";
import { Tab, TextButton } from "@/components/ui";
import type { Workplace } from "@/generated/prisma";

type Props = {
  workplaces: Workplace[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** 고를 근무지가 없을 때의 안내 */
  emptyText?: string;
};

/** 보고 있는 근무지를 고르는 탭. 근무지 추가·관리는 설정 화면에서 한다. */
export default function WorkplaceSelector({
  workplaces,
  selectedId,
  onSelect,
  emptyText = "등록된 근무지가 없어요.",
}: Props) {
  const router = useRouter();
  if (workplaces.length === 0) {
    return (
      <div className="rounded-card bg-card p-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <p className="t7 text-fg-tertiary mb-4">
          {emptyText}
        </p>
        <TextButton size="small" variant="arrow" onClick={() => router.push("/settings")}>
          설정으로 이동
        </TextButton>
      </div>
    );
  }

  // 하나뿐이면 고를 것이 없다
  if (workplaces.length === 1) return null;

  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
      <Tab
        size="small"
        fluid
        itemGap={8}
        ariaLabel="근무지"
        onChange={(index) => {
          const w = workplaces[index];
          if (w) onSelect(w.id);
        }}
      >
        {workplaces.map((w) => (
          <Tab.Item key={w.id} selected={selectedId === w.id}>
            {w.isActive ? w.name : `${w.name} (퇴사)`}
          </Tab.Item>
        ))}
      </Tab>
    </div>
  );
}
