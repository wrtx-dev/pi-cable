import { describe, expect, it, vi } from "vitest";
import { formatCost } from "./format";

describe("formatCost locale 缓存", () => {
  it("省略 locale 时按 en-US 创建并复用同一个格式化器（不混用系统默认 locale）", () => {
    const Original = Intl.NumberFormat;
    const locales: Array<Intl.LocalesArgument | undefined> = [];
    const spy = vi
      .spyOn(Intl, "NumberFormat")
      .mockImplementation((localesArg, options) => {
        locales.push(localesArg);
        return new Original(localesArg, options);
      });
    try {
      expect(formatCost(1.2345)).toBe("$1.2345");
      // 第二次显式 en-US 必须命中同一缓存键，不能再创建 formatter。
      expect(formatCost(2.3456, "en-US")).toBe("$2.3456");
      expect(locales).toEqual(["en-US"]);
    } finally {
      spy.mockRestore();
    }
  });
});
