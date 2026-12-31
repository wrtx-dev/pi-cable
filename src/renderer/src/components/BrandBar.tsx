/**
 * 左栏顶部品牌行（AGENTS.md §7.5）。
 *
 * 位置：**红绿灯之下、`＋新建工作区` 之上**，与红绿灯同一列而不是并排 ——
 * macOS 的红绿灯由系统画在窗口左上角（`trafficLightPosition`），品牌行用上内边距
 * 给它让位，而不是横向错开。
 *
 * 图标 32px + 名称 20px / 600，整组在侧栏剩余宽度内横向居中：它同时承担
 * 「这是哪个应用」与「新工作区入口在哪儿」的视觉起点。
 */

import iconUrl from "../../../../resources/icon.svg?url";
import { cn } from "@renderer/lib/utils";

/**
 * 应用标记。
 *
 * @param props.size 渲染尺寸（px）；品牌行与欢迎页均为 32。
 */
export function AppMark({ size = 32 }: { size?: number }): JSX.Element {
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
 * @param props.platform 当前平台：macOS 需要在顶部留出红绿灯高度；未知时按非 macOS 处理。
 */
export function BrandBar({ platform }: { platform: string | undefined }): JSX.Element {
  const isMac = platform === "darwin";

  return (
    <div
      // drag 只作用于这一层；子元素若将来加按钮必须显式 no-drag（§7.5）。
      className={cn(
        "drag-region shrink-0 select-none px-4 pt-3 pb-2",
        // macOS：红绿灯占掉顶部 44px，品牌行从它下面开始（不是并排）。
        isMac && "pt-[44px]",
      )}
    >
      <div className="flex items-center justify-center gap-3">
        <AppMark size={32} />
        <span className="t-display text-xl leading-none">Pi Cable</span>
      </div>
    </div>
  );
}
