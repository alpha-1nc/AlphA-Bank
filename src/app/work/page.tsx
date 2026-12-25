import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { normalizeWorkplacesForClient } from "@/lib/workplace-client";
import { WORKPLACE_TYPE } from "@/lib/workplace-type";
import WorkBoardClient from "@/components/work/WorkBoardClient";

export const dynamic = "force-dynamic";

export default async function WorkPage() {
  const userId = await getCurrentUserId();

  const workplaces = normalizeWorkplacesForClient(
    await prisma.workplace.findMany({
      // 월급제는 근무 기록이 없어 급여 계산기에서 고르지 않는다
      where: { userId, type: { not: WORKPLACE_TYPE.MONTHLY } },
      orderBy: { createdAt: "asc" },
    })
  );

  return (
    <WorkBoardClient
      initialWorkplaces={JSON.parse(JSON.stringify(workplaces))}
    />
  );
}
