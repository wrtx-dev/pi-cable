/**
 * 自绘窗口按钮组的键盘遍历（AGENTS.md §7.5）。
 *
 * 纯函数：方向键在按钮组内循环，Home / End 跳到首尾；其它按键返回 null。
 */

/**
 * 计算下一个应聚焦的窗口按钮下标。
 *
 * @param key 键盘事件 key。
 * @param current 当前焦点下标（焦点不在组内时为 -1）。
 * @param count 按钮数量。
 * @returns 下一个下标；不处理的按键或空组返回 null。
 */
export function nextWindowControlIndex(
  key: string,
  current: number,
  count: number,
): number | null {
  if (count <= 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowRight" || key === "ArrowDown") {
    return current < 0 ? 0 : (current + 1) % count;
  }
  if (key === "ArrowLeft" || key === "ArrowUp") {
    return current < 0 ? count - 1 : (current - 1 + count) % count;
  }
  return null;
}
