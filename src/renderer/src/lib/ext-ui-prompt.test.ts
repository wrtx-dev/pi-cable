import { describe, expect, it } from "vitest";
import { isLongPrompt, PROMPT_COLLAPSE_CHARS, PROMPT_COLLAPSE_LINES } from "./ext-ui-prompt";

describe("isLongPrompt", () => {
  it("空文本不折叠", () => {
    expect(isLongPrompt("")).toBe(false);
    expect(isLongPrompt("   \n  ")).toBe(false);
  });

  it("短题干不折叠", () => {
    expect(isLongPrompt("请选择要执行的操作：\n1) 继续\n2) 取消")).toBe(false);
    expect(isLongPrompt("这是一段".repeat(10))).toBe(false);
  });

  it("字符超过阈值时折叠（即使只有一行）", () => {
    expect(isLongPrompt("a".repeat(PROMPT_COLLAPSE_CHARS + 1))).toBe(true);
  });

  it("行数超过阈值时折叠（即使字符很少）", () => {
    const lines = Array.from({ length: PROMPT_COLLAPSE_LINES + 1 }, (_, index) => `${index}`).join("\n");
    expect(isLongPrompt(lines)).toBe(true);
    const exact = Array.from({ length: PROMPT_COLLAPSE_LINES }, (_, index) => `${index}`).join("\n");
    expect(isLongPrompt(exact)).toBe(false);
  });
});
