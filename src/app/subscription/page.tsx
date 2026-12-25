import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { getBudgetRule } from "@/app/actions/settings";
import { getCurrentBudgetMonth } from "@/lib/budget-period";
import SubscriptionBoard from "./SubscriptionBoard";

export const dynamic = "force-dynamic";

export default async function SubscriptionPage() {
  const userId = await getCurrentUserId();
  const [subscriptions, budgetRule] = await Promise.all([
    prisma.subscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    getBudgetRule(),
  ]);

  const currentBudgetMonth = getCurrentBudgetMonth(budgetRule);

  const totalMonthly = subscriptions
    .filter((s) => s.isActive)
    .reduce((sum, s) => sum + s.amount, 0);

  const subItems = subscriptions.map((s) => ({
    id: s.id,
    name: s.name,
    amount: s.amount,
    billingDay: s.billingDay,
    category: s.category,
    isActive: s.isActive,
  }));

  return (
    <SubscriptionBoard
      subscriptions={subItems}
      currentBudgetMonth={currentBudgetMonth}
      totalMonthly={totalMonthly}
    />
  );
}
