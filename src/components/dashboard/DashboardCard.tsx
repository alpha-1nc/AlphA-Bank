import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 키보드로 옮겨 왔을 때의 테두리 */
export const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";

/** 대시보드 카드. href 가 있으면 카드 전체가 링크 */
export default function DashboardCard({
  href,
  className,
  children,
}: {
  href?: string;
  className?: string;
  children: ReactNode;
}) {
  const base = cn("block min-w-0 rounded-card bg-card px-6 py-5 md:flex md:flex-col", className);
  return href ? (
    <Link href={href} className={cn(base, FOCUS_RING)}>
      {children}
    </Link>
  ) : (
    <div className={base}>{children}</div>
  );
}
