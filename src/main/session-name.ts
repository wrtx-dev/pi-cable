/**
 * 会话名校验与清洗（AGENTS.md §10）。
 *
 * 名字会原样写进会话文件、再被侧边栏单行渲染，因此必须在主进程收紧：
 * 渲染层传来的字符串不可信（可能是空串、带换行或控制字符、超长）。
 */

/** 会话名长度上限：侧边栏单行显示，200 字符已经足够。 */
const MAX_LENGTH = 200;

/**
 * 清洗会话名。
 *
 * 规则：控制字符（含换行、制表）转空格 → 连续空白折叠成一个 → 去首尾空白 → 截断到上限。
 *
 * @param raw 渲染层传来的名字。
 * @returns 清洗后的名字；清洗后为空时返回 null（调用方应报错）。
 */
export function sanitizeSessionName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, MAX_LENGTH);
  return cleaned === "" ? null : cleaned;
}
