/**
 * 扩展提问长题干的折叠判定（AGENTS.md §7.11、M109）。
 *
 * 长题干（例如 ask_user_question 把整份规格列表放进题干）会把抽屉撑成
 * 一堵密排文字墙，选项被挤到下方；这里只做保守判定：超过 4 行或 320 字符
 * 就默认折叠为 4 行并提供展开按钮，短题干保持完全展开。
 */

/** 默认折叠展示的最大行数（与抽屉的 `line-clamp-4` 一致）。 */
export const PROMPT_COLLAPSE_LINES = 4;

/** 折叠判定的字符阈值：短文本即使换行多也通常一眼可读。 */
export const PROMPT_COLLAPSE_CHARS = 320;

/**
 * 判断题干是否需要预设折叠。
 *
 * 只按文本本身判断，不依赖 DOM 测量（纯函数便于单测，也不会在渲染前抖动）。
 *
 * @param text 题干正文（已去除首尾空白）。
 * @returns 超过行数或字符阈值时返回 true。
 */
export function isLongPrompt(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === "") return false;
  if (trimmed.length > PROMPT_COLLAPSE_CHARS) return true;
  return trimmed.split(/\r?\n/u).length > PROMPT_COLLAPSE_LINES;
}
