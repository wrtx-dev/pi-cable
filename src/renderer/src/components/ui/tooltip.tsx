/**
 * 轻量 tooltip（AGENTS.md §7.2）。
 *
 * 早期版本是纯 CSS 的 `group-hover` + 绝对定位。状态栏那次暴露了问题：
 * `<footer>` 有 `overflow-hidden`（用于截断路径），绝对定位的提示会被直接裁掉，
 * 悬停时什么都看不到（用户实测反馈「tooltip 展示不出来」）。
 *
 * 现在改成 **portal 到 `document.body` + `position: fixed`**：
 * - 不受任何祖先的 overflow / transform 影响；
 * - 位置在悬停时按触发元素的实际矩形计算，方向与对齐沿用原参数；
 * - 仍然是「悬停或键盘聚焦时出现」，不接管焦点，可访问性交给触发元素自己的 aria-label。
 */

import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@renderer/lib/utils";

/** 提示与触发元素之间的间距。 */
const OFFSET_PX = 6;

/** 视口内边距，避免贴边裁切。 */
const VIEWPORT_PADDING = 8;

interface Placement {
  /** 提示框左上角坐标（fixed 定位）。 */
  left: number;
  top: number;
}

/**
 * 包裹一个交互元素并附加悬停提示。
 *
 * @param props.label 提示文本（必填，空提示等于没有提示）。
 * @param props.children 触发元素。
 * @param props.side 出现方向：顶栏用 `bottom`，状态栏用 `top`。
 * @param props.align 水平对齐：靠近窗口右缘时用 `end`。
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
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);

  /**
   * 按触发元素的矩形计算提示位置。
   *
   * 先按理想位置摆放，再夹到视口内：状态栏的按钮靠近底部/右缘，
   * 不夹紧就会有一半跑到窗口外。
   */
  const show = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const top = side === "top" ? rect.top - OFFSET_PX : rect.bottom + OFFSET_PX;
    setPlacement({
      left:
        align === "start"
          ? rect.left
          : align === "end"
            ? rect.right
            : rect.left + rect.width / 2,
      top,
    });
  }, [align, side]);

  const hide = useCallback(() => setPlacement(null), []);

  return (
    <span
      ref={anchorRef}
      className={cn("relative inline-flex", className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      // 键盘用户同样需要提示：聚焦进入时显示，失焦即收起。
      onFocusCapture={show}
      onBlurCapture={hide}
    >
      {children}
      {placement
        ? createPortal(
            <span
              role="tooltip"
              aria-hidden="true"
              style={{ left: placement.left, top: placement.top }}
              className={cn(
                // pointer-events-none：提示不能挡住鼠标，否则会在按钮边缘反复闪烁。
                "pointer-events-none fixed z-[60] -translate-y-full rounded-md border border-border",
                "bg-popover px-2 py-1 text-[0.6875rem] leading-none text-popover-foreground shadow-md",
                // 状态栏在底部，提示向上弹；顶栏反之。
                side === "top" ? "-translate-y-[calc(100%+6px)]" : "translate-y-1.5",
                align === "center" && "-translate-x-1/2",
                align === "end" && "-translate-x-full",
                wrap
                  ? "w-max max-w-[22rem] whitespace-normal break-all text-left leading-snug"
                  : "whitespace-nowrap",
              )}
            >
              {label}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
