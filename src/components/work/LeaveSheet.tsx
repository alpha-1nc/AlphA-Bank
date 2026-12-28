"use client";

import { DELETE_CONFIRM_BUTTONS } from "@/components/delete-confirm";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import {
  BottomSheet,
  IconButton,
  ListRow,
  SegmentedControl,
  TextButton,
  TextField,
  useDialog,
  useToast,
} from "@/components/ui";
import { addLeaveGrant, deleteLeaveGrant } from "@/actions/workSchedule.actions";
import { formatDays } from "@/components/work/schedule-style";
import {
  LEAVE_LABEL,
  type LeaveBalance,
  type LeaveGrantItem,
  type LeaveKind,
} from "@/lib/work-schedule";

type Props = {
  open: boolean;
  onClose: () => void;
  workplaceId: string;
  kind: LeaveKind;
  balance: LeaveBalance;
  hasHireDate: boolean;
  today: string;
  grants: LeaveGrantItem[];
};

const signed = (n: number) => (n > 0 ? `+${formatDays(n)}` : formatDays(n));

/** 받은 이유 */
const SOURCE_LABEL: Record<string, string> = { PERIODIC: "정기 지급", NIGHT: "야간 지원" };

/** 열 때마다 부모가 key 를 바꿔 새로 마운트한다 */
export default function LeaveSheet({
  open,
  onClose,
  workplaceId,
  kind,
  balance,
  hasHireDate,
  today,
  grants,
}: Props) {
  const router = useRouter();
  const { openToast } = useToast();
  const { openConfirm } = useDialog();
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<"summary" | "add">("summary");
  const [sign, setSign] = useState("plus");
  const [days, setDays] = useState("1");
  const [grantedDate, setGrantedDate] = useState(today);

  const amount = Number(days);
  const validDays = amount > 0 && Number.isInteger(amount * 2);
  const records = grants
    .filter((g) => g.kind === kind)
    .sort((a, b) => b.grantedDate.localeCompare(a.grantedDate));

  function handleAdd() {
    startTransition(async () => {
      const res = await addLeaveGrant({
        workplaceId,
        kind,
        days: sign === "minus" ? -amount : amount,
        grantedDate,
      });
      if (res.success) {
        openToast("받은 기록을 추가했어요", { type: "bottom" });
        router.refresh();
        setStep("summary");
      } else {
        openToast(res.error, { type: "bottom" });
      }
    });
  }

  async function handleDelete(id: string) {
    const ok = await openConfirm({
      title: "이 받은 기록을 삭제할까요?",
      ...DELETE_CONFIRM_BUTTONS,
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await deleteLeaveGrant(id);
      if (res.success) router.refresh();
      else openToast(res.error, { type: "bottom" });
    });
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      hasTextField
      header={
        step === "add" ? (
          <div className="flex items-center gap-1">
            <IconButton aria-label="뒤로가기" icon={ChevronLeft} variant="clear" iconSize={24} onClick={() => setStep("summary")} />
            <BottomSheet.Header>받은 기록 추가</BottomSheet.Header>
          </div>
        ) : (
          <BottomSheet.Header>{LEAVE_LABEL[kind]}</BottomSheet.Header>
        )
      }
      cta={
        step === "add" ? (
          <BottomSheet.CTA loading={pending} disabled={!validDays || !grantedDate} onClick={handleAdd}>
            추가
          </BottomSheet.CTA>
        ) : (
          <BottomSheet.CTA onClick={() => setStep("add")}>받은 기록 추가</BottomSheet.CTA>
        )
      }
    >
      {step === "add" ? (
        <div className="flex flex-col gap-4 pb-1 pt-2">
          <SegmentedControl size="large" alignment="fixed" value={sign} onChange={setSign} aria-label="기록 방식">
            <SegmentedControl.Item value="plus">받음</SegmentedControl.Item>
            <SegmentedControl.Item value="minus">정정(차감)</SegmentedControl.Item>
          </SegmentedControl>
          <TextField
            variant="box"
            label="일수"
            labelOption="sustain"
            type="text"
            inputMode="decimal"
            suffix="일"
            value={days}
            hasError={!!days && !validDays}
            help={days && !validDays ? "0.5일 단위로 입력해 주세요." : undefined}
            onChange={(e) => setDays(e.target.value)}
          />
          <TextField
            variant="box"
            label="받은 날짜"
            labelOption="sustain"
            type="date"
            value={grantedDate}
            onChange={(e) => setGrantedDate(e.target.value)}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4 pb-1 pt-2">
          <dl className="flex flex-col gap-3 rounded-control bg-divider px-4 py-4">
            {(
              [
                ["받은 일수", balance.granted],
                ["사용 일수", balance.used],
                ["남은 일수", balance.remaining],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex items-center justify-between">
                <dt className="t6 text-fg-tertiary">{label}</dt>
                <dd className={`t5 numeric font-bold ${value < 0 ? "text-negative" : "text-foreground"}`}>
                  {formatDays(value)}
                </dd>
              </div>
            ))}
          </dl>
          {balance.remaining < 0 && (
            <p className="t7 text-negative">받은 일수보다 많이 썼어요. 받은 기록을 확인해 주세요.</p>
          )}
          {kind === "ANNUAL" && (
            <p className="t7 text-fg-tertiary">
              {hasHireDate
                ? `입사 1년 전까지 자동으로 쌓인 ${formatDays(balance.auto)}이 포함돼 있어요.`
                : "설정에서 입사일을 등록하면 연차가 자동으로 쌓여요."}
            </p>
          )}
          <div className="-mx-6 flex flex-col">
            {records.length === 0 ? (
              <p className="t7 px-6 py-3 text-center text-fg-tertiary">받은 기록이 없어요.</p>
            ) : (
              records.map((g) => (
                <ListRow
                  key={g.id}
                  border="none"
                  verticalPadding="medium"
                  contents={
                    <ListRow.Texts
                      type="2RowTypeA"
                      top={<span className="numeric">{signed(g.days)}</span>}
                      bottom={
                        <span className="numeric">
                          {g.grantedDate.replaceAll("-", ".")} · {SOURCE_LABEL[g.source ?? ""] ?? "직접 추가"}
                        </span>
                      }
                    />
                  }
                  right={
                    g.source ? undefined : (
                      <TextButton size="small" variant="clear" disabled={pending} onClick={() => handleDelete(g.id)}>
                        삭제
                      </TextButton>
                    )
                  }
                />
              ))
            )}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
