import { describe, expect, it } from "vitest";
import { sanitizeSessionName } from "./session-name";

describe("sanitizeSessionName", () => {
  it("去掉首尾空白", () => {
    expect(sanitizeSessionName("  修 bug  ")).toBe("修 bug");
  });

  it("控制字符转空格并折叠", () => {
    expect(sanitizeSessionName("a\n\u0007b")).toBe("a b");
    expect(sanitizeSessionName("a\t\tb")).toBe("a b");
  });

  it("超长截断到 200", () => {
    expect(sanitizeSessionName("x".repeat(300))).toHaveLength(200);
  });

  it("空串 / 只有空白 / 非字符串都返回 null", () => {
    expect(sanitizeSessionName("")).toBeNull();
    expect(sanitizeSessionName("   \n ")).toBeNull();
    expect(sanitizeSessionName(42)).toBeNull();
    expect(sanitizeSessionName(undefined)).toBeNull();
  });
});
