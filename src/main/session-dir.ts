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
  // 绝对路径也要 `resolve` 一遍：`/a/sessions/` 与 `/a/sessions` 是同一目录，
  // 不归一化会让「只多了一个尾斜杠」被误判成「改了会话目录」。
  return resolve(cwd ?? process.cwd(), trimmed);
}

/**
 * 配置里的会话目录是否**还没生效**（需要重启应用）。
 *
 * 判定基准必须是启动时钉住的那个 workspace：`resolveInitialWorkspace` 会跟随
 * `lastWorkspace` 变化，若用「调用时」的 workspace 解析相对路径，切换项目就会
 * 误报「会话目录改动待生效」。
 *
 * @param configured 配置里的原始值（可空）。
 * @param pinned 本轮生效的绝对路径（启动时解析；空值表示不传 `--session-dir`）。
 * @param pinnedBase 启动时用于解析相对路径的 workspace。
 * @returns 需要重启应用才能生效时返回 true。
 */
export function isSessionDirPending(
  configured: string | undefined,
  pinned: string | null,
  pinnedBase: string | undefined,
): boolean {
  const normalized = resolveSessionDir(configured, pinnedBase);
  return normalized !== pinned;
}
