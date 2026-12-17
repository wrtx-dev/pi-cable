import { describe, expect, it } from "vitest";
import { computePollStaggerMs } from "./poll-schedule";

describe("computePollStaggerMs", () => {
  it("0 / 1 台主机不错峰", () => {
    expect(computePollStaggerMs(0)).toBe(0);
    expect(computePollStaggerMs(1)).toBe(0);
  });

  it("多台主机在整个 30s 周期内均分", () => {
    expect(computePollStaggerMs(2)).toBe(15_000);
    expect(computePollStaggerMs(10)).toBe(3_000);
    expect(computePollStaggerMs(100)).toBe(300);
  });

  it("主机极多时至少间隔 1ms", () => {
    expect(computePollStaggerMs(100_000)).toBe(1);
  });
});
