/**
 * 导出结果的界面反馈（AGENTS.md §7.13，`/export`）。
 *
 * 三态必须区分清楚：
 * - 成功 → 一次性提示（带路径）；
 * - 用户取消 → **什么都不显示**（取消不是错误，弹横幅会让人以为出故障）；
 * - 失败 → 错误横幅。
 *
 * 抽成纯函数的原因：这段判定没有任何 UI 依赖，却决定了「取消会不会被当成失败」，
 * 必须能被单测钉住。
 */

import type { ExportResult, MessageKey, MessageParams } from "@shared/types";

/** 反馈：一次性提示 / 错误横幅 / 无。 */
export type ExportFeedback =
  | { kind: "notice"; text: string }
  | { kind: "error"; text: string }
  | { kind: "none" };

/** 翻译函数签名（与 `useSettings().t` 一致）。 */
type Translate = (key: MessageKey, params?: MessageParams) => string;

/**
 * 把导出结果翻译成界面反馈。
 *
 * @param result 主进程返回的结果。
 * @param t 翻译函数。
 * @param displayPath 展示用路径（可以是缩写后的 `~/…`）。
 * @returns 反馈描述。
 */
export function describeExportResult(
  result: ExportResult,
  t: Translate,
  displayPath?: string,
): ExportFeedback {
  if (result.ok) {
    return { kind: "notice", text: t("notice.exported", { path: displayPath ?? result.path }) };
  }
  if (result.cancelled === true) return { kind: "none" };
  // 空错误串来自「没有活动运行时」这条本地短路：用固定文案，不显示空括号。
  if (result.error === "") return { kind: "error", text: t("error.noRuntime") };
  return { kind: "error", text: t("error.exportFailed", { detail: result.error }) };
}
