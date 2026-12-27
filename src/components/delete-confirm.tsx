import { ConfirmDialog } from "@/components/ui";

/** 삭제 확인 창의 공통 버튼. openConfirm 옵션에 펼쳐 쓴다 */
export const DELETE_CONFIRM_BUTTONS = {
  confirmButton: (
    <ConfirmDialog.ConfirmButton color="danger" variant="fill">
      삭제하기
    </ConfirmDialog.ConfirmButton>
  ),
  cancelButton: "닫기",
};
