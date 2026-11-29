/**
 * 扩展通知与状态块（docs/rpc-extension-ui.md）。
 *
 * 两个小组件：
 * - `ExtensionUiToasts`：`notify` 的瞬时提示，右上角堆叠，点关闭或到点自动消失；
 * - `ExtensionUiWidget`：`setWidget` 的文本块，渲染在输入框上 / 下。
 *
 * 都只负责展示，状态由 `useExtensionUi` 维护。
 */

import { AlertTriangle, Info, X } from "lucide-react";
import type {
  ExtensionUiToast,
  ExtensionUiWidgetState,
} from "@renderer/hooks/useExtensionUi";
import { cn } from "@renderer/lib/utils";

/** 通知配色：与状态栏、错误横幅保持同一套语义色。 */
const TOAST_STYLE: Record<ExtensionUiToast["kind"], { box: string; icon: typeof Info }> = {
  info: { box: "border-border bg-card text-foreground", icon: Info },
  warning: { box: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400", icon: AlertTriangle },
  error: { box: "border-destructive/40 bg-destructive/10 text-destructive", icon: AlertTriangle },
};

/**
 * 右上角通知堆叠。
 *
 * @param props.toasts 当前通知列表。
 * @param props.onDismiss 关闭一条通知。
 * @param props.closeLabel 关闭按钮的可访问性文案。
 */
export function ExtensionUiToasts({
  toasts,
  onDismiss,
  closeLabel,
}: {
  toasts: ExtensionUiToast[];
  onDismiss: (id: string) => void;
  closeLabel: string;
}): JSX.Element | null {
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-4 top-12 z-40 flex w-80 flex-col gap-2">
      {toasts.map((toast) => {
        const style = TOAST_STYLE[toast.kind];
        const Icon = style.icon;
        return (
          <div
            key={toast.id}
            className={cn(
              "pointer-events-auto flex items-start gap-2 rounded-lg border px-3 py-2 shadow-lg",
              style.box,
            )}
          >
            <Icon className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-xs">
              {toast.message}
            </span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              aria-label={closeLabel}
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/**
 * 扩展文本块（`setWidget`）。
 *
 * 高度受限并内部滚动：扩展可能塞很多行，不能让它把对话区挤没。
 *
 * @param props.lines 文本行。
 * @param props.placement 相对输入框的位置。
 * @param props.label 可访问性标签（说明这是扩展提供的块）。
 */
export function ExtensionUiWidget({
  lines,
  placement,
  label,
}: {
  lines: string[];
  placement: "above" | "below";
  label: string;
}): JSX.Element | null {
  if (lines.length === 0) return null;

  return (
    <div
      className={cn(
        "mx-auto w-full max-w-[46rem] px-1",
        placement === "above" ? "mb-1.5" : "mt-1.5",
      )}
      aria-label={label}
      title={label}
    >
      <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted/40 px-2.5 py-1.5 font-mono text-[0.6875rem] leading-relaxed text-muted-foreground">
        {lines.join("\n")}
      </pre>
    </div>
  );
}

/** 供调用方一次性渲染上 / 下两块。 */
export function ExtensionUiWidgets({
  widget,
  label,
}: {
  widget: ExtensionUiWidgetState;
  label: string;
}): JSX.Element {
  return (
    <>
      <ExtensionUiWidget lines={widget.above} placement="above" label={label} />
      <ExtensionUiWidget lines={widget.below} placement="below" label={label} />
    </>
  );
}
