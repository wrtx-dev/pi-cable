/**
 * 从扩展提问的文本里解析「编号选项」（AGENTS.md §7.11）。
 *
 * 背景：Pi 的 `ctx.ui.select` 只能单选，所以扩展想做**多选**时只能退化成
 * `ctx.ui.input("选择要启用的功能：\n1) 登录\n2) 支付\n3) 搜索", "如 1,3")`，
 * 用户得手敲 `1,3`。这里把这种「题干里自带的编号列表」解析出来，
 * 交给抽屉渲染成勾选项；提交时仍按扩展的约定回 `1,3` 这种文本。
 *
 * 只做保守识别：至少要 2 项，且每一项都带编号（`1.` / `1)` / `[1]` / `1、` / `A)`）。
 */

/** 一个可选条目：`key` 是用户原本要输入的编号，`label` 是去掉编号后的文案。 */
export interface ChoiceOption {
  key: string;
  label: string;
}

/**
 * 单行的编号格式。
 *
 * - `1. foo` / `1) foo` / `1、foo` / `1: foo`
 * - `[1] foo`
 * - `A) foo` / `a. foo`
 */
const ITEM_PATTERN = /^\s*(?:\[(\d{1,2})\]|(\d{1,2})\s*[).、:：]|([A-Za-z])\s*[).、:：])\s*(.+?)\s*$/u;

/**
 * 解析题干里的编号列表。
 *
 * @param text 题干（可能多行）。
 * @returns `intro` 为去掉列表行后的说明，`options` 为解析出的条目；
 *   不足 2 项时返回 null（调用方退回普通输入框）。
 */
export function parseNumberedOptions(
  text: string,
): { intro: string; options: ChoiceOption[] } | null {
  if (!text) return null;

  const options: ChoiceOption[] = [];
  const introLines: string[] = [];
  for (const line of text.split("\n")) {
    const match = ITEM_PATTERN.exec(line);
    if (!match) {
      introLines.push(line);
      continue;
    }
    const key = match[1] ?? match[2] ?? match[3];
    const label = match[4];
    if (!key || !label || label.length === 0) {
      introLines.push(line);
      continue;
    }
    options.push({ key, label });
  }

  // 少于两项就不是「多选列表」，可能只是正文里的编号句子。
  if (options.length < 2) return null;

  return { intro: introLines.join("\n").trim(), options };
}

/**
 * 判断这道题是否更像「多选」。
 *
 * 依据（任一命中即多选）：题干出现「多选 / 哪些 / 多个 / 可多选」，
 * 或占位提示里出现逗号（扩展常写 `如 1,3`）。
 *
 * @param title 题干。
 * @param placeholder 占位提示。
 * @returns 多选返回 true，否则按单选处理。
 */
export function isMultiSelectHint(title: string, placeholder?: string): boolean {
  if (/多选|哪些|多个|任意项|可多选|multiple choices/iu.test(title)) return true;
  if (placeholder && /[,，]/u.test(placeholder)) return true;
  return false;
}

/**
 * 把用户勾选的编号拼成扩展期待的文本。
 *
 * @param keys 选中的编号（保持它们在选项里的顺序）。
 * @returns 例如 `1,3`；没有选择时为空串。
 */
export function composeChoiceAnswer(keys: string[]): string {
  return keys.join(",");
}
