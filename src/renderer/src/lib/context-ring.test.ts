import { describe, expect, it } from "vitest";
import {
  CONTEXT_RING_RADIUS,
  contextRingDash,
  contextRingTone,
  ringCircumference,
} from "./context-ring";

const C = ringCircumference();

describe("contextRingDash", () => {
  it("null / 0 / 负数都画 0", () => {
    expect(contextRingDash(null)).toBe(0);
    expect(contextRingDash(0)).toBe(0);
    expect(contextRingDash(-5)).toBe(0);
    expect(contextRingDash(Number.NaN)).toBe(0);
  });

  it("极小占比有最小可见弧（2%）", () => {
    expect(contextRingDash(0.3, C)).toBeCloseTo((2 / 100) * C);
    expect(contextRingDash(1.9, C)).toBeCloseTo((2 / 100) * C);
  });

  it("正常占比按真实比例", () => {
    expect(contextRingDash(50, C)).toBeCloseTo(C / 2);
    expect(contextRingDash(2, C)).toBeCloseTo((2 / 100) * C);
  });

  it("超过 100% 时夹到满环", () => {
    expect(contextRingDash(150, C)).toBeCloseTo(C);
  });

  it("半径变化时周长跟着变", () => {
    expect(ringCircumference(10)).toBeCloseTo(2 * Math.PI * 10);
    expect(ringCircumference()).toBeCloseTo(2 * Math.PI * CONTEXT_RING_RADIUS);
  });
});

describe("contextRingTone", () => {
  it("阈值：<70 normal / ≥70 warning / ≥90 danger", () => {
    expect(contextRingTone(null)).toBe("empty");
    expect(contextRingTone(0)).toBe("normal");
    expect(contextRingTone(69.9)).toBe("normal");
    expect(contextRingTone(70)).toBe("warning");
    expect(contextRingTone(89.9)).toBe("warning");
    expect(contextRingTone(90)).toBe("danger");
  });
});
