/**
 * 把一个 turn 内的消息切成「可见」与「折叠」两类（AGENTS.md §7.3）。
 *
 * 规则（由用户定义）：
 * - 以 user 消息为 turn 边界；
 * - turn 内若存在**同时带文本与工具调用**的助手消息，它就是分割点：
 *   它之前的消息进前一个折叠区、它之后的消息进后一个折叠区，它本身保持可见；
 * - 没有分割点时整轮原样可见（工具卡与思考块本身已各自可折叠）。
 *
 * 这样「读得懂的结论」留在外面，「中间过程」（思考、连续工具调用）被收起来，
 * 一屏能看到更多轮次，同时随时可以展开看细节。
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
  /** 折叠区的位置（在分割点之前 / 之后），用于文案。 */
  side?: "before" | "after";
}

/**
 * 判断一条助手消息是否「同时有文本与工具调用」。
 *
 * @param entry 会话条目。
 * @returns 同时具备两者时 true。
 */
function isSplitter(entry: ChatEntry): boolean {
  const message = entry.message;
  if (message.role !== "assistant") return false;
  const content = message.content;
  if (!Array.isArray(content)) return false;
  let hasText = false;
  let hasTool = false;
  for (const block of content) {
    if (block.type === "text" && block.text.trim() !== "") hasText = true;
    if (block.type === "toolCall") hasTool = true;
    if (hasText && hasTool) return true;
  }
  return false;
}

/**
 * 一条助手消息是否带非空文本（turn 的「结论」）。
 *
 * @param entry 会话条目。
 * @returns 带文本时 true。
 */
function hasText(entry: ChatEntry): boolean {
  const message = entry.message;
  if (message.role !== "assistant") return false;
  const content = message.content;
  if (!Array.isArray(content)) return false;
  return content.some((block) => block.type === "text" && block.text.trim() !== "");
}

/**
 * 找一个 turn 的分割点。
 *
 * 规则优先级：
 * 1. **同时带文本与工具调用**的助手消息（用户定义的规则，最常见的形态是
 *    「说一句 → 立刻调工具」）；
 * 2. 没有这种消息时，回退到**最后一条带文本**的助手消息（turn 的结论）。
 *    实测真实会话里「both」只占约 9%（942 条工具消息 vs 97 条 both），
 *    只按规则 1 会让大多数 turn 完全不折叠 —— 用户看到的「没有折叠」即由此而来。
 *
 * @param turn 一个 turn 内的条目（不含 user 消息）。
 * @returns 分割点下标；空 turn 时 -1。
 */
function findSplitIndex(turn: ChatEntry[]): number {
  const bothIndex = turn.findIndex(isSplitter);
  if (bothIndex !== -1) return bothIndex;
  for (let index = turn.length - 1; index >= 0; index -= 1) {
    const entry = turn[index];
    if (entry && hasText(entry)) return index;
  }
  // 整轮都没有文本（例如「工具→工具→工具」的中间轮）：把最后一条当作可见的落点，
  // 其余过程消息照样折叠起来 —— 否则这类 turn 一条都不会收（用户反馈「没全部折叠」）。
  return turn.length > 0 ? turn.length - 1 : -1;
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
  for (const entry of entries) {
    const message = entry.message;
    // 只有 assistant 消息带内容块数组（用户消息可能是纯字符串）。
    if (message.role !== "assistant") continue;
    const content = message.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block.type === "toolCall") toolCalls += 1;
      if (block.type === "thinking") thinking += 1;
    }
  }
  return { messages: entries.length, toolCalls, thinking };
}

/**
 * 把条目列表切成分块。
 *
 * @param entries 会话条目（按时间顺序）。
 * @returns 渲染块列表；空输入返回空数组。
 */
export function splitIntoSections(entries: ChatEntry[]): ChatSection[] {
  const sections: ChatSection[] = [];
  // 当前 turn 的累积。
  let turn: ChatEntry[] = [];

  /** 收尾一个 turn：找分割点并按规则切块。 */
  const flushTurn = (): void => {
    if (turn.length === 0) return;
    const current = turn;
    turn = [];

    const splitIndex = findSplitIndex(current);
    if (splitIndex === -1) {
      for (const entry of current) {
        sections.push({ key: entry.key, kind: "visible", entries: [entry] });
      }
      return;
    }

    const before = current.slice(0, splitIndex);
    const splitter = current[splitIndex] as ChatEntry;
    const after = current.slice(splitIndex + 1);

    const beforeStats = summarizeEntries(before);
    const afterStats = summarizeEntries(after);

    // 纯文本的消息不该被收起来：折叠区的价值在于「过程」，不是「结论」。
    if (before.length > 0 && beforeStats.toolCalls + beforeStats.thinking > 0) {
      sections.push({
        key: `collapsed:${before[0]?.key ?? "b"}:before`,
        kind: "collapsed",
        entries: before,
        stats: beforeStats,
        side: "before",
      });
    }
    sections.push({ key: splitter.key, kind: "visible", entries: [splitter] });
    if (after.length > 0 && afterStats.toolCalls + afterStats.thinking > 0) {
      sections.push({
        key: `collapsed:${after[0]?.key ?? "a"}:after`,
        kind: "collapsed",
        entries: after,
        stats: afterStats,
        side: "after",
      });
    }
  };

  for (const entry of entries) {
    if (entry.message.role === "user") {
      // user 消息开启新的一轮：先把上一轮收尾，user 消息本身直接可见。
      flushTurn();
      sections.push({ key: entry.key, kind: "visible", entries: [entry] });
      continue;
    }
    turn.push(entry);
  }
  flushTurn();

  return sections;
}
