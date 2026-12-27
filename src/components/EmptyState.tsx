import type { ReactNode } from "react";

/** 항목이 하나도 없을 때의 카드 모양 */
export const EMPTY_CARD = "flex flex-col items-center gap-3 rounded-card bg-card px-7 py-7 text-center";

export function EmptyMessage({ children }: { children: ReactNode }) {
  return <p className="t6 mb-1 font-semibold text-fg-secondary">{children}</p>;
}

/** 왜 비어 있는지 한 줄 + 다음에 할 일 */
export default function EmptyState({ message, action }: { message: string; action: ReactNode }) {
  return (
    <div className={EMPTY_CARD}>
      <EmptyMessage>{message}</EmptyMessage>
      {action}
    </div>
  );
}
