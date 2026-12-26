import type { ActionResult } from "@/actions/action-types";

type OpenToast = (message: string, options?: { type?: "top" | "bottom" }) => void;

/** 서버 액션을 실행하고 실패 이유(성공 문구가 있으면 그것도)를 토스트로 알린다. 성공하면 true */
export async function runAction<T>(
  openToast: OpenToast,
  action: () => Promise<ActionResult<T>>,
  successMessage?: string | ((data: T) => string),
): Promise<boolean> {
  let result: ActionResult<T>;
  try {
    result = await action();
  } catch {
    openToast("요청을 보내지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.", { type: "bottom" });
    return false;
  }
  if (!result.success) {
    openToast(result.error, { type: "bottom" });
    return false;
  }
  if (successMessage) {
    openToast(typeof successMessage === "function" ? successMessage(result.data) : successMessage, { type: "bottom" });
  }
  return true;
}
