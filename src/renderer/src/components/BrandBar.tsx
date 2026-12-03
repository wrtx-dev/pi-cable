/**
 * 左栏顶部品牌行（AGENTS.md §7.5）。
 *
 * 产品名与图标从原来的顶部横栏搬到左栏顶部：红绿灯（macOS）之下、
 * `＋新建工作区` 之上。它随侧栏一起移动，侧栏折叠时一起消失。
 *
 * 整行都是拖拽区：无边框窗口必须始终有一块可拖动窗口的地方，
 * 而左栏顶部是唯一不会被列表滚动带走的稳定区域。
 *
 * 图标**直接引用 `resources/icon.svg`**（§17.4：矢量源只有一份，
 * 组件里不再手绘复制品）；欢迎页的 56px 大标也复用同一个组件。
 */

import iconUrl from "../../../../resources/icon.svg?url";

/** macOS 红绿灯占用的宽度（含左侧内边距），与主进程 `trafficLightPosition` 对应。 */
const MAC_TRAFFIC_LIGHT_WIDTH = 76;

/**
 * 应用标记。
 *
 * @param props.size 渲染尺寸（px）；品牌行 24、欢迎页 56。
 */
export function AppMark({ size = 24 }: { size?: number }): JSX.Element {
  return (
    <img
      src={iconUrl}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      // 图标本身就是圆角方，不要再裁一次；`draggable=false` 避免拖图时把窗口拖走。
      draggable={false}
      className="shrink-0 select-none"
    />
  );
}

/**
 * 左栏品牌行。
 *
 * @param props.platform 当前平台，用于给 macOS 红绿灯让位；未知时按非 macOS 处理。
 */
export function BrandBar({ platform }: { platform: string | undefined }): JSX.Element {
  const isMac = platform === "darwin";

  return (
    <div
      // drag 只作用于这一层；子元素若将来加按钮必须显式 no-drag（§7.5）。
      className="drag-region flex h-11 shrink-0 select-none items-center gap-2 pl-4"
      style={isMac ? { paddingLeft: MAC_TRAFFIC_LIGHT_WIDTH } : undefined}
    >
      <AppMark />
      <span className="t-display text-base">Pi Cable</span>
    </div>
  );
}
