/**
 * 轻量 tooltip（AGENTS.md §7.2 的最小实现）。
 *
 * 为什么不用第三方：
 * - 现有界面里的图标按钮全靠原生 `title`，悬停要等 1s 才出现，图标多了就不可发现；
 * - 引入 Radix Tooltip 会带来新依赖与一层 Provider，而这里只需要「悬停/聚焦出提示」。
 *
 * 实现要点：
 * - 纯 CSS，不接管键盘与焦点：悬停走 `group-hover`，
 *   键盘焦点走 `globals.css` 里的 `.tip-group:has(:focus-visible)`。
 *   不用 `group-focus-within`：鼠标点过的按钮会长期持有焦点，提示会一直挂着不消失；
 * - 提示元素 `aria-hidden`，可访问性交给触发元素自己的 `aria-label`
 *   （避免屏幕阅读器把同一句话读两遍）；
 * - 默认 `whitespace-nowrap`，路径这类长文本用 `wrap` 换成可断行。
 *
 * 使用约定：只包裹**单个**可交互元素（button 等），不要包裹整段布局。
 */

import { cn } from "@renderer/lib/utils";

/**
 * 包裹一个交互元素并附加悬停提示。
 *
 * @param props.label 提示文本（必填，禁止空字符串——空提示等于没有提示）。
 * @param props.children 触发元素。
 * @param props.side 提示出现方向：按钮在顶栏用 `bottom`，在状态栏用 `top`。
 * @param props.align 水平对齐：靠近窗口右缘时用 `end`，避免提示溢出屏幕。
 * @param props.wrap 长文本（如绝对路径）设为 true，允许换行。
 * @param props.className 追加到包裹元素的类名（例如需要 `shrink-0`）。
 */
export function Tooltip({
  label,
  children,
  side = "bottom",
  align = "center",
  wrap = false,
  className,
}: {
  label: string;
  children: React.ReactNode;
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
  wrap?: boolean;
  className?: string;
}): JSX.Element {
  return (
    <span className={cn("tip-group group/tip relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        aria-hidden="true"
        // pointer-events-none：提示不能挡住鼠标，否则会在按钮边缘反复闪烁。
        className={cn(
          "pointer-events-none absolute z-50 rounded-md border border-border bg-popover",
          "px-2 py-1 text-[0.6875rem] leading-none text-popover-foreground shadow-md",
          "opacity-0 transition-opacity duration-100",
          "group-hover/tip:opacity-100",
          side === "bottom" ? "top-full mt-1.5" : "bottom-full mb-1.5",
          align === "center" && "left-1/2 -translate-x-1/2",
          align === "start" && "left-0",
          align === "end" && "right-0",
          wrap ? "w-max max-w-[22rem] whitespace-normal break-all text-left leading-snug" : "whitespace-nowrap",
        )}
      >
        {label}
      </span>
    </span>
  );
}
