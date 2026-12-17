/**
 * 会话导出的执行部分（AGENTS.md §7.13，对齐 TUI 的 `/export [path]`）。
 *
 * 与「弹保存对话框」分开的理由：对话框无法自动化，而**写文件的分支**必须能被单测
 * 覆盖 —— 扩展名决定格式（`.jsonl` 复制会话文件、其余走 RPC `export_html`）、
 * 空会话的错误映射、尚未落盘时的提示，这些都不是 UI 细节。
 */

import { copyFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { ExportResult } from "../shared/types";
import { tm } from "./i18n";

/** 导出的依赖：都可由调用方注入，便于测试。 */
export interface ExportDeps {
  /**
   * 调用 RPC `export_html`。
   *
   * @param path 目标文件绝对路径。
   * @returns Pi 报告的实际路径；上游未给出时为 null。
   */
  exportHtml: (path: string) => Promise<string | null>;
  /** 当前会话文件；尚未落盘时为 undefined。 */
  sessionFile?: string;
  /** 复制文件（默认 `fs.copyFile`，测试可注入）。 */
  copy?: (from: string, to: string) => Promise<void>;
  /**
   * 确认文件存在（默认 `fs.stat`，测试可注入）。
   *
   * 用来核实 RPC 报告的路径真的落盘了：Pi 回 success 但文件没写出来时，
   * 不能对用户谎报「已导出」。
   */
  exists?: (path: string) => Promise<boolean>;
}

/**
 * 按扩展名判断导出格式。
 *
 * @param path 用户选择的保存路径。
 * @returns `jsonl` 或 `html`（其余一律按 HTML 处理，与 TUI 一致）。
 */
export function exportKindFor(path: string): "html" | "jsonl" {
  return path.toLowerCase().endsWith(".jsonl") ? "jsonl" : "html";
}

/**
 * 执行一次导出。
 *
 * @param deps RPC 与文件依赖。
 * @param target 目标文件绝对路径。
 * @returns 成功（写入路径）/ 失败（可读原因）。
 */
export async function performExport(deps: ExportDeps, target: string): Promise<ExportResult> {
  const kind = exportKindFor(target);

  try {
    if (kind === "jsonl") {
      // TUI 的 `.jsonl` 导出就是把会话文件交出去：内容与 Pi 自己写的那份完全一致。
      if (!deps.sessionFile) return { ok: false, error: tm("main.exportNoSessionFile") };
      // 目标就是会话文件本身时必须拒绝：`copyFile` 对同一文件的行为未定义
      // （部分平台会先截断再读，等于把会话清空）。
      if (resolve(deps.sessionFile) === resolve(target)) {
        return { ok: false, error: tm("main.exportSameFile") };
      }
      const copy = deps.copy ?? ((from: string, to: string) => copyFile(from, to));
      await copy(deps.sessionFile, target);
      return { ok: true, path: target };
    }

    const written = await deps.exportHtml(target);
    const path = written ?? target;
    // 核实文件真的存在：Pi 回 success 但没落盘时不能说「已导出」。
    const exists = deps.exists ?? (async (item: string) => Boolean(await stat(item).catch(() => null)));
    if (!(await exists(path))) return { ok: false, error: tm("main.exportMissingFile") };
    return { ok: true, path };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // 「还没有内容可导出」是常见提示：换成可读文案，其余原样透传便于排障。
    return {
      ok: false,
      error: /nothing to export/i.test(message) ? tm("main.exportEmpty") : message,
    };
  }
}
