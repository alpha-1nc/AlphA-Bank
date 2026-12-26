import type { ActionResult } from "@/actions/action-types";

/** 화면에 그대로 보여줄 수 있는 실패 이유 */
export class ActionError extends Error {}

/** 서버 액션의 실패를 예외 대신 결과로 돌려준다. 운영 빌드는 예외 메시지를 가려서 화면이 이유를 알 수 없다 */
export async function guard<T>(fallback: string, run: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { success: true, data: await run() };
  } catch (e) {
    if (e instanceof ActionError) return { success: false, error: e.message };
    console.error(e);
    return { success: false, error: fallback };
  }
}
