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

/** 金额格式化器缓存：同一 locale + 小数位复用 Intl.NumberFormat 实例。 */
const costFormatters = new Map<string, Intl.NumberFormat>();

/**
 * 取（或创建）指定 locale 的美元货币格式化器。
 *
 * @param locale 界面语言（`zh-CN` / `en-US`）；省略按英文。
 * @param fractionDigits 小数位数（0 用 2 位，正数用 4 位）。
 * @returns `Intl.NumberFormat` 实例。
 */
function costFormatter(locale: string | undefined, fractionDigits: number): Intl.NumberFormat {
  const resolvedLocale = locale ?? "en-US";
  const key = `${resolvedLocale}|${fractionDigits}`;
  const cached = costFormatters.get(key);
  if (cached) return cached;
  const formatter = new Intl.NumberFormat(resolvedLocale, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  costFormatters.set(key, formatter);
  return formatter;
}

/**
 * 格式化为美元金额（按当前语言输出货币符号 / 分隔符）。
 *
 * @param value 美元数；`null` / `undefined` / 非有限值表示「未知」。
 * @param locale 界面语言；省略按英文格式。
 * @returns 例如 `$0.0237` / `US$0.0237`；极小时显示 `< …0.0001`；未知时显示 `—`。
 */
export function formatCost(value: number | null | undefined, locale?: string): string {
  // 未知与「真的是 0」必须区分：未知显示占位符，0 才是货币零值。
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (value <= 0) return costFormatter(locale, 2).format(0);
  if (value < 0.0001) return `< ${costFormatter(locale, 4).format(0.0001)}`;
  return costFormatter(locale, 4).format(value);
}
