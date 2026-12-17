/**
 * 输入框里的 `!command`（AGENTS.md §7.13，对齐 TUI 的 bash 模式）。
 *
 * TUI 的规则很简单：**文本以 `!` 开头**就进入 bash 模式，直接执行命令并把输出
 * 放进会话上下文。这里只做纯解析，便于单测覆盖空白、空命令、前导空格这类边界。
 */

/** 解析结果：要么是普通消息，要么是要执行的命令。 */
export type ComposerInput =
  | { kind: "prompt"; text: string }
  | { kind: "bash"; command: string }
  /** `!` 之后没有内容：不发送，也不清空输入框。 */
  | { kind: "empty-bash" };

/**
 * 解析输入框内容。
 *
 * 规则：
 * - `!` 必须在**第一个字符**：Composer 提交前已经 trim 过整段输入，
 *   若这里再忽略前导空白，粘贴一段以 `!` 开头的文档/提问会变成执行命令，
 *   而且没有任何办法发送以 `!` 开头的普通消息；
 * - `!` 之后 trim；为空时返回 `empty-bash`（避免执行空命令）；
 * - 其余一律照旧走 prompt（含多行文本）。
 *
 * @param raw 输入框原文。
 * @returns 解析结果。
 */
export function parseComposerInput(raw: string): ComposerInput {
  if (!raw.startsWith("!")) return { kind: "prompt", text: raw };

  const command = raw.slice(1).trim();
  return command === "" ? { kind: "empty-bash" } : { kind: "bash", command };
}
