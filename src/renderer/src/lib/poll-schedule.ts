/**
 * 远程主机会话轮询的错峰计算（AGENTS.md §4.2、§7.7）。
 *
 * 纯函数便于单测：大量已导入主机不能在 30s 到点时同时各起一条 ssh。
 */

/**
 * 计算第 i 台主机的首轮延迟步长（整个轮询周期均分）。
 *
 * @param hostCount 主机数量。
 * @param intervalMs 轮询周期（默认 30s）。
 * @returns 相邻主机的启动间隔；只有 0/1 台时为 0。
 */
export function computePollStaggerMs(hostCount: number, intervalMs = 30_000): number {
  if (!Number.isFinite(hostCount) || hostCount <= 1) return 0;
  return Math.max(1, Math.floor(intervalMs / hostCount));
}
