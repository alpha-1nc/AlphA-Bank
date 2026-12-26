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
              {rangeLabel(item.startDate, item.endDate)}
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
}: Props) {
  const router = useRouter();
  const { openToast } = useToast();
  const { openConfirm } = useDialog();
  const [pending, startTransition] = useTransition();

  const onDay = schedules.filter((s) => s.startDate <= date && s.endDate >= date);
  const [step, setStep] = useState<"list" | "form">(!editing && onDay.length > 0 ? "list" : "form");
  const [editId, setEditId] = useState(editing?.id);
  const [type, setType] = useState<ScheduleType>((editing?.type as ScheduleType) ?? SCHEDULE_TYPE.ANNUAL);
  const [startDate, setStartDate] = useState(editing?.startDate ?? date);
  const [endDate, setEndDate] = useState(editing?.endDate ?? date);

  const isHalf = type === SCHEDULE_TYPE.HALF;
  const draft = { id: editId, type, startDate, endDate: isHalf ? startDate : endDate };
  const invalid = validateSchedule(draft);
  const overlap = invalid ? null : findVacationOverlap(draft, schedules);
  const problem =
    invalid ?? (overlap ? `이미 있는 ${SCHEDULE_LABEL[overlap.type as ScheduleType]} 일정과 겹쳐요.` : null);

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
    setStep("form");
  }

  function finish(message: string) {
    openToast(message, { type: "bottom" });
    router.refresh();
    onClose();
  }

  function handleSave() {
    startTransition(async () => {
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

          <div className={cn("grid gap-3", !isHalf && "grid-cols-2")}>
            <TextField
              variant="box"
              label={isHalf ? "날짜" : "시작일"}
              labelOption="sustain"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (endDate < e.target.value) setEndDate(e.target.value);
              }}
            />
            {!isHalf && (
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
