import { describe, expect, it } from "vitest";
import { retryRemainingMs, retryRemainingSeconds } from "@renderer/lib/retry";
import type { RetryState } from "@renderer/lib/chat-state";

const base: RetryState = {
  kind: "turn",
  attempt: 2,
  maxAttempts: 5,
  delayMs: 4000,
  startedAt: 1_000,
  errorMessage: "429 rate limited",
};

describe("retryRemainingMs", () => {
  it("刚开始时等于 delayMs", () => {
    expect(retryRemainingMs(base, 1_000)).toBe(4000);
  });

  it("中途按已过去的时间递减", () => {
    expect(retryRemainingMs(base, 2_500)).toBe(2500);
  });

  it("到点后夹到 0，不返回负数", () => {
    expect(retryRemainingMs(base, 9_000)).toBe(0);
  });

  it("没有延时（delayMs=0）时直接是 0", () => {
    expect(retryRemainingMs({ ...base, delayMs: 0 }, 1_000)).toBe(0);
  });

  it("时间戳异常（早于 startedAt）时不放大剩余时间", () => {
    expect(retryRemainingMs(base, 500)).toBe(4000);
  });
});

describe("retryRemainingSeconds", () => {
  it("向上取整：0.4s 显示 1s", () => {
    expect(retryRemainingSeconds(400)).toBe(1);
  });

  it("整秒不变", () => {
    expect(retryRemainingSeconds(3000)).toBe(3);
  });

  it("0 与负数都是 0", () => {
    expect(retryRemainingSeconds(0)).toBe(0);
    expect(retryRemainingSeconds(-100)).toBe(0);
  });
});
