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

/**
 * 计算「瞬时速度」的最小采样窗口。
 *
 * 逐 token 的增量在几十毫秒内抖动极大（一批 token 一起到），因此只在窗口
 * 至少 250ms 时才算一次新值，并对结果做指数平滑。
 */
const SAMPLE_WINDOW_MS = 250;

/** 指数平滑系数：新样本占 40%，旧值占 60%（避免数字跳来跳去）。 */
const SMOOTHING = 0.4;

/** 参与「运行中」计时的最小输出 token 数。 */
const MIN_OUTPUT_TOKENS = 1;

/** 一次运行中吞吐量的计算状态。 */
export interface ThroughputState {
  /** 本轮（当前助手消息）开始时间（毫秒），未在运行中时为 null。 */
  startedAt: number | null;
  /** 最近一次观察到的累计输出 token（用于对外展示与结束时的兜底）。 */
  outputTokens: number;
  /** 最近一次计算出的 tok/s；null 表示样本不足。 */
  tokensPerSecond: number | null;
  /** 上一次采样时间：与 `sampleTokens` 一起算「瞬时」增量。 */
  sampleAt: number | null;
  /** 上一次采样时的累计输出 token。 */
  sampleTokens: number;
}

/** 空闲状态：未开始任何计时。 */
export const idleThroughput: ThroughputState = {
  startedAt: null,
  outputTokens: 0,
  tokensPerSecond: null,
  sampleAt: null,
  sampleTokens: 0,
};

/**
 * 开始一轮计时。
 *
 * @param now 当前时间戳（毫秒）。
 * @returns 归零后的状态。
 */
export function startThroughput(now: number = Date.now()): ThroughputState {
  return {
    startedAt: now,
    outputTokens: 0,
    tokensPerSecond: null,
    sampleAt: now,
    sampleTokens: 0,
  };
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
  /*
   * 为什么用「增量 / 采样窗口」而不是「累计 / 总耗时」：
   *
   * 一轮里 `usage.output` 是**当前助手消息**的累计值，而总耗时里还包含工具执行、
   * 模型思考等没有输出的时间（一次 bash 可能几十秒）。用累计除总耗时，
   * 会在工具调用后把速度拉低到个位数，用户看到的「tok/s 不准」就是这么来的。
   *
   * 这里改成：每 250ms 取一次增量，算瞬时速度再做指数平滑 —— 与 TUI / 各家的
   * 做法一致，反映的是「模型现在吐字有多快」。
   */
  if (state.sampleAt === null) {
    return {
      startedAt: state.startedAt ?? now,
      outputTokens,
      tokensPerSecond: state.tokensPerSecond,
      sampleAt: now,
      sampleTokens: outputTokens,
    };
  }

  const elapsed = now - state.sampleAt;
  if (elapsed < SAMPLE_WINDOW_MS) {
    // 窗口太短：只更新累计值，速度沿用上一轮（否则数字会随每批 token 抖动）。
    return { ...state, outputTokens };
  }

  const deltaTokens = outputTokens - state.sampleTokens;
  const next: ThroughputState = {
    startedAt: state.startedAt ?? now,
    outputTokens,
    tokensPerSecond: state.tokensPerSecond,
    sampleAt: now,
    sampleTokens: outputTokens,
  };
  if (deltaTokens <= 0) return next;

  const instant = (deltaTokens / elapsed) * 1000;
  next.tokensPerSecond =
    state.tokensPerSecond === null
      ? Math.round(instant)
      : Math.round(state.tokensPerSecond * (1 - SMOOTHING) + instant * SMOOTHING);
  return next;
}

/**
 * 用一次已完成消息的数据计算最终吞吐量。
 *
 * 优先用**客户端测得的单条消息耗时**（`message_start` → `message_end`）：
 * 它只包含这条消息的生成时间。Pi 消息上的 `durationMs` 语义没有明确文档，
 * 若它把工具执行算进去，会把速度压得很低 —— 因此只作为客户端计时的兜底。
 *
 * @param outputTokens 该消息的输出 token 数。
 * @param elapsedMs 客户端测得的单条消息耗时。
 * @param fallbackDurationMs 客户端计时不可用时的兜底（Pi 的 `durationMs`）。
 * @returns 取整后的 tok/s；样本不足返回 null。
 */
export function finalThroughput(
  outputTokens: number,
  elapsedMs: number | undefined,
  fallbackDurationMs: number | undefined,
): number | null {
  const elapsed = elapsedMs ?? fallbackDurationMs;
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
