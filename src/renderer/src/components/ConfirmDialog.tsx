/**
 * 通用确认框（AGENTS.md §7.12）。
 *
 * 比 `window.confirm` 可控：沿用应用的对话框样式与主题，且支持自定义按钮文案。
 * 目前用于「结束一个仍在生成的会话」。
 */

import { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { useSettings } from "@renderer/hooks/useSettings";

/**
 * 两按钮确认框。
 *
 * @param props.open 是否打开。
 * @param props.title 标题。
 * @param props.description 说明文案（可含风险提示）。
 * @param props.confirmLabel 确认按钮文案。
 * @param props.onOpenChange 开关变化。
 * @param props.onConfirm 确认回调（调用方负责关闭）。
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}): JSX.Element {
  const { t } = useSettings();
  /** 「取消」按钮：对话框打开后把焦点放在它上面。 */
  const cancelRef = useRef<HTMLButtonElement>(null);

  // 危险操作的确认框，焦点应落在「取消」一侧：回车=不做变更。
  // 不用 `onOpenAutoFocus` 是因为触发它的下拉菜单关闭时会把焦点抢回自己的触发器
  // （实测焦点最终停在 ⋯ 按钮上），因此等这一拍过去再聚焦。
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => cancelRef.current?.focus(), 80);
    return () => clearTimeout(timer);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-md"
        closeLabel={t("common.close")}
        // 默认焦点会落在右上角的关闭按钮上；对一个**危险操作**的确认框，
        // 应当先落在「取消」一侧 —— 回车=不做变更，误触的代价最小。
        onOpenAutoFocus={(event) => {
          // Radix 默认把焦点交给第一个可聚焦元素（这里是右上角的关闭按钮）。
          // 先拦掉默认行为，再在下一帧聚焦「取消」：挂载当帧按钮还没进文档流，
          // 直接 focus 会被随后的默认聚焦覆盖（实测）。
          event.preventDefault();
          requestAnimationFrame(() => cancelRef.current?.focus());
        }}
      >
        <DialogTitle className="flex items-start gap-2 pr-8 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
          {title}
        </DialogTitle>
        <DialogDescription className="mt-1 pl-6 text-[0.6875rem] leading-relaxed">
          {description}
        </DialogDescription>

        <div className="mt-4 flex items-center justify-end gap-2">
          <Button
            ref={cancelRef}
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button variant="destructive" size="sm" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
