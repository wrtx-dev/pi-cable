/**
 * 数字与金额的展示格式（AGENTS.md §7.9）。
 *
 * 状态栏、用量浮层、压缩确认框与会话信息弹窗都要显示同一批数字，
 * 口径必须一致（否则同一个 token 数在两处写出不同字符串）。
 * 早先 `formatCompact` 住在 `UsagePopover.tsx` 里，被 4 个组件跨文件导入；
 * 收进 `lib/` 后既符合「纯逻辑放 lib」的约定，也能被单测直接覆盖。
 */

/**
 * 把数字压缩成便于阅读的形式。
 *
 * @param value 原始数值。
 * @returns 例如 `62.4k`、`1.2M`；非有限值返回 `—`（不能显示 `NaN`）。
 */
export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

/**
 * 紧凑但去掉多余的 `.0`（`200.0k` → `200k`、`1.0M` → `1M`）。
 *
 * 状态栏里 `tokens/window` 会同时出现两个数字，保留 `.0` 既占宽又噪声。
 *
 * @param value 原始数值。
 * @returns 例如 `200k`、`1M`、`5.3k`。
 */
export function formatCompactShort(value: number): string {
  return formatCompact(value).replace(/\.0(?=[kM])/u, "");
}

/**
 * 格式化为美元金额。
 *
 * @param value 美元数；`null` / `undefined` / 非有限值表示「未知」。
 * @returns 例如 `$0.0237`；极小时显示 `< $0.0001`；未知时显示 `—`。
 */
export function formatCost(value: number | null | undefined): string {
  // 未知与「真的是 0」必须区分：未知显示占位符，0 才是 $0.00。
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (value <= 0) return "$0.00";
  if (value < 0.0001) return "< $0.0001";
  return `$${value.toFixed(4)}`;
}
