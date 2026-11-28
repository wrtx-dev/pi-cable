/**
 * shadcn/ui Button 组件。
 *
 * 通过 `class-variance-authority` 声明变体与尺寸，
 * 保证全应用按钮的视觉与状态一致（AGENTS.md §13）。
 */

import { Slot } from "@radix-ui/react-slot";
import { type VariantProps, cva } from "class-variance-authority";
import * as React from "react";
import { cn } from "@renderer/lib/utils";

/** 按钮的变体与尺寸定义。 */
const buttonVariants = cva(
  // 基础样式：内联居中、圆角、过渡、禁用态、键盘焦点可见。
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /** 主操作：发送、确认。 */
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        /** 次要操作：取消、切换。 */
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        /** 无边框操作：图标按钮、内联动作。 */
        ghost: "hover:bg-accent hover:text-accent-foreground",
        /** 描边操作：工具卡片内的按钮。 */
        outline: "border border-input bg-transparent hover:bg-accent",
        /** 危险操作：中止、删除。 */
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        /** 链接样式。 */
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-10 rounded-md px-6",
        /** 纯图标按钮，宽高相等。 */
        icon: "h-8 w-8",
        "icon-sm": "h-7 w-7",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

/** Button 组件属性。 */
export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  /** 为 true 时把样式与行为传递给子元素（例如包裹链接或自定义标签）。 */
  asChild?: boolean;
}

/**
 * 应用统一按钮。
 *
 * @param props 变体、尺寸与原生按钮属性。
 * @param ref 转发到实际渲染元素。
 */
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    // asChild 时用 Slot 把属性合并进唯一子元素，避免多一层 DOM。
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
