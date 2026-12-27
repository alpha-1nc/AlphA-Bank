import { describe, expect, it, vi } from "vitest";
import { disablePush } from "@/lib/disable-push";

const endpoint = "https://push.example.com/abc";
const sub = (unsubscribe: () => Promise<boolean>) => ({ endpoint, unsubscribe });

describe("알림 끄기", () => {
  it("기기 구독을 해지하고 서버에서 지운다", async () => {
    const remove = vi.fn(async () => ({ ok: true }));
    await disablePush(sub(async () => true), remove);
    expect(remove).toHaveBeenCalledWith(endpoint);
  });

  it("서버 삭제가 실패해도 끄기는 성공이다", async () => {
    const remove = vi.fn(async () => {
      throw new Error("network");
    });
    await expect(disablePush(sub(async () => true), remove)).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalled();
  });

  it.each([
    ["예외를 던지면", async (): Promise<boolean> => Promise.reject(new Error("해지 오류")), "해지 오류"],
    ["false 를 돌려주면", async () => false, "기기의 구독을 해지하지 못했어요"],
  ])("기기 해지가 %s 실패하고 서버는 건드리지 않는다", async (_, unsubscribe, reason) => {
    const remove = vi.fn(async () => undefined);
    await expect(disablePush(sub(unsubscribe), remove)).rejects.toThrow(reason);
    expect(remove).not.toHaveBeenCalled();
  });

  it("구독이 없으면 그대로 성공이다", async () => {
    const remove = vi.fn(async () => undefined);
    await disablePush(null, remove);
    expect(remove).not.toHaveBeenCalled();
  });
});
