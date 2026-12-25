export const WORKPLACE_TYPE = {
  PARTTIME: "PARTTIME",
  FULLTIME: "FULLTIME",
  /** 월급제: 등록한 월 실수령액을 예산에 자동 입력 */
  MONTHLY: "MONTHLY",
} as const;

export type WorkplaceTypeValue = (typeof WORKPLACE_TYPE)[keyof typeof WORKPLACE_TYPE];

export function isMonthlyWorkplace(wp: { type?: string | null }): boolean {
  return wp.type === WORKPLACE_TYPE.MONTHLY;
}

export function isFulltimeWorkplace(wp: { type?: string | null }): boolean {
  return wp.type === WORKPLACE_TYPE.FULLTIME;
}
