"use client";

import { motion } from "motion/react";
import { SPRING, useAllowMotion } from "@/components/ui/tds-motion";
import { cn } from "@/lib/utils";

/**
 * 완료·선택 동그라미 체크. 안 한 상태는 빈 회색 테두리, 한 상태는 하늘색 채움 + 흰 체크.
 * 보이는 크기는 24px, 누를 수 있는 영역은 44px (바깥 여백을 음수로 둬서 자리는 24px).
 * 누름은 바깥 줄·카드로 전달하지 않는다. 상태는 네이티브 checkbox 가 읽어 준다.
 */
export function CircleCheck({
  checked,
  onCheckedChange,
  disabled = false,
  className,
  "aria-label": ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  "aria-label": string;
}) {
  const allowMotion = useAllowMotion();

  return (
    <motion.label
      whileTap={allowMotion && !disabled ? { scale: 0.9 } : undefined}
      transition={SPRING.press}
      className={cn(
        "relative -m-2.5 flex h-11 w-11 shrink-0 items-center justify-center",
        disabled ? "cursor-default opacity-40" : "cursor-pointer",
        className,
      )}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onCheckedChange(e.target.checked)}
        className="peer absolute inset-0 m-0 cursor-[inherit] opacity-0"
      />
      <span className="pointer-events-none flex h-6 w-6 items-center justify-center rounded-full border-[1.5px] border-fg-disabled bg-card text-transparent transition-colors duration-[120ms] peer-checked:border-primary peer-checked:bg-primary peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-ring/50 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-card">
        <svg width={20} height={20} viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M7 12.5l3.2 3.2L17 9" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </motion.label>
  );
}
