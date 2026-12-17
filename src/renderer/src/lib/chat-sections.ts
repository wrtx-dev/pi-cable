/**
 * 把一个 turn 切成「可见消息」与「折叠的过程」两类（AGENTS.md §7.3）。
 *
 * 规则（2026-12-07 澄清后定稿）：
 * - 以 user 消息切 turn；
 * - **带文本输出的助手消息永远可见**（它就是给人看的内容，折叠掉等于丢信息）；
 * - turn 内连续的「纯过程」消息（只有工具调用 / 思考，没有文本）收进一个折叠区；
 * - 折叠区只对含工具调用或思考的区块生效；纯文本永远不会被折叠；
 * - 没有文本消息的 turn（「工具→工具→工具」）整轮就是一个折叠区。
 *
 * 早先的实现是「找一条带文本+工具调用的消息当分割点」，问题有二：
 * 1. 分割点之后若还有带文本的消息，会被一起收进折叠区（用户实测「有工具调用
 *    也有文本输出的也被折叠了」）；
 * 2. 整轮没有文本的 turn 找不到分割点，一条都不折叠。
 * 现在改为「按内容分类」而不是「按位置切分」，两个问题都不存在。
 */

import type { ChatEntry } from "./chat-state";

/** 一个渲染块。 */
export interface ChatSection {
  /** 稳定 key（虚拟列表用）。 */
  key: string;
  /** `visible` = 直接渲染；`collapsed` = 收进一个折叠区。 */
  kind: "visible" | "collapsed";
  /** 区块内的条目；`visible` 只有一个元素。 */
  entries: ChatEntry[];
  /** 折叠区的统计（标题里显示）。 */
  stats?: { messages: number; toolCalls: number; thinking: number };
}

/**
 * 判断一条助手消息是否带非空文本输出。
 *
 * @param entry 会话条目。
 * @returns 带文本时 true（这类消息永远可见）。
 */
function hasText(entry: ChatEntry): boolean {
  const message = entry.message;
  if (message.role !== "assistant") return false;
  const content = message.content;
  if (!Array.isArray(content)) return false;
  // `trim()` 会为每个文本块生成新字符串；流式期间这段逻辑每帧都跑，
  // 改用不分配的正则判断（性能评审 #5）。
  return content.some((block) => block.type === "text" && /\S/u.test(block.text));
}

/**
 * 统计一批条目的可视化摘要（折叠区标题用）。
 *
 * @param entries 条目。
 * @returns 消息数 / 工具调用数 / 思考块数。
 */
export function summarizeEntries(entries: ChatEntry[]): {
  messages: number;
  toolCalls: number;
  thinking: number;
} {
  let toolCalls = 0;
  let thinking = 0;
  /** 真正会在界面上产生内容的条目数（`toolResult` 不渲染，见 `MessageItem`）。 */
  let messages = 0;
  for (const entry of entries) {
    const message = entry.message;
    // `toolResult` 会被并进对应的工具卡片，`MessageItem` 对它不产出任何节点；
    // 计入「过程消息数」会让标题写着 5 条、展开只有 2 条（用户实测）。
    if (message.role !== "toolResult") messages += 1;
    if (message.role !== "assistant") continue;
    const content = message.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block.type === "toolCall") toolCalls += 1;
      if (block.type === "thinking") thinking += 1;
    }
  }
  return { messages, toolCalls, thinking };
}

/**
 * 把条目列表切成分块。
 *
 * @param entries 会话条目（按时间顺序）。
 * @returns 渲染块列表；空输入返回空数组。
 */
export function splitIntoSections(entries: ChatEntry[]): ChatSection[] {
  const sections: ChatSection[] = [];
  /** 当前累积的「纯过程」消息。 */
  let process: ChatEntry[] = [];

  /** 收尾一段过程消息：有工具/思考才折叠，否则逐条可见。 */
  const flushProcess = (): void => {
    if (process.length === 0) return;
    const current = process;
    process = [];
    const stats = summarizeEntries(current);
    if (stats.toolCalls + stats.thinking > 0) {
      sections.push({
        key: `collapsed:${current[0]?.key ?? "p"}`,
        kind: "collapsed",
        entries: current,
        stats,
      });
      return;
    }
    for (const entry of current) {
      // `toolResult` 不渲染（并进工具卡片）：单独成行会留一个 12px 空档。
      if (entry.message.role === "toolResult") continue;
      sections.push({ key: entry.key, kind: "visible", entries: [entry] });
    }
  };

  for (const entry of entries) {
    // `bashExecution`（`!command` 输出）与 `compactionSummary`（压缩摘要）都是**内容**：
    // 它们是给人看的卡片，绝不能被当作「过程」收进折叠区（§7.9 / §7.13）。
    const role = entry.message.role;
    if (role === "bashExecution" || role === "compactionSummary") {
      flushProcess();
      sections.push({ key: entry.key, kind: "visible", entries: [entry] });
      continue;
    }
    if (entry.message.role === "user") {
      // user 消息既是 turn 边界也是内容：先把上一段过程收尾，再让自己可见。
      flushProcess();
      sections.push({ key: entry.key, kind: "visible", entries: [entry] });
      continue;
    }
    if (hasText(entry)) {
      // 带文本的助手消息：可见，并切断过程折叠（前后各成一段）。
      flushProcess();
      sections.push({ key: entry.key, kind: "visible", entries: [entry] });
      continue;
    }
    process.push(entry);
  }
  flushProcess();

  return sections;
}
