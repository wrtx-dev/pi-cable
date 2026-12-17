import { describe, expect, it } from "vitest";
import { nextWindowControlIndex } from "./window-controls-nav";

describe("nextWindowControlIndex", () => {
  it("左右方向键在组内循环", () => {
    expect(nextWindowControlIndex("ArrowRight", 0, 3)).toBe(1);
    expect(nextWindowControlIndex("ArrowRight", 2, 3)).toBe(0);
    expect(nextWindowControlIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(nextWindowControlIndex("ArrowLeft", 1, 3)).toBe(0);
  });

  it("上下方向键同样遍历（竖向排列时可用）", () => {
    expect(nextWindowControlIndex("ArrowDown", 1, 3)).toBe(2);
    expect(nextWindowControlIndex("ArrowUp", 1, 3)).toBe(0);
  });

  it("焦点不在组内时从两端进入", () => {
    expect(nextWindowControlIndex("ArrowRight", -1, 3)).toBe(0);
    expect(nextWindowControlIndex("ArrowLeft", -1, 3)).toBe(2);
  });

  it("Home / End 跳首尾，其它键忽略", () => {
    expect(nextWindowControlIndex("Home", 2, 3)).toBe(0);
    expect(nextWindowControlIndex("End", 0, 3)).toBe(2);
    expect(nextWindowControlIndex("Tab", 1, 3)).toBeNull();
    expect(nextWindowControlIndex("ArrowRight", 0, 0)).toBeNull();
  });
});
