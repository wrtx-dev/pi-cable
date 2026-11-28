/**
 * shadcn/ui Textarea 组件。
 *
 * 输入区需要可自动增高的多行输入，因此保留原生 textarea 的换行与
 * 输入法行为，只统一外观。
 */

import * as React from "react";
import { cn } from "@renderer/lib/utils";

/**
 * 多行文本输入框。
 *
 * @param props 原生 textarea 属性。
 * @param ref 转发到 textarea 元素。
 */
const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        className={cn(
          // 无边框透明底：输入区由外层容器提供视觉边界。
          "flex w-full resize-none bg-transparent px-1 py-1 text-sm leading-relaxed",
          "placeholder:text-muted-foreground focus-visible:outline-none",
          "disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      />
    );
  },
);
Textarea.displayName = "Textarea";

export { Textarea };
