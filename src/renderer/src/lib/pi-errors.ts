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
