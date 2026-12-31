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

/** 输入框提交后的分流目标（用于「生成中发送」的三选一）。 */
export type ComposerRoute = "send" | "steer" | "followUp";

/**
 * 决定一次提交该走哪条通道（AGENTS.md §7.1）。
 *
 * 空闲时一律 `send`；生成中普通文本按设置路由到 steer / followUp，
 * 但 **`!command`（含空的 `!`）始终走 `send`**：它要直接调用 RPC `bash`
 * 或报「缺少命令」，绝不能作为引导 / 跟进文本发给模型。生成中执行
 * `!command` 是允许的——Pi 会并行执行并把结果在回合结束后补进上下文。
 *
 * 扩展斜杠命令（`get_commands` 中 `source: "extension"`）例外：Pi 的 `prompt()` 在流式检查
 * 之前先执行扩展命令（docs/rpc-commands.md「Extension commands」），而 `steer` / `follow_up`
 * 会直接拒绝排队扩展命令（`Extension command ... cannot be queued`）。因此生成中命中扩展命令
 * 时必须走 `send`（`prompt`），让 Pi 立即执行。
 *
 * @param raw 输入框原文（不要预先 trim：第 0 列的 `/` 才是扩展命令）。
 * @param streaming 当前是否在生成。
 * @param streamingMode 生成中的默认语义。
 * @param extensionCommands 当前可用的扩展命令名集合（不含 `/`）；缺省按空集处理。
 * @returns 分流目标。
 */
export function routeComposerInput(
  raw: string,
  streaming: boolean,
  streamingMode: "steer" | "followUp",
  extensionCommands?: ReadonlySet<string>,
): ComposerRoute {
  if (!streaming) return "send";
  if (parseComposerInput(raw).kind !== "prompt") return "send";
  if (isExtensionCommandInput(raw, extensionCommands)) return "send";
  return streamingMode === "steer" ? "steer" : "followUp";
}

/**
 * 取出输入里的斜杠命令名。
 *
 * 与 Pi `session.prompt` 的识别规则保持一致：必须在第 0 列以 `/` 开头，
 * 命令名取第一个 ASCII 空格之前的部分（没有空格则取到末尾），**区分大小写**。
 *
 * @param raw 输入框原文（不要预先 trim）。
 * @returns 命令名（不含 `/`）；不是斜杠输入时返回 null。
 */
export function parseSlashCommandName(raw: string): string | null {
  if (!raw.startsWith("/")) return null;
  const space = raw.indexOf(" ");
  const name = space === -1 ? raw.slice(1) : raw.slice(1, space);
  return name === "" ? null : name;
}

/**
 * 判断输入是否是当前可用的扩展命令。
 *
 * @param raw 输入框原文（不要预先 trim）。
 * @param extensionCommands 扩展命令名集合（不含 `/`）。
 * @returns 命中扩展命令时返回 true。
 */
export function isExtensionCommandInput(
  raw: string,
  extensionCommands?: ReadonlySet<string>,
): boolean {
  if (!extensionCommands || extensionCommands.size === 0) return false;
  const name = parseSlashCommandName(raw);
  return name !== null && extensionCommands.has(name);
}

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
