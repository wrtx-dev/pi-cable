/**
 * 上下文占用环的几何计算（AGENTS.md §7.9）。
 *
 * 抽成纯函数是为了能单测：占比 → 弧长这件事看着简单，但边界（0%、100%、
 * 刚压缩完的 null、以及「0.3% 画出来和 0% 一样」）都要有一个明确答案。
 */

/** 圆环周长的默认半径（与组件里的 viewBox 对应）。 */
export const CONTEXT_RING_RADIUS = 6.5;

/**
 * 计算周长。
 *
 * @param radius 半径。
 * @returns 周长。
 */
export function ringCircumference(radius = CONTEXT_RING_RADIUS): number {
  return 2 * Math.PI * radius;
}

/**
 * 占比对应的弧长。
 *
 * 规则：
 * - `null`（刚压缩完 / 无数据）→ 0：只画底色轨道，与状态栏的 `—` 对应；
 * - 0% → 0；
 * - 0% < p < 2% → 按 2% 画：0.3% 与 0% 在 14px 的环上无法区分，
 *   给一个最小可见弧，避免「明明占了却显示成空」；
 * - 其余按真实比例，上限 100%。
 *
 * @param percent 百分比；null 表示无有效用量。
 * @param circumference 周长。
 * @returns 需要绘制的弧长（0..circumference）。
 */
export function contextRingDash(
  percent: number | null,
  circumference = ringCircumference(),
): number {
  if (percent === null || !Number.isFinite(percent) || percent <= 0) return 0;
  const clamped = Math.min(100, percent);
  const effective = clamped < 2 ? 2 : clamped;
  return (effective / 100) * circumference;
}

/**
 * 占比对应的颜色意图（环与数字共用同一套阈值）。
 *
 * @param percent 百分比；null 表示无有效用量。
 * @returns `empty` / `normal` / `warning` / `danger`。
 */
export function contextRingTone(percent: number | null): "empty" | "normal" | "warning" | "danger" {
  if (percent === null || !Number.isFinite(percent)) return "empty";
  if (percent >= 90) return "danger";
  if (percent >= 70) return "warning";
  return "normal";
}
