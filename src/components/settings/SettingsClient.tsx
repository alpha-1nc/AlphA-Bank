"use client";

import { useState } from "react";
import { Database } from "lucide-react";
import {
  Button,
  ListRow,
  Top,
} from "@/components/ui";
import { exportAllDataCSV } from "@/app/actions/settings";
import type { Workplace } from "@/generated/prisma";
import WorkplaceSettingsCard from "@/components/settings/WorkplaceSettingsCard";
import NotificationSettingsCard, { type NotificationSettingsValues } from "@/components/settings/NotificationSettingsCard";
import SettingsSection, { SettingsIconBox } from "@/components/settings/SettingsSection";
import BudgetStartSettings from "@/components/settings/BudgetStartSettings";
import type { BudgetRule } from "@/lib/budget-period";
import { isPaydayTracked } from "@/lib/retirement";

function downloadCSV(content: string, filename: string) {
  const blob = new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

interface SettingsClientProps {
  budgetRule: BudgetRule;
  initialNotificationSettings: NotificationSettingsValues;
  initialWorkplaces: Workplace[];
  /** 근무 기록이나 예산 항목이 있어 삭제할 수 없는 근무지 */
  lockedWorkplaceIds: string[];
  nextBudgetMonth: string;
  /** 근무지별 첫 콜대기로 계산한 리프레시 첫 지급일 */
  refreshAutoDates: Record<string, string | null>;
}

export default function SettingsClient({
  budgetRule,
  initialNotificationSettings,
  initialWorkplaces,
  lockedWorkplaceIds,
  nextBudgetMonth,
  refreshAutoDates,
}: SettingsClientProps) {
  const [isExporting, setIsExporting] = useState(false);

  async function handleExportCSV() {
    setIsExporting(true);
    try {
      const { accountCSV, cashFlowCSV, bucketListCSV } = await exportAllDataCSV();
      const timestamp = new Date().toISOString().slice(0, 10);
      const combined =
        `# Accounts\n${accountCSV}\n\n# CashFlows\n${cashFlowCSV}\n\n# BucketList\n${bucketListCSV}`;
      downloadCSV(combined, `alphabank-export-${timestamp}.csv`);
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <div className="px-4 py-6 md:p-7 space-y-7 min-h-full max-w-[960px] mx-auto min-w-0 overflow-x-hidden">
      <Top
        className="hidden px-0 md:block"
        upperGap={0}
        lowerGap={0}
        title={<Top.TitleParagraph size={22}>설정</Top.TitleParagraph>}
        subtitleBottom={<Top.SubtitleParagraph size={15}>예산, 알림, 근무지를 관리해요</Top.SubtitleParagraph>}
      />

      <BudgetStartSettings budgetRule={budgetRule} />

      <NotificationSettingsCard
        initialSettings={initialNotificationSettings}
        hasActiveWorkplace={initialWorkplaces.some((w) => isPaydayTracked(w))}
      />

      <WorkplaceSettingsCard
        initialWorkplaces={initialWorkplaces}
        lockedWorkplaceIds={lockedWorkplaceIds}
        nextBudgetMonth={nextBudgetMonth}
        refreshAutoDates={refreshAutoDates}
      />

      {/* 데이터 관리 */}
      <SettingsSection title="데이터 관리">
        <ListRow
          border="none"
          verticalPadding="medium"
          left={
            <SettingsIconBox>
              <Database className="h-5 w-5 text-fg-tertiary" aria-hidden />
            </SettingsIconBox>
          }
          contents={
            <ListRow.Texts type="2RowTypeA" top="CSV로 내려받기" bottom="계좌, 현금흐름, 버킷리스트 전체를 내려받아요" />
          }
          right={
            <Button
              size="small"
              color="light"
              variant="weak"
              display="block"
              loading={isExporting}
              disabled={isExporting}
              onClick={handleExportCSV}
            >
              내려받기
            </Button>
          }
        />
      </SettingsSection>

      <footer className="pt-7 pb-4 text-center space-y-1">
        <p className="st12 numeric text-fg-disabled">v2.0.0</p>
        <p className="st12 text-fg-disabled">© 2026 AlphA Bank. All rights reserved.</p>
        <p className="st12 text-fg-disabled">A subsidiary of AlphA Inc.</p>
      </footer>

    </div>
  );
}
