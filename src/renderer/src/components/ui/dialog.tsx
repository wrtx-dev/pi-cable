/**
 * shadcn/ui Dialog 组件族。
 *
 * 用于会话重命名等需要聚焦的小表单。
 */

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import * as React from "react";
import { cn } from "@renderer/lib/utils";

/** 对话框根容器，持有开关状态。 */
const Dialog = DialogPrimitive.Root;

/** 对话框触发按钮。 */
const DialogTrigger = DialogPrimitive.Trigger;

/** 关闭对话框的按钮（可包裹自定义元素）。 */
const DialogClose = DialogPrimitive.Close;

/**
 * 对话框遮罩 + 内容面板。
 *
 * 内容居中显示，遮罩用半透明黑压暗背景。
 *
 * @param props Radix 属性。
 * @param ref 转发到面板元素。
 */
const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    /** 右上角关闭按钮的可访问性文案（由调用方传入已翻译的文本，§18）。 */
    closeLabel?: string;
  }
>(({ className, children, closeLabel = "Close", ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2",
        "rounded-xl border border-border bg-card p-5 text-card-foreground shadow-2xl",
        "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
        className,
      )}
      {...props}
    >
      {children}
      {/* 右上角关闭按钮：图标按钮，带可访问性标签。 */}
      <DialogPrimitive.Close className="absolute right-3 top-3 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none">
        <X className="size-4" />
        <span className="sr-only">{closeLabel}</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

/**
 * 对话框标题（Radix 会据此生成 aria-labelledby）。
 *
 * @param props 原生 div 属性。
 */
function DialogTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <DialogPrimitive.Title
      className={cn("text-sm font-semibold tracking-tight", className)}
      {...props}
    />
  );
}

/**
 * 对话框描述文本。
 *
 * @param props 原生段落属性。
 */
function DialogDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <DialogPrimitive.Description
      className={cn("mt-1.5 text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}

export { Dialog, DialogTrigger, DialogClose, DialogContent, DialogTitle, DialogDescription };
