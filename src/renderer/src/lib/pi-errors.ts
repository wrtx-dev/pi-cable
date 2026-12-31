/**
 * Pi 返回的、需要界面做额外判断的错误文案（AGENTS.md §7.1）。
 *
 * 这些判断放在纯函数里，是为了能单测：主进程把 RPC 的 `error` 原样透上来，
 * 渲染层只能靠文案识别，改一个字符就可能失效，必须有用例钉住。
 */

/**
 * 是否是「这一轮还在生成」导致的 `prompt` 被拒。
 *
 * Pi 的原文：`Agent is already processing. Specify streamingBehavior ('steer' or
 * 'followUp') to queue the message.`（docs/rpc-commands.md#prompt）
 *
 * @param message 错误文案。
 * @returns 命中返回 true。
 */
export function isAlreadyProcessing(message: string): boolean {
  return /agent is already processing/i.test(message);
}

/**
 * 是否是 Pi 拒绝「把扩展命令放进 steer / follow_up 队列」的错误。
 *
 * Pi 原文：`Extension command "/goal-status" cannot be queued. Use prompt() or
 * execute the command when not streaming.`（docs/rpc-commands.md#steer / #follow_up；
 * 扩展命令只能经 `prompt` 执行）。
 *
 * @param message 错误文案。
 * @returns 命中返回 true。
 */
export function isExtensionCommandCannotBeQueued(message: string): boolean {
  return /extension command\s+.*cannot be queued/i.test(message);
}

/**
 * 剥掉 Electron IPC 包装前缀，留下真正的原因。
 *
 * 渲染层拿到的异常文案形如
 * `Error invoking remote method 'runtime:export': Error: EACCES: permission denied`，
 * 直接展示会让用户先读一段与问题无关的机械前缀（TODO P2 记录过这一点）。
 *
 * @param error 捕获到的异常。
 * @returns 去掉前缀后的文案；识别不出前缀时原样返回。
 */
export function readableIpcError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const match = /^Error invoking remote method '[^']*':\s*(?:Error:\s*)?([\s\S]*)$/u.exec(message);
  return match && match[1] ? match[1] : message;
}
