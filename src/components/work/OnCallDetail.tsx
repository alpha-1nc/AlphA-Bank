"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { BottomSheet, IconButton, ListRow, TextButton, TextField, useDialog, useToast } from "@/components/ui";
import { addOnCallSupport, deleteOnCallSupport } from "@/actions/onCall.actions";
import { deleteWorkSchedule } from "@/actions/workSchedule.actions";
import { DELETE_CONFIRM_BUTTONS } from "@/components/delete-confirm";
import { formatDays, shortDate } from "@/components/work/schedule-style";
import { formatWon } from "@/lib/format-money";
import { AMOUNT_INPUT_FORMAT } from "@/lib/number-input";
import {
  isBeforeHire,
  nightMinutes,
  nightsOf,
  onCallWindowLabel,
  resolveNight,
  validateSupport,
  type NightValue,
  type StoredNight,
  type Support,
} from "@/lib/oncall-rules";
import { addDays, leaveBalance, type LeaveGrantItem, type ScheduleItem } from "@/lib/work-schedule";

type SupportItem = Support & { id: string; scheduleId: string };
type Typed = { amount?: string; leaveDays?: string };

type Props = {
  open: boolean;
  onClose: () => void;
  onCall: ScheduleItem;
  /** 이 근무지의 모든 지원 기록 */
  supports: SupportItem[];
  nights: StoredNight[];
  schedules: ScheduleItem[];
  grants: LeaveGrantItem[];
  hireDate: string | null;
  today: string;
  onChangeDate: () => void;
};

const supportLabel = (s: Support) =>
  `${shortDate(s.date)} ${s.startTime} ~ ${s.endTime <= s.startTime ? "다음 날 " : ""}${s.endTime}`;

const duration = (minutes: number) =>
  [Math.floor(minutes / 60) && `${Math.floor(minutes / 60)}시간`, minutes % 60 && `${minutes % 60}분`]
    .filter(Boolean)
    .join(" ");

/** 콜대기 상세: 시간, 현장 지원 기록, 보상 */
export default function OnCallDetail(props: Props) {
  const { open, onClose, onCall, supports, nights, onChangeDate } = props;
  const router = useRouter();
  const { openToast } = useToast();
  const { openConfirm } = useDialog();
  const [pending, startTransition] = useTransition();
  const [adding, setAdding] = useState(false);
  const [date, setDate] = useState(onCall.startDate);
  const [startTime, setStartTime] = useState("22:00");
  const [endTime, setEndTime] = useState("23:00");
  /** 직접 고친 값만 담는다 */
  const [typed, setTyped] = useState<Record<string, Typed>>({});

  const mine = supports.filter((s) => s.scheduleId === onCall.id);
  const myNights = Array.from(new Set(mine.flatMap(nightsOf))).sort();

  const draft = { date, startTime, endTime };
  const problem = validateSupport(onCall, draft);
  const beforeHire = isBeforeHire(onCall.startDate, props.hireDate);
  const previews = problem || beforeHire
    ? []
    : nightsOf(draft).map((night) => {
        const all = [...supports, draft];
        const value = resolveNight(night, all, nights.find((n) => n.nightDate === night))!;
        return { night, value, minutes: nightMinutes(night, all) };
      });

  const amountText = (night: string, auto: number) => typed[night]?.amount ?? String(auto);
  const leaveText = (night: string, auto: number) => typed[night]?.leaveDays ?? String(auto);
  const validAmount = (t: string) => /^\d+$/.test(t);
  const validLeave = (t: string) => t.trim() !== "" && Number(t) >= 0 && Number.isInteger(Number(t) * 2);
  const valid =
    !problem &&
    previews.every(
      (p) => validAmount(amountText(p.night, p.value.amount)) && validLeave(leaveText(p.night, p.value.leaveDays))
    );

  /** 지원 기록을 지운 뒤 남는 리프레시 휴가. 휴가가 줄지 않으면 null */
  function remainingAfter(removed: SupportItem[]): number | null {
    if (beforeHire) return null;
    const left = supports.filter((s) => !removed.some((r) => r.id === s.id));
    const lost = Array.from(new Set(removed.flatMap(nightsOf))).reduce((sum, night) => {
      const stored = nights.find((n) => n.nightDate === night);
      return sum + (stored?.leaveDays ?? 0) - (resolveNight(night, left, stored)?.leaveDays ?? 0);
    }, 0);
    if (lost <= 0) return null;
    return leaveBalance("REFRESH", props).remaining - lost;
  }

  const warning = (removed: SupportItem[]) => {
    const remaining = remainingAfter(removed);
    return remaining !== null && remaining < 0
      ? `이미 쓴 휴가라 지우면 남은 리프레시 휴가가 ${formatDays(remaining)}이 돼요.`
      : undefined;
  };

  function run(action: () => Promise<{ success: true } | { success: false; error: string }>, done: () => void) {
    startTransition(async () => {
      const res = await action();
      if (!res.success) return openToast(res.error, { type: "bottom" });
      router.refresh();
      done();
    });
  }

  function handleAdd() {
    const overrides: Record<string, Partial<NightValue>> = {};
    for (const { night } of previews) {
      const t = typed[night];
      if (!t) continue;
      overrides[night] = {
        ...(t.amount !== undefined ? { amount: Number(t.amount) } : {}),
        ...(t.leaveDays !== undefined ? { leaveDays: Number(t.leaveDays) } : {}),
      };
    }
    run(
      () => addOnCallSupport({ ...draft, scheduleId: onCall.id, overrides }),
      () => {
        openToast("지원 기록을 저장했어요", { type: "bottom" });
        setTyped({});
        setAdding(false);
      }
    );
  }

  async function handleDeleteSupport(s: SupportItem) {
    const ok = await openConfirm({
      title: "이 지원 기록을 삭제할까요?",
      description: warning([s]),
      ...DELETE_CONFIRM_BUTTONS,
    });
    if (!ok) return;
    run(
      () => deleteOnCallSupport(s.id),
      () => openToast("지원 기록을 삭제했어요", { type: "bottom" })
    );
  }

  async function handleDeleteOnCall() {
    const ok = await openConfirm({
      title: "이 콜대기를 삭제할까요?",
      description:
        warning(mine) ?? (mine.length > 0 ? "지원 기록과 보상도 함께 없어져요." : undefined),
      ...DELETE_CONFIRM_BUTTONS,
    });
    if (!ok) return;
    run(
      () => deleteWorkSchedule(onCall.id),
      () => {
        openToast("일정을 삭제했어요", { type: "bottom" });
        onClose();
      }
    );
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      hasTextField
      header={
        adding ? (
          <div className="flex items-center gap-1">
            <IconButton aria-label="뒤로가기" icon={ChevronLeft} variant="clear" iconSize={24} onClick={() => setAdding(false)} />
            <BottomSheet.Header>현장 지원 추가</BottomSheet.Header>
          </div>
        ) : (
          <BottomSheet.Header>콜대기</BottomSheet.Header>
        )
      }
      cta={
        adding ? (
          <BottomSheet.CTA loading={pending} disabled={!valid} onClick={handleAdd}>
            저장
          </BottomSheet.CTA>
        ) : (
          <div className="flex flex-col gap-3">
            <BottomSheet.CTA onClick={() => setAdding(true)}>현장 지원 추가</BottomSheet.CTA>
            <div className="flex justify-center gap-6">
              <TextButton size="small" variant="clear" disabled={pending} onClick={onChangeDate}>
                날짜 수정
              </TextButton>
              <TextButton
                size="small"
                variant="clear"
                disabled={pending}
                style={{ color: "var(--tk-negative)" }}
                onClick={handleDeleteOnCall}
              >
                일정 삭제
              </TextButton>
            </div>
          </div>
        )
      }
    >
      {adding ? (
        <div className="flex flex-col gap-4 pb-1 pt-2">
          <TextField
            variant="box"
            label="날짜"
            labelOption="sustain"
            type="date"
            min={onCall.startDate}
            max={addDays(onCall.endDate, 1)}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <TextField variant="box" label="시작 시각" labelOption="sustain" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            <TextField variant="box" label="종료 시각" labelOption="sustain" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          </div>
          {problem ? (
            <p className="t7 text-negative" role="alert">
              {problem}
            </p>
          ) : beforeHire ? (
            <p className="t7 text-fg-tertiary">입사일 전 콜대기라 기록만 남고 보상은 없어요.</p>
          ) : previews.length === 0 ? (
            <p className="t7 text-fg-tertiary">20시~6시에 겹치는 시간이 없어 보상은 없어요.</p>
          ) : (
            previews.map(({ night, value, minutes }) => (
              <div key={night} className="flex flex-col gap-3">
                <p className="t7 numeric text-fg-secondary">
                  {shortDate(night)} 밤 합계 {duration(minutes)}
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <TextField
                    variant="box"
                    label="금액 (세전)"
                    labelOption="sustain"
                    type="text"
                    inputMode="numeric"
                    format={AMOUNT_INPUT_FORMAT}
                    suffix="원"
                    value={amountText(night, value.amount)}
                    onChange={(e) => setTyped((p) => ({ ...p, [night]: { ...p[night], amount: e.target.value } }))}
                  />
                  <TextField
                    variant="box"
                    label="리프레시 휴가"
                    labelOption="sustain"
                    type="text"
                    inputMode="decimal"
                    suffix="일"
                    value={leaveText(night, value.leaveDays)}
                    hasError={!validLeave(leaveText(night, value.leaveDays))}
                    onChange={(e) => setTyped((p) => ({ ...p, [night]: { ...p[night], leaveDays: e.target.value } }))}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4 pb-1 pt-2">
          <p className="t6 numeric rounded-control bg-divider px-4 py-4 text-foreground">{onCallWindowLabel(onCall)}</p>
          {myNights.map((night) => {
            const n = nights.find((x) => x.nightDate === night);
            return (
              n && (
                <p key={night} className="t7 numeric text-fg-secondary">
                  {shortDate(night)} 밤 · {formatWon(n.amount)} · 휴가 {formatDays(n.leaveDays)}
                </p>
              )
            );
          })}
          {mine.length > 0 && (
            <div className="-mx-6 flex flex-col">
              {mine.map((s) => (
                <ListRow
                  key={s.id}
                  border="none"
                  verticalPadding="medium"
                  contents={<ListRow.Texts type="1RowTypeA" top={<span className="numeric">{supportLabel(s)}</span>} />}
                  right={
                    <TextButton size="small" variant="clear" disabled={pending} onClick={() => handleDeleteSupport(s)}>
                      삭제
                    </TextButton>
                  }
                />
              ))}
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
