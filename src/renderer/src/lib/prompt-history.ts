/**
 * 输入框历史命令导航（AGENTS.md §7.1）。
 *
 * 抽成纯函数的原因：↑ / ↓ 的边界行为（越界、回到草稿、空历史）很容易写错，
 * 而这种错误只在手动敲键盘时才暴露 —— 值得单独覆盖。
 */

/** 一次导航的结果。 */
export interface HistoryNavigation {
  /** 新的浏览下标；null 表示已回到「正在编写」状态。 */
  index: number | null;
  /** 应该放进输入框的文本。 */
  value: string;
}

/**
 * 计算一次 ↑ / ↓ 之后的下标与文本。
 *
 * 语义与 shell 一致：
 * - `up`：往上翻更早的一条；到最早一条就停住（不再变化）；
 * - `down`：往下翻更新的一条；越过最新一条时**回到进入浏览前的草稿**。
 *
 * @param params.history 历史（旧 → 新）。
 * @param params.index 当前浏览下标；null 表示还没进入浏览。
 * @param params.direction 方向。
 * @param params.draft 进入浏览前输入框里的草稿。
 * @returns 新的下标与文本。
 */
export function navigateHistory(params: {
  history: string[];
  index: number | null;
  direction: "up" | "down";
  draft: string;
}): HistoryNavigation {
  const { history, index, direction, draft } = params;
  if (history.length === 0) return { index: null, value: draft };

  if (direction === "up") {
    if (index === null) return { index: history.length - 1, value: history[history.length - 1] as string };
    const next = Math.max(0, index - 1);
    return { index: next, value: history[next] as string };
  }

  // down
  if (index === null) return { index: null, value: draft };
  if (index < history.length - 1) {
    const next = index + 1;
    return { index: next, value: history[next] as string };
  }
  // 已经是最新一条：回草稿。
  return { index: null, value: draft };
}
