/**
 * 消息流滚动位置辅助函数。
 *
 * 过程折叠区展开后，标题条会吸附在视口顶部；在展开内容深处点击「收起」时，
 * 内容高度骤减会让标题条回到原位置（通常在视口上方）。这里计算需要回滚的
 * scrollTop，让刚收起的分组标题重新出现在视口顶部，避免用户迷失在别处。
 */

/**
 * 收起过程分组后，把已经跑到视口上方的标题条拉回视口顶部。
 *
 * @param scrollTop 当前滚动容器的 scrollTop。
 * @param headerTop 收起后标题条的视口坐标（`getBoundingClientRect().top`）。
 * @param viewportTop 滚动容器的视口坐标（`getBoundingClientRect().top`）。
 * @returns 调整后的 scrollTop；标题仍在视口内（或下方）时原样返回。
 */
export function revealCollapsedHeaderScrollTop(
  scrollTop: number,
  headerTop: number,
  viewportTop: number,
): number {
  if (headerTop >= viewportTop) return scrollTop;
  return Math.max(0, scrollTop + (headerTop - viewportTop));
}
