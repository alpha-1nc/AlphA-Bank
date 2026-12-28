"use client";

import { DELETE_CONFIRM_BUTTONS } from "@/components/delete-confirm";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  BottomSheet,
  ListRow,
  SegmentedControl,
  TextButton,
  TextField,
  useDialog,
  useToast,
} from "@/components/ui";
import { deleteWorkSchedule, saveWorkSchedule } from "@/actions/workSchedule.actions";
import { formatDays, rangeLabel, SCHEDULE_COLOR, SCHEDULE_TYPES, shortDate } from "@/components/work/schedule-style";
import { cn } from "@/lib/utils";
import { getHolidayName } from "@/lib/holidays-kr";
import OnCallDetail from "@/components/work/OnCallDetail";
import {
  findOnCallOverlap,
  onCallDates,
  onCallWindowLabel,
  refreshRestriction,
  type StoredNight,
  type Support,
} from "@/lib/oncall-rules";
import {
  findVacationOverlap,
  LEAVE_LABEL,
  leaveBalance,
  leaveKindOf,
  SCHEDULE_LABEL,
  SCHEDULE_TYPE,
  usedDays,
  validateSchedule,
  type LeaveGrantItem,
  type ScheduleItem,
  type ScheduleType,
} from "@/lib/work-schedule";

/** 일정 한 줄. 날짜 시트와 달력 아래 목록이 함께 쓴다 */
export function ScheduleRow({
  item,
  onClick,
  horizontalPadding,
  border = "none",
}: {
  item: ScheduleItem;
  onClick: () => void;
  horizontalPadding?: "small";
  border?: "indented" | "none";
}) {
  const type = item.type as ScheduleType;
  const used = usedDays(item);
  return (
    <ListRow
      withTouchEffect
      withArrow
      border={border}
      verticalPadding="medium"
      horizontalPadding={horizontalPadding}
      onClick={onClick}
      left={<span className={cn("h-3 w-3 rounded-full", SCHEDULE_COLOR[type])} aria-hidden />}
      contents={
        <ListRow.Texts
          type="2RowTypeA"
          top={SCHEDULE_LABEL[type]}
          bottom={
            <span className="numeric">
              {type === SCHEDULE_TYPE.ONCALL
                ? onCallWindowLabel(item)
                : rangeLabel(item.startDate, item.endDate)}
              {leaveKindOf(type) && ` · ${formatDays(used)} 사용`}
            </span>
          }
        />
      }
    />
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  workplaceId: string;
  hireDate: string | null;
  today: string;
  /** 누른 날 */
  date: string;
  /** 달력 아래 목록에서 눌렀을 때 바로 수정할 일정 */
  editing?: ScheduleItem;
  schedules: ScheduleItem[];
  grants: LeaveGrantItem[];
  supports: (Support & { id: string; scheduleId: string })[];
  nights: StoredNight[];
};

/** 열 때마다 부모가 key 를 바꿔 새로 마운트한다 */
export default function ScheduleSheet({
  open,
  onClose,
  workplaceId,
  hireDate,
  today,
  date,
  editing,
  schedules,
  grants,
  supports,
  nights,
}: Props) {
  const router = useRouter();
  const { openToast } = useToast();
  const { openConfirm } = useDialog();
  const [pending, startTransition] = useTransition();

  const onDay = schedules.filter((s) => s.startDate <= date && s.endDate >= date);
  const [step, setStep] = useState<"list" | "form" | "oncall">(
    editing?.type === SCHEDULE_TYPE.ONCALL ? "oncall" : !editing && onDay.length > 0 ? "list" : "form"
  );
  const [editId, setEditId] = useState(editing?.id);
  const [type, setType] = useState<ScheduleType>((editing?.type as ScheduleType) ?? SCHEDULE_TYPE.ANNUAL);
  const [startDate, setStartDate] = useState(editing?.startDate ?? date);
  const [endDate, setEndDate] = useState(editing?.endDate ?? date);
  const [refreshHalf, setRefreshHalf] = useState(!!editing?.isHalf);

  const isRefresh = type === SCHEDULE_TYPE.REFRESH;
  const isOnCall = type === SCHEDULE_TYPE.ONCALL;
  const isHalf = type === SCHEDULE_TYPE.HALF || (isRefresh && refreshHalf);
  const current = schedules.find((s) => s.id === editId);
  // 콜대기 기간은 고른 날로 정한다. 날짜를 바꾸지 않은 기존 콜대기는 그대로
  const onCallRange =
    current?.type === SCHEDULE_TYPE.ONCALL && current.startDate === startDate
      ? { startDate: current.startDate, endDate: current.endDate }
      : onCallDates(startDate || date);
  const draft = {
    id: editId,
    type,
    isHalf: isRefresh && refreshHalf,
    startDate,
    endDate: isOnCall ? onCallRange.endDate : isHalf ? startDate : endDate,
    ...(isOnCall && startDate ? { startDate: onCallRange.startDate } : {}),
  };
  const invalid = validateSchedule(draft);
  const overlap = invalid ? null : findVacationOverlap(draft, schedules);
  const problem =
    invalid ??
    (isRefresh ? refreshRestriction(draft.startDate, draft.endDate) : null) ??
    (isOnCall && findOnCallOverlap(draft, schedules) ? "이미 있는 콜대기와 겹쳐요." : null) ??
    (overlap ? `이미 있는 ${SCHEDULE_LABEL[overlap.type as ScheduleType]} 일정과 겹쳐요.` : null);

  const kind = leaveKindOf(type);
  const after =
    kind && !problem
      ? leaveBalance(kind, {
          hireDate,
          today,
          grants,
          schedules: [...schedules.filter((s) => s.id !== editId), draft],
        }).remaining
      : null;

  function edit(s: ScheduleItem | null) {
    setEditId(s?.id);
    setType((s?.type as ScheduleType) ?? SCHEDULE_TYPE.ANNUAL);
    setStartDate(s?.startDate ?? date);
    setEndDate(s?.endDate ?? date);
    setRefreshHalf(!!s?.isHalf);
    setStep(s?.type === SCHEDULE_TYPE.ONCALL ? "oncall" : "form");
  }

  function finish(message: string) {
    openToast(message, { type: "bottom" });
    router.refresh();
    onClose();
  }

  function handleSave() {
    startTransition(async () => {
      // 콜대기는 서버가 고른 날로 기간을 정한다
      const res = await saveWorkSchedule({ ...draft, workplaceId });
      if (res.success) finish("일정을 저장했어요");
      else openToast(res.error, { type: "bottom" });
    });
  }

  async function handleDelete() {
    if (!editId) return;
    const ok = await openConfirm({
      title: "이 일정을 삭제할까요?",
      ...DELETE_CONFIRM_BUTTONS,
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await deleteWorkSchedule(editId);
      if (res.success) finish("일정을 삭제했어요");
      else openToast(res.error, { type: "bottom" });
    });
  }

  if (step === "oncall" && current) {
    return (
      <OnCallDetail
        open={open}
        onClose={onClose}
        onCall={current}
        supports={supports}
        nights={nights}
        schedules={schedules}
        grants={grants}
        hireDate={hireDate}
        today={today}
        onChangeDate={() => setStep("form")}
      />
    );
  }

  const holiday = getHolidayName(date);
  const dayTitle = holiday ? `${shortDate(date)} · ${holiday}` : shortDate(date);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      hasTextField
      header={
        <BottomSheet.Header>
          {step === "list" ? dayTitle : editId ? "일정 수정" : "일정 추가"}
        </BottomSheet.Header>
      }
      cta={
        step === "list" ? (
          <BottomSheet.CTA onClick={() => edit(null)}>새 일정 추가</BottomSheet.CTA>
        ) : (
          <div className="flex flex-col gap-3">
            <BottomSheet.CTA loading={pending} disabled={!!problem} onClick={handleSave}>
              저장
            </BottomSheet.CTA>
            {editId && (
              <div className="flex justify-center">
                <TextButton
                  size="small"
                  variant="clear"
                  disabled={pending}
                  style={{ color: "var(--tk-negative)" }}
                  onClick={handleDelete}
                >
                  일정 삭제
                </TextButton>
              </div>
            )}
          </div>
        )
      }
    >
      {step === "list" ? (
        <div className="-mx-6 flex flex-col">
          {onDay.map((s) => (
            <ScheduleRow key={s.id} item={s} onClick={() => edit(s)} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-4 pb-1 pt-2">
          <SegmentedControl
            size="large"
            alignment="fixed"
            value={type}
            onChange={(v) => setType(v as ScheduleType)}
            aria-label="종류"
          >
            {SCHEDULE_TYPES.map((t) => (
              <SegmentedControl.Item key={t} value={t}>
                {SCHEDULE_LABEL[t]}
              </SegmentedControl.Item>
            ))}
          </SegmentedControl>

          {isRefresh && (
            <SegmentedControl
              size="large"
              alignment="fixed"
              value={refreshHalf ? "half" : "full"}
              onChange={(v) => setRefreshHalf(v === "half")}
              aria-label="사용 단위"
            >
              <SegmentedControl.Item value="full">하루</SegmentedControl.Item>
              <SegmentedControl.Item value="half">반일</SegmentedControl.Item>
            </SegmentedControl>
          )}

          <div className={cn("grid gap-3", !isHalf && !isOnCall && "grid-cols-2")}>
            <TextField
              variant="box"
              label={isHalf || isOnCall ? "날짜" : "시작일"}
              labelOption="sustain"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (endDate < e.target.value) setEndDate(e.target.value);
              }}
            />
            {!isHalf && !isOnCall && (
              <TextField
                variant="box"
                label="종료일"
                labelOption="sustain"
                type="date"
                min={startDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            )}
          </div>

          {isOnCall && !invalid && <p className="t7 numeric text-fg-secondary">{onCallWindowLabel(draft)}</p>}

          {problem ? (
            <p className="t7 text-negative" role="alert">
              {problem}
            </p>
          ) : (
            kind &&
            after !== null && (
              <p className={cn("t7", after < 0 ? "text-negative" : "text-fg-tertiary")}>
                {after < 0
                  ? `남은 ${LEAVE_LABEL[kind]}보다 많이 써요. 저장하면 ${formatDays(after)}이 돼요.`
                  : `주말·공휴일을 빼고 ${formatDays(usedDays(draft))}을 써요. 저장하면 ${formatDays(after)} 남아요.`}
              </p>
            )
          )}
        </div>
      )}
    </BottomSheet>
  );
}
