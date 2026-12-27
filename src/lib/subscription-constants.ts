import { Briefcase, Cloud, Gamepad2, Music, Sparkles, Tv, type LucideIcon } from "lucide-react";

export const SUBSCRIPTION_CATEGORIES = [
  "스트리밍",
  "AI",
  "음악",
  "생산성",
  "클라우드",
  "게임",
  "기타",
] as const;

export type SubscriptionCategory = (typeof SUBSCRIPTION_CATEGORIES)[number];

/** 카테고리별 아이콘 (매핑에 없으면 Repeat) */
export const SUBSCRIPTION_CATEGORY_ICONS: Record<string, LucideIcon> = {
  스트리밍: Tv,
  AI: Sparkles,
  음악: Music,
  생산성: Briefcase,
  클라우드: Cloud,
  게임: Gamepad2,
};
