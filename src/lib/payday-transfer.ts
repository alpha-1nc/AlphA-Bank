/** 월급날 이체: 보여줄 예산 월과 통장별 금액 */
import { subscriptionBillingDate } from "@/lib/auto-entries";
import { getCurrentBudgetMonth, shiftMonth, type BudgetRule } from "@/lib/budget-period";
import { formatKstDateKey } from "@/lib/kst-date-key";
import { addMonthlySalaries } from "@/lib/monthly-salary";
import { salaryPaydayKey } from "@/lib/payday";
import { prisma } from "@/lib/prisma";
import { WORKPLACE_TYPE } from "@/lib/workplace-type";

export interface TransferItem {
  id: string;
  type: string;
  emoji: string | null;
  title: string;
  amount: number;
  accountId: string | null;
  /** 구독 항목의 결제일 "YYYY-MM-DD" */
  billingDate: string | null;
}

export interface TransferLine {
  accountId: string;
  amount: number;
  items: TransferItem[];
  /** 체크할 때 저장한 금액. 체크한 적 없으면 null */
  checkedAmount: number | null;
}

export interface TransferPlan {
  /** 월급 항목이 없는 달은 null. 이때 생활비 금액은 계산하지 않는다 */
  salary: number | null;
  /** `salary` 에 콜대기 수당이 있으면 나눠 보여줄 두 금액 */
  salaryParts?: { salary: number; allowance: number };
  /** 급여통장·생활비 통장이 아닌 통장 */
  others: TransferLine[];
  /** 급여통장에 남길 돈 */
  stays: { amount: number; items: TransferItem[] };
  unassigned: { amount: number; items: TransferItem[] };
  /** 월급에서 다른 통장·남길 돈·미지정을 뺀 값. 음수면 그만큼 월급보다 많다. 월급이 없으면 null */
  remainder: number | null;
  /** 생활비 통장 이체. 급여통장과 같으면 null. 월급이 없으면 연결된 항목의 합계이고, 항목이 없으면 null */
  living: TransferLine | null;
}

const total = (items: TransferItem[]) => items.reduce((sum, i) => sum + i.amount, 0);

export function buildTransferPlan(input: {
  salary: number | null;
  /** `salary` 안의 콜대기 수당 */
  allowance?: number;
  items: TransferItem[];
  /** 화면에 보일 순서의 계좌 id */
  accountIds: string[];
  salaryAccountId: string;
  livingAccountId: string;
  checks: { accountId: string; amount: number }[];
}): TransferPlan {
  const { salary, items, accountIds, salaryAccountId, livingAccountId, checks } = input;
  const on = (id: string) => items.filter((i) => i.accountId === id);
  const checked = (id: string) => checks.find((c) => c.accountId === id)?.amount ?? null;

  const others = accountIds
    .filter((id) => id !== salaryAccountId && id !== livingAccountId)
    .map((id) => ({ accountId: id, items: on(id), amount: total(on(id)), checkedAmount: checked(id) }))
    // 항목이 다 빠져도 체크했던 통장은 더 보낸 금액을 알려준다
    .filter((l) => l.items.length > 0 || l.checkedAmount !== null);
  const staying = on(salaryAccountId);
  const unassigned = items.filter((i) => !i.accountId || !accountIds.includes(i.accountId));
  const remainder =
    salary === null ? null : salary - others.reduce((s, l) => s + l.amount, 0) - total(staying) - total(unassigned);
  const livingItems = on(livingAccountId);

  return {
    salary,
    ...(input.allowance && salary !== null
      ? { salaryParts: { salary: salary - input.allowance, allowance: input.allowance } }
      : {}),
    others,
    stays: { amount: total(staying), items: staying },
    unassigned: { amount: total(unassigned), items: unassigned },
    remainder,
    living:
      salaryAccountId === livingAccountId || (remainder === null && livingItems.length === 0)
        ? null
        : {
            accountId: livingAccountId,
            amount: remainder === null ? total(livingItems) : Math.max(0, remainder),
            items: livingItems,
            checkedAmount: checked(livingAccountId),
          },
  };
}

/** 체크한 뒤 달라진 금액 안내. 그대로거나 체크한 적 없으면 null */
export function transferChange(line: Pick<TransferLine, "amount" | "checkedAmount">): string | null {
  if (line.checkedAmount === null || line.checkedAmount === line.amount) return null;
  const diff = line.amount - line.checkedAmount;
  return `${Math.abs(diff).toLocaleString("ko-KR")}원 더 ${diff > 0 ? "보내야 해요" : "보냈어요"}`;
}

/** 지급일이 지난(당일 포함) 가장 최근 월급제 급여의 예산 월. 없으면 null */
export async function getPaidSalaryMonth(userId: string, rule: BudgetRule, now: Date = new Date()): Promise<string | null> {
  const lines = await prisma.cashFlow.findMany({
    where: { type: "INCOME", monthlyBudget: { userId }, workplace: { type: WORKPLACE_TYPE.MONTHLY } },
    select: { monthlyBudget: { select: { month: true } }, workplace: { select: { paydayOfMonth: true } } },
  });
  const today = formatKstDateKey(now);
  const paid = lines
    .filter((l) => salaryPaydayKey(l.monthlyBudget.month, l.workplace!.paydayOfMonth, rule) <= today)
    .map((l) => l.monthlyBudget.month)
    .sort();
  return paid[paid.length - 1] ?? null;
}

/**
 * 월급날 이체에서 고를 수 있는 달(오름차순)과 보여줄 달.
 * 기본은 현재 예산 월이고, `requested`(알림·대시보드 할 일)가 고를 수 있는 달이면 그 달.
 * 최근 지급된 월급이 지난 예산 월이면 그 달도 고를 수 있다.
 */
export async function getTransferMonths(
  userId: string,
  rule: BudgetRule,
  requested?: string,
  now: Date = new Date()
): Promise<{ months: string[]; month: string }> {
  const current = getCurrentBudgetMonth(rule, now);
  await addMonthlySalaries(userId, current, rule, now);
  const paid = await getPaidSalaryMonth(userId, rule, now);
  const months = [...(paid && paid < current ? [paid] : []), current, shiftMonth(current, 1)];
  return { months, month: requested && months.includes(requested) ? requested : current };
}

/** 예산 월의 지출·저축 항목과 월급. 월급 항목이 없으면 salary 는 null */
export async function getTransferSource(userId: string, month: string, rule: BudgetRule) {
  const [rows, subs] = await Promise.all([
    prisma.cashFlow.findMany({
      where: { monthlyBudget: { userId, month } },
      include: { workplace: { select: { type: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.subscription.findMany({ where: { userId }, select: { id: true, billingDay: true } }),
  ]);
  const salaryRows = rows.filter((r) => r.type === "INCOME" && r.workplace?.type === WORKPLACE_TYPE.MONTHLY);
  const items: TransferItem[] = rows
    .filter((r) => r.type === "EXPENSE" || r.type === "SAVING")
    .map((r) => {
      const sub = subs.find((s) => s.id === r.subscriptionId);
      return {
        id: r.id,
        type: r.type,
        emoji: r.emoji,
        title: r.title,
        amount: r.amount,
        accountId: r.accountId,
        billingDate: sub
          ? subscriptionBillingDate({ billingDay: sub.billingDay, createdAt: new Date(0) }, month, rule)
          : null,
      };
    });
  const sum = (list: typeof rows) => list.reduce((s, r) => s + r.amount, 0);
  const allowance = sum(rows.filter((r) => r.type === "INCOME" && r.allowanceWorkplaceId));
  // 월급 항목이 없는 달은 수당만으로 생활비를 계산하지 않는다
  return { salary: salaryRows.length ? sum(salaryRows) + allowance : null, allowance, items };
}

/** 통장이 정해졌을 때의 이체 계획. 아니면 null */
export async function getTransferPlan(userId: string, month: string, rule: BudgetRule, accountIds: string[]) {
  const [setting, source, checks] = await Promise.all([
    prisma.paydaySetting.findUnique({ where: { userId } }),
    getTransferSource(userId, month, rule),
    prisma.transferCheck.findMany({ where: { userId, budgetMonth: month } }),
  ]);
  const { salaryAccountId, livingAccountId } = setting ?? {};
  if (!salaryAccountId || !livingAccountId) return null;
  return buildTransferPlan({
    salary: source.salary,
    allowance: source.allowance,
    items: source.items,
    accountIds,
    salaryAccountId,
    livingAccountId,
    checks,
  });
}

/** 아직 보낼 돈이 있는 통장 수. 체크한 뒤 금액이 늘어난 통장도 센다 */
export function countTransfersToSend(plan: TransferPlan): number {
  return [...plan.others, ...(plan.living ? [plan.living] : [])].filter((l) => l.amount > (l.checkedAmount ?? 0)).length;
}

/** 화면에서 체크된 모양: 지금 금액 그대로 체크했다 */
export function isTransferChecked(line: Pick<TransferLine, "amount" | "checkedAmount">): boolean {
  return line.checkedAmount === line.amount;
}

/** 체크가 있는 통장이 모두 체크된 모양이면 true. 통장 미지정 항목이 남아 있으면 false */
export function isTransferComplete(plan: TransferPlan): boolean {
  // 월급보다 많은 달의 생활비 줄은 체크가 없어 세지 않는다
  const living = plan.living && !(plan.remainder !== null && plan.remainder < 0) ? [plan.living] : [];
  const lines = [...plan.others, ...living];
  return lines.length > 0 && lines.every(isTransferChecked) && plan.unassigned.items.length === 0;
}

/** 가장 최근 지급된 월급의 이체 중 남은 것. 지급된 월급이 없거나, 통장을 안 정했거나, 다 보냈으면 null */
export async function getTransferTodo(
  userId: string,
  rule: BudgetRule,
  accountIds: string[],
  now: Date = new Date()
): Promise<{ month: string; count: number } | null> {
  const month = await getPaidSalaryMonth(userId, rule, now);
  if (!month) return null;
  const plan = await getTransferPlan(userId, month, rule, accountIds);
  const count = plan ? countTransfersToSend(plan) : 0;
  return count > 0 ? { month, count } : null;
}
