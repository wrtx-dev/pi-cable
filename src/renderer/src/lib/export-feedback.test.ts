/**
 * 导出结果的界面反馈（AGENTS.md §7.13）。
 *
 * 这段判定决定「用户主动取消会不会被当成失败弹错误」——
 * 改成 `if (!result.ok)` 就会回归，必须有单测钉住。
 */

import { describe, expect, it } from "vitest";
import { translate } from "@shared/i18n";
import { describeExportResult } from "./export-feedback";

const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>): string =>
  translate("zh-CN", key, params);

describe("describeExportResult", () => {
  it("成功 → 一次性提示，带展示用路径", () => {
    const feedback = describeExportResult({ ok: true, path: "/home/me/out.html" }, t, "~/out.html");
    expect(feedback.kind).toBe("notice");
    expect(feedback.kind === "notice" ? feedback.text : "").toContain("~/out.html");
  });

  it("成功但没给展示路径时用原始路径", () => {
    const feedback = describeExportResult({ ok: true, path: "/tmp/out.html" }, t);
    expect(feedback.kind === "notice" ? feedback.text : "").toContain("/tmp/out.html");
  });

  it("用户取消 → 什么都不显示（不是错误）", () => {
    expect(describeExportResult({ ok: false, cancelled: true }, t)).toEqual({ kind: "none" });
  });

  it("失败 → 错误横幅，带上原因", () => {
    const feedback = describeExportResult({ ok: false, error: "EACCES" }, t);
    expect(feedback.kind).toBe("error");
    expect(feedback.kind === "error" ? feedback.text : "").toContain("EACCES");
  });

  it("没有活动运行时（空错误串）→ 固定文案，不显示空括号", () => {
    const feedback = describeExportResult({ ok: false, error: "" }, t);
    expect(feedback.kind).toBe("error");
    expect(feedback.kind === "error" ? feedback.text : "").not.toContain("：）");
    expect(feedback.kind === "error" ? feedback.text : "").toBe(
      translate("zh-CN", "error.noRuntime"),
    );
  });
});
