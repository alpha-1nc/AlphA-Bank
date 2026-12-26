import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import SubscriptionBoard from "./SubscriptionBoard";
import { getAccountOptions } from "@/lib/account-options";

export const dynamic = "force-dynamic";

export default async function SubscriptionPage() {
  const userId = await getCurrentUserId();
  const [subscriptions, accounts] = await Promise.all([
    prisma.subscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    getAccountOptions(userId),
  ]);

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
    accountId: s.accountId,
  }));

  return (
    <SubscriptionBoard
      subscriptions={subItems}
      accounts={accounts}
      totalMonthly={totalMonthly}
    />
  );
}
