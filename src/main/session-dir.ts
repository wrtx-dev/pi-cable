/**
 * 会话目录的绝对化（AGENTS.md §0.2 第 1 条例外）。
 *
 * `--session-dir` 的相对路径会被 **Pi 子进程按它自己的 cwd（workspace）** 解析，
 * 而应用侧做守卫时用的是自己的 cwd —— 两者不同就会「判成安全、实际写进配置目录」。
 * 因此必须先统一成绝对路径，再把**同一个字符串**传给 Pi。
 */

import { isAbsolute, resolve } from "node:path";

/**
 * 把配置里的会话目录解析成绝对路径。
 *
 * @param configured 配置值（可空；来自 `PI_GUI_SESSION_DIR` 或设置页）。
 * @param cwd 解析相对路径的基准（当前 workspace；缺省用进程 cwd）。
 * @returns 绝对路径；配置为空时返回 null。
 */
export function resolveSessionDir(
  configured: string | undefined,
  cwd: string | undefined,
): string | null {
  const trimmed = configured?.trim() ?? "";
  if (trimmed === "") return null;
  if (isAbsolute(trimmed)) return trimmed;
  return resolve(cwd ?? process.cwd(), trimmed);
}
