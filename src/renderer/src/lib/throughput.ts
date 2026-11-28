/**
 * token 吞吐量估算（AGENTS.md §7.9）。
 *
 * 两个来源：
 * - **流式中**：用累计 `usage.output` 除以客户端测得的耗时，反映实时速度；
 * - **结束后**：用消息上的 `durationMs`（Pi 记录的 execute 耗时）算最终值。
 *
 * `durationMs` 并未出现在 Pi 的类型声明里，但确实写在持久化的 assistant 消息中，
 * 因此必须防御性读取，缺失时回退到客户端计时。
 */

/** 显示吞吐量所需的最小运行时长，低于它数字会剧烈跳动。 */
const MIN_ELAPSED_MS = 500;

/** 参与「运行中」计时的最小输出 token 数。 */
const MIN_OUTPUT_TOKENS = 1;

/** 一次运行中吞吐量的计算状态。 */
export interface ThroughputState {
  /** 本轮开始时间（毫秒），未在运行中时为 null。 */
  startedAt: number | null;
  /** 最近一次观察到的累计输出 token。 */
  outputTokens: number;
  /** 最近一次计算出的 tok/s；null 表示样本不足。 */
  tokensPerSecond: number | null;
}

/** 空闲状态：未开始任何计时。 */
export const idleThroughput: ThroughputState = {
  startedAt: null,
  outputTokens: 0,
  tokensPerSecond: null,
};

/**
 * 开始一轮计时。
 *
 * @param now 当前时间戳（毫秒）。
 * @returns 归零后的状态。
 */
export function startThroughput(now: number = Date.now()): ThroughputState {
  return { startedAt: now, outputTokens: 0, tokensPerSecond: null };
}

/**
 * 用最新累计输出量更新吞吐估算。
 *
 * 只在样本足够时更新 `tokensPerSecond`：耗时太短或输出为 0 时保持上一次的值，
 * 避免状态栏在首帧闪出 `Infinity` 或离谱数字。
 *
 * @param state 当前状态。
 * @param outputTokens 提供方累计回报的输出 token 数。
 * @param now 当前时间戳（毫秒）。
 * @returns 新状态。
 */
export function updateThroughput(
  state: ThroughputState,
  outputTokens: number,
  now: number = Date.now(),
): ThroughputState {
  // 计时尚未开始（例如先收到 usage 后收到 agent_start）时补一个起点。
  const startedAt = state.startedAt ?? now;
  const elapsed = now - startedAt;

  const enoughTokens = outputTokens >= MIN_OUTPUT_TOKENS;
  const enoughTime = elapsed >= MIN_ELAPSED_MS;

  return {
    startedAt,
    outputTokens,
    tokensPerSecond:
      enoughTokens && enoughTime ? Math.round((outputTokens / elapsed) * 1000) : state.tokensPerSecond,
  };
}

/**
 * 用一次已完成消息的权威数据计算最终吞吐量。
 *
 * @param outputTokens 该消息的输出 token 数。
 * @param durationMs Pi 记录的耗时；缺失时传 undefined。
 * @param fallbackElapsedMs 客户端测得的耗时，作为 `durationMs` 缺失时的替代。
 * @returns 取整后的 tok/s；样本不足返回 null。
 */
export function finalThroughput(
  outputTokens: number,
  durationMs: number | undefined,
  fallbackElapsedMs: number | undefined,
): number | null {
  const elapsed = durationMs ?? fallbackElapsedMs;
  if (!elapsed || elapsed < MIN_ELAPSED_MS || outputTokens < MIN_OUTPUT_TOKENS) return null;
  return Math.round((outputTokens / elapsed) * 1000);
}

/**
 * 从任意消息对象中尽力读取 `durationMs`。
 *
 * Pi 的类型声明里没有这个字段，但它实际会出现在事件与持久化消息上；
 * 这里集中做一次安全读取，避免各处散落 `as any`。
 *
 * @param message 助手消息对象。
 * @returns 毫秒数；不可用时返回 undefined。
 */
export function readDurationMs(message: unknown): number | undefined {
  if (!message || typeof message !== "object") return undefined;
  const value = (message as Record<string, unknown>).durationMs;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
