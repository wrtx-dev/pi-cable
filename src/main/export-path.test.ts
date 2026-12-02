/**
 * 导出文件名（AGENTS.md §7.13，`/export`）。
 *
 * 会话名是用户输入：可能带 `/`、`:`、`\`、控制字符，或整段都是空白。
 * 这些名字原样塞进保存对话框的 `defaultPath` 会在 Windows / Linux 上直接报错，
 * 因此清洗规则必须有单测。
 */

import { describe, expect, it } from "vitest";
import { defaultExportName } from "./export-path";

/** 固定时间：2026-12-02 19:30（本地时区）。 */
const at = new Date(2026, 11, 2, 19, 30, 0);

describe("defaultExportName", () => {
  it("用会话名 + 到秒的时间戳（同一分钟内导出两次不会撞名）", () => {
    expect(defaultExportName("需求细化", at)).toBe("需求细化-20261202-193000");
  });

  it("没有会话名时退回 session", () => {
    expect(defaultExportName(undefined, at)).toBe("session-20261202-193000");
    expect(defaultExportName("   ", at)).toBe("session-20261202-193000");
  });

  it("非法字符替换为 -（三大平台并集）", () => {
    expect(defaultExportName('a/b\\c:d*e?f"g<h>i|j', at)).toBe("a-b-c-d-e-f-g-h-i-j-20261202-193000");
  });

  it("整段都是非法字符时也退回 session（不留一串横线）", () => {
    expect(defaultExportName("///", at)).toBe("session-20261202-193000");
    expect(defaultExportName("   :::   ", at)).toBe("session-20261202-193000");
  });

  it("超长名字按字符截断，避免文件名超限", () => {
    const name = "长".repeat(200);
    const result = defaultExportName(name, at);
    expect(result.startsWith("长".repeat(60))).toBe(true);
    expect(result.endsWith("-20261202-193000")).toBe(true);
  });

  it("截断不会劈开 emoji 的代理对（否则文件名带孤立代理项）", () => {
    // 每个 emoji 占 2 个 UTF-16 码元：按码元切 60 会把第 30 个劈成两半。
    const result = defaultExportName("🧪".repeat(80), at);
    const name = result.replace(/-20261202-193000$/u, "");

    expect(Array.from(name)).toHaveLength(60);
    expect(name).toMatch(/^🧪{60}$/u);
    // 没有孤立代理项。
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u.test(name)).toBe(false);
  });
});
