/**
 * 通用确认框（AGENTS.md §7.12）。
 *
 * 比 `window.confirm` 可控：沿用应用的对话框样式与主题，且支持自定义按钮文案。
 * 目前用于「结束一个仍在生成的会话」。
 */

import { AlertTriangle } from "lucide-react";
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" closeLabel={t("common.close")}>
        <DialogTitle className="flex items-start gap-2 pr-8 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
          {title}
        </DialogTitle>
        <DialogDescription className="mt-1 pl-6 text-[0.6875rem] leading-relaxed">
          {description}
        </DialogDescription>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-md border border-border px-3 py-1.5 text-xs transition-colors hover:bg-accent"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-md bg-destructive px-3 py-1.5 text-xs font-medium text-destructive-foreground transition-colors hover:bg-destructive/90"
          >
            {confirmLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
