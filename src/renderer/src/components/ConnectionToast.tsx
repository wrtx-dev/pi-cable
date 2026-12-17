/**
 * 远程连接状态提示（AGENTS.md §4.2）。
 *
 * 连远端是**慢操作**（一次 ssh 握手 + 一次目录遍历，通常 1–3 秒），而侧栏
 * 只有一行「正在读取会话…」，容易被忽略。这里在主区顶部中间给一条轻提示，
 * 把「正在连 / 连上了几个会话 / 为什么没连上」讲清楚。
 *
 * 刻意不做成右下角的通用 toast：它描述的是**当前正在看的那个分区**，
 * 放在主区顶部与视线同列，且不遮挡对话（`pointer-events-none`）。
 */

import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { cn } from "@renderer/lib/utils";

/** 一条连接提示。 */
export interface ConnectionToastState {
  /** `loading` 不会自动消失；`ok` / `error` 由调用方计时收起。 */
  kind: "loading" | "ok" | "error";
  /** 展示文案（已翻译）。 */
  message: string;
}

/**
 * 连接状态提示条。
 *
 * @param props.toast 当前提示；null 时不渲染。
 */
export function ConnectionToast({ toast }: { toast: ConnectionToastState | null }): JSX.Element | null {
  if (!toast) return null;

  const tone =
    toast.kind === "error"
      ? "border-destructive/30 bg-destructive/5 text-destructive"
      : toast.kind === "ok"
        ? "border-border bg-popover text-foreground"
        : "border-border bg-popover text-muted-foreground";

  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-30 flex justify-center px-4">
      <div
        role="status"
        aria-live="polite"
        data-connection-toast={toast.kind}
        className={cn(
          "flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-xs shadow-sm",
          "animate-fade-in selectable",
          tone,
        )}
      >
        {toast.kind === "loading" ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" />
        ) : toast.kind === "ok" ? (
          <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <AlertTriangle className="size-3.5 shrink-0" />
        )}
        <span className="min-w-0 truncate">{toast.message}</span>
      </div>
    </div>
  );
}
