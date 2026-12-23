/**
 * 通用工具函数。
 */

import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * 合并 Tailwind 类名。
 *
 * `clsx` 负责条件拼接，`twMerge` 负责消解冲突
 * （例如后出现的 `px-4` 覆盖先前的 `px-2`），
 * 这是 shadcn/ui 组件的标准约定。
 *
 * @param inputs 任意类名表达式。
 * @returns 合并后的类名字符串。
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * 把字节数格式化为便于阅读的形式。
 *
 * @param bytes 字节数。
 * @returns 例如 `1.2 KB`；小于 1 KB 时返回 `123 B`。
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

/**
 * 把毫秒耗时格式化为紧凑文本。
 *
 * @param ms 毫秒数。
 * @returns 例如 `820ms` 或 `1.4s`。
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

/**
 * 把 ISO 时间戳格式化为相对时间。
 *
 * 侧边栏用相对时间而非绝对时间，因为用户更关心「多久以前」。
 * 文案来自 i18n 字典，避免出现「界面英文 + 时间中文」（§18）。
 *
 * @param iso ISO 8601 时间字符串。
 * @param t 翻译函数。
 * @param locale 超过一个月时使用的日期 locale。
 * @returns 例如 `刚刚`、`12 分钟前`、`3 天前`、`just now`。
 */
export function formatRelativeTime(
  iso: string,
  t: (key: import("@shared/i18n").MessageKey, params?: Record<string, string | number>) => string,
  locale?: string,
): string {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return "";

  const diffMs = Date.now() - timestamp;
  const minutes = Math.floor(diffMs / 60_000);

  if (minutes < 1) return t("time.justNow");
  if (minutes < 60) return t("time.minutesAgo", { n: minutes });

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("time.hoursAgo", { n: hours });

  const days = Math.floor(hours / 24);
  if (days < 30) return t("time.daysAgo", { n: days });

  // 超过一个月直接显示日期，相对时间已失去意义。
  return new Date(timestamp).toLocaleDateString(locale);
}

/**
 * 从文件路径中取出末段名称。
 *
 * @param path 绝对或相对路径。
 * @returns 文件名；路径为空时返回空字符串。
 */
export function baseName(path: string): string {
  const normalized = path.replace(/[\\/]+$/, "");
  const index = Math.max(normalized.lastIndexOf("/"), normalized.lastIndexOf("\\"));
  return index === -1 ? normalized : normalized.slice(index + 1);
}

/**
 * 把家目录前缀缩写为 `~`。
 *
 * 状态栏与空态都用它展示 workspace 路径，避免长路径挤占空间。
 *
 * @param path 绝对路径。
 * @param home 家目录；未知时原样返回。
 * @returns 缩写后的路径。
 */
export function tilde(path: string, home: string | undefined): string {
  if (!home || home === "/" || home === "\\") return path;
  if (path === home) return "~";
  const sep = home.includes("\\") ? "\\" : "/";
  return path.startsWith(`${home}${sep}`) ? `~${path.slice(home.length)}` : path;
}
