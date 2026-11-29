/**
 * 缓存命中率计算（AGENTS.md §7.9）。
 *
 * 口径与 Pi 自己的 `core/cache-stats.ts` 保持一致：
 * **提示 token = input + cacheRead + cacheWrite**，命中率 = cacheRead / 提示 token。
 * 采用同一分母的原因：
 * - `cacheWrite` 的 token 同样是这一次请求喂给模型的提示内容，只是第一次写入缓存，
 *   把它排除在分母外会让「首轮大量写缓存」的会话显示成 100% 命中，虚高；
 * - 与 Pi 在 TUI 里判定「缓存浪费」的算法同源，两处数字不会互相矛盾。
 *
 * 本模块是纯函数，不触碰 React 与 IPC，便于单独推理。
 */

import type { AgentMessage } from "@shared/types";

/** 一次用量中与缓存命中率相关的分项（`Usage` 与 `SessionStats.tokens` 都满足它）。 */
export interface CacheUsageLike {
  /** 正常计费的输入 token（未命中缓存的那部分）。 */
  input: number;
  /** 命中提供方缓存的输入 token。 */
  cacheRead: number;
  /** 写入提供方缓存的输入 token。 */
  cacheWrite: number;
}

/** 缓存命中率的计算结果。 */
export interface CacheHit {
  /**
   * 命中率，取值 0–1；`null` 表示没有任何提示 token（网络请求尚未发生，
   * 或提供方未回报用量），此时不应显示数字。
   */
  rate: number | null;
  /** 提示 token 总数 = input + cacheRead + cacheWrite。 */
  promptTokens: number;
  /** 其中命中缓存的 token 数。 */
  cachedTokens: number;
  /**
   * 提供方是否报告过缓存活动（读取或写入 > 0）。
   *
   * 用来区分两种「0%」：支持缓存但本轮全miss（有意义，要显示），
   * 与提供方根本不支持 prompt 缓存（无意义，显示 0% 只是噪声）。
   * 判定方式与 Pi 的 `reportedCache` 一致。
   */
  reported: boolean;
}

/** 无数据时的结果：既不显示数字，也不声称「无缓存活动」。 */
export const emptyCacheHit: CacheHit = {
  rate: null,
  promptTokens: 0,
  cachedTokens: 0,
  reported: false,
};

/**
 * 把可能缺失 / 非数字的用量字段收敛为非负整数。
 *
 * @param value 原始值。
 * @returns 有限数字原样返回，其余回退为 0。
 */
function safeCount(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * 由一份用量数据算出缓存命中率。
 *
 * @param usage 单条消息的 `usage` 或会话累计的 `tokens`；允许缺席。
 * @returns 命中率结果；没有提示 token 时 `rate` 为 `null`。
 */
export function usageCacheHit(usage: CacheUsageLike | null | undefined): CacheHit {
  if (!usage) return emptyCacheHit;

  const input = safeCount(usage.input);
  const cachedTokens = safeCount(usage.cacheRead);
  const cacheWrite = safeCount(usage.cacheWrite);
  const promptTokens = input + cachedTokens + cacheWrite;

  return {
    rate: promptTokens > 0 ? cachedTokens / promptTokens : null,
    promptTokens,
    cachedTokens,
    reported: cachedTokens + cacheWrite > 0,
  };
}

/**
 * 取「本轮」的缓存命中率：最后一条带用量的助手消息。
 *
 * 为什么取最后一条而不是把整段会话再累加一遍：
 * - 会话累计值已经由 `get_session_stats` 给出（状态栏显示的就是它），
 *   这里只需要一个能反映「刚才这一轮」的即时数字；
 * - 流式过程中 `chat-state` 会把 `message_update.usage` 挂到消息上，
 *   因此这个值会随流式推进自然更新，不需要额外的 IPC。
 *
 * @param messages 当前会话的消息列表（按时间顺序）。
 * @returns 命中率结果；没有可用助手消息时返回 `null`。
 */
export function lastTurnCacheHit(messages: readonly AgentMessage[]): CacheHit | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== "assistant") continue;
    const hit = usageCacheHit(message.usage);
    // 流式刚插入的空骨架用量全为 0，跳过它继续往前找，避免状态栏闪一下「—」。
    if (hit.promptTokens > 0) return hit;
  }
  return null;
}

/**
 * 把命中率格式化为展示文本。
 *
 * 统一取整（§7.9：百分比取整），避免小数位变化导致状态栏宽度抖动。
 *
 * @param hit 命中率结果。
 * @returns 例如 `92%`；无数据或提供方不支持缓存读取时返回 `null`（调用方据此隐藏）。
 */
export function formatCacheHit(hit: CacheHit | null): string | null {
  if (!hit || hit.rate === null) return null;
  return `${Math.round(hit.rate * 100)}%`;
}
