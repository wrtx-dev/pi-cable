/**
 * 会话原始历史重建（AGENTS.md §6.3、§7.9）。
 *
 * 为什么不直接用 `get_messages`：它返回的是**模型当前上下文**，发生过压缩后
 * 压缩前的消息已被替换成一条摘要，界面重开会话时只剩压缩点之后的内容。
 * `get_entries` 返回完整 append-only 原始 entry（含压缩前历史与废弃分支），
 * 这里按当前 `leafId → parentId` 选出活动分支，再把原始 message / compaction
 * 映射成界面消息，保证「实时会话里看到的」与「重开 / 切回后看到的」一致。
 *
 * 纯函数、不读文件、不依赖 Pi 内部实现；结构遵循 docs/session-format.md。
 */

import type { AgentMessage, CompactionSummaryMessage } from "../shared/types";

/** 解释一条原始 entry 所需的字段（其余字段忽略）。 */
export interface RawSessionEntry {
  /** entry 类型（message / compaction / branch_summary / model_change …）。 */
  type?: unknown;
  /** 稳定 entry id，用于按 parentId 回溯活动分支。 */
  id?: unknown;
  /** 父 entry id；根节点为 null。 */
  parentId?: unknown;
  /** entry 时间戳（ISO 字符串或毫秒数）。 */
  timestamp?: unknown;
  /** `type: "message"` 时的 AgentMessage 原始对象。 */
  message?: unknown;
  /** `type: "compaction"` 时的摘要正文。 */
  summary?: unknown;
  /** `type: "compaction"` 时的压缩前 token 数。 */
  tokensBefore?: unknown;
}

/** 对象类型守卫：排除 null / 原始值。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * 把 entry 时间戳归一化成毫秒数。
 *
 * 会话文件内层 message 用毫秒数字，外层 entry 用 ISO 字符串；两者都接受。
 *
 * @param timestamp 原始时间戳。
 * @returns 毫秒数；无法解析时为 0（渲染层不依赖时间戳排序，不能因此丢内容）。
 */
function timestampMs(timestamp: unknown): number {
  if (typeof timestamp === "number" && Number.isFinite(timestamp)) return timestamp;
  if (typeof timestamp === "string") {
    const parsed = Date.parse(timestamp);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

/**
 * 按当前 leaf 选出活动分支（根 → 叶）。
 *
 * 规则与 docs/session-format.md 的树结构一致：从 leafId 沿 parentId 回溯后反转；
 * leafId 缺失 / 找不到时回退到追加顺序最后一条（兼容旧会话），leafId 为 null
 * 表示没有活动分支。旧版无 id 的 entry 列表按线性顺序原样使用；同时用 visited
 * 集合防止损坏的循环 parent 链造成死循环。
 *
 * @param entries `get_entries` 返回的原始 entry 列表（追加顺序，可能含废弃分支）。
 * @param leafId 当前叶节点 id（null 表示空会话）。
 * @returns 活动分支上的 entry（根在前）。
 */
export function activeBranchEntries(
  entries: readonly unknown[],
  leafId: unknown,
): RawSessionEntry[] {
  const records = entries.filter(isRecord) as RawSessionEntry[];
  if (records.length === 0) return [];
  if (leafId === null) return [];

  const byId = new Map<string, RawSessionEntry>();
  for (const record of records) {
    if (typeof record.id === "string" && !byId.has(record.id)) {
      byId.set(record.id, record);
    }
  }
  // 旧版 v1 会话 / 手写文件没有 id：保持线性顺序，不因无法回溯而丢历史。
  if (byId.size === 0) return records;

  let leaf: RawSessionEntry | undefined;
  if (typeof leafId === "string" && leafId !== "") {
    leaf = byId.get(leafId);
  }
  leaf ??= records[records.length - 1];
  if (!leaf) return [];

  const path: RawSessionEntry[] = [];
  const visited = new Set<RawSessionEntry>();
  let current: RawSessionEntry | undefined = leaf;
  while (current && !visited.has(current)) {
    visited.add(current);
    path.push(current);
    const parentId: string | null =
      typeof current.parentId === "string" ? current.parentId : null;
    const parent: RawSessionEntry | undefined = parentId ? byId.get(parentId) : undefined;
    current = parent;
  }
  return path.reverse();
}

/**
 * 把一条原始 message entry 归一化成界面可渲染的消息。
 *
 * - `system` 是提示词 / 工具声明，不进入消息流；
 * - `user` / `assistant` / `toolResult` 缺失 content 时补空数组（与 Pi
 *   `sessionEntryToContextMessages` 的容错一致），避免旧会话 / 手改文件让渲染崩溃；
 * - 其它未知 / 仅上下文角色（custom、branchSummary 等）界面目前不渲染，直接跳过；
 * - `bashExecution` 直接透传（正文在顶层 output）。
 *
 * @param raw `entry.message` 原始值。
 * @returns 归一化后的消息；不渲染时返回 null。
 */
function displayMessageFromEntry(raw: unknown): AgentMessage | null {
  if (!isRecord(raw)) return null;
  const role = raw.role;
  if (
    role !== "user" &&
    role !== "assistant" &&
    role !== "toolResult" &&
    role !== "bashExecution"
  ) {
    return null;
  }
  if (
    role !== "bashExecution" &&
    (raw.content === undefined || raw.content === null)
  ) {
    return { ...raw, content: [] } as unknown as AgentMessage;
  }
  return raw as unknown as AgentMessage;
}

/**
 * 把活动分支上的原始 entry 映射成界面消息列表。
 *
 * 与「模型上下文」不同，压缩**不会删掉**压缩前的原始 message：它们在路径里
 * 原样保留并继续渲染，`compaction` entry 在它发生的位置转成一张
 * `compactionSummary` 摘要卡片（与实时压缩结束时归并器插入的卡片同构）。
 * 因此多次压缩会依次出现多张摘要卡，压缩前后原文都留在界面里。
 *
 * @param entries `get_entries` 返回的原始 entry 列表。
 * @param leafId 当前叶节点 id。
 * @returns 按时间顺序排列的界面消息。
 */
export function buildDisplayMessagesFromEntries(
  entries: readonly unknown[],
  leafId: unknown,
): AgentMessage[] {
  const messages: AgentMessage[] = [];
  for (const entry of activeBranchEntries(entries, leafId)) {
    if (entry.type === "message") {
      const message = displayMessageFromEntry(entry.message);
      if (message) messages.push(message);
      continue;
    }
    if (entry.type === "compaction") {
      if (typeof entry.summary !== "string") continue;
      const summary: CompactionSummaryMessage = {
        role: "compactionSummary",
        summary: entry.summary,
        tokensBefore:
          typeof entry.tokensBefore === "number" && Number.isFinite(entry.tokensBefore)
            ? entry.tokensBefore
            : 0,
        timestamp: timestampMs(entry.timestamp),
      };
      messages.push(summary);
    }
  }
  return messages;
}
