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
  salary: number;
  /** 급여통장·생활비 통장이 아닌 통장 */
  others: TransferLine[];
  /** 급여통장에 남길 돈 */
  stays: { amount: number; items: TransferItem[] };
  unassigned: { amount: number; items: TransferItem[] };
  /** 월급에서 다른 통장·남길 돈·미지정을 뺀 값. 음수면 그만큼 월급보다 많다 */
  remainder: number;
  /** 생활비 통장 이체. 급여통장과 같으면 null */
  living: TransferLine | null;
}

const total = (items: TransferItem[]) => items.reduce((sum, i) => sum + i.amount, 0);

export function buildTransferPlan(input: {
  salary: number;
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
  const remainder = salary - others.reduce((s, l) => s + l.amount, 0) - total(staying) - total(unassigned);

  return {
    salary,
    others,
    stays: { amount: total(staying), items: staying },
    unassigned: { amount: total(unassigned), items: unassigned },
    remainder,
    living:
      salaryAccountId === livingAccountId
        ? null
        : {
            accountId: livingAccountId,
            amount: Math.max(0, remainder),
            items: on(livingAccountId),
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

/** 가장 최근에 지급일이 지난(당일 포함) 월급제 급여의 예산 월. 없으면 현재 예산 월 */
export async function getPaydayMonth(userId: string, rule: BudgetRule, now: Date = new Date()): Promise<string> {
  const lines = await prisma.cashFlow.findMany({
    where: { monthlyBudget: { userId }, workplace: { type: WORKPLACE_TYPE.MONTHLY } },
    select: { monthlyBudget: { select: { month: true } }, workplace: { select: { paydayOfMonth: true } } },
  });
  const today = formatKstDateKey(now);
  const paid = lines
    .filter((l) => salaryPaydayKey(l.monthlyBudget.month, l.workplace!.paydayOfMonth, rule) <= today)
    .map((l) => l.monthlyBudget.month)
    .sort();
  return paid[paid.length - 1] ?? getCurrentBudgetMonth(rule, now);
}

async function hasSalary(userId: string, month: string): Promise<boolean> {
  return !!(await prisma.cashFlow.count({
    where: { type: "INCOME", monthlyBudget: { userId, month }, workplace: { type: WORKPLACE_TYPE.MONTHLY } },
  }));
}

/**
 * 월급날 이체에서 고를 수 있는 두 달과 보여줄 달. `requested` 가 두 달 밖이면 기본 달.
 * 기본은 지급일이 지난 달이고, 거기 월급이 없고 다음 달에 있으면 다음 달.
 */
export async function getTransferMonths(
  userId: string,
  rule: BudgetRule,
  requested?: string,
  now: Date = new Date()
): Promise<{ months: [string, string]; month: string }> {
  await addMonthlySalaries(userId, getCurrentBudgetMonth(rule, now), rule, now);
  const paid = await getPaydayMonth(userId, rule, now);
  const next = shiftMonth(paid, 1);
  let month = requested === paid || requested === next ? requested : undefined;
  if (!month) {
    month = paid;
    if (!(await hasSalary(userId, paid))) {
      await addMonthlySalaries(userId, next, rule, now);
      if (await hasSalary(userId, next)) month = next;
    }
  }
  return { months: [paid, next], month };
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
  return { salary: salaryRows.length ? salaryRows.reduce((s, r) => s + r.amount, 0) : null, items };
}

/** 통장이 정해졌고 월급이 있을 때의 이체 계획. 아니면 null */
export async function getTransferPlan(userId: string, month: string, rule: BudgetRule, accountIds: string[]) {
  const [setting, source, checks] = await Promise.all([
    prisma.paydaySetting.findUnique({ where: { userId } }),
    getTransferSource(userId, month, rule),
    prisma.transferCheck.findMany({ where: { userId, budgetMonth: month } }),
  ]);
  const { salaryAccountId, livingAccountId } = setting ?? {};
  if (!salaryAccountId || !livingAccountId || source.salary === null) return null;
  return buildTransferPlan({
    salary: source.salary,
    items: source.items,
    accountIds,
    salaryAccountId,
    livingAccountId,
    checks,
  });
}
