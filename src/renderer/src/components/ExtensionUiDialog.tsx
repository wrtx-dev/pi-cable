/**
 * 扩展的告警对话框（AGENTS.md §7.11）。
 *
 * 只处理 `confirm`：它要用户对一件事明确表态（通常和危险操作有关），
 * 所以仍然用模态把界面挡住。
 *
 * 与常见模态的差别：**点击遮罩不关闭**。告警的语义是「必须给个答案」，
 * 误点空白处就消失会让用户以为自己回答过了 —— 只能点「取消」或「确认」，
 * 或者按 Esc（显式表达取消意图）。
 *
 * `select` / `input` / `editor` 不走这里，见 `ExtensionUiDrawer`。
 */

import { AlertTriangle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import type { ExtensionUiController } from "@renderer/hooks/useExtensionUi";
import { useSettings } from "@renderer/hooks/useSettings";
import { cn } from "@renderer/lib/utils";

/** 主按钮样式（确认）。 */
const PRIMARY_BUTTON = cn(
  "rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground",
  "transition-colors hover:bg-primary/90",
);

/** 次按钮样式（取消）。 */
const SECONDARY_BUTTON = cn(
  "rounded-md border border-border px-3 py-1.5 text-xs",
  "transition-colors hover:bg-accent",
);

/**
 * 告警对话框。
 *
 * @param props.controller `useExtensionUi()` 的返回值。
 */
export function ExtensionUiDialog({
  controller,
}: {
  controller: ExtensionUiController;
}): JSX.Element | null {
  const { t } = useSettings();
  const { alert, respondAlert, cancelAlert } = controller;

  if (!alert) return null;

  return (
    <Dialog
      open
      // 关闭请求只可能来自 Esc / 关闭按钮 / 取消，一律当作「取消」（false）。
      onOpenChange={(open) => (!open ? cancelAlert() : undefined)}
    >
      <DialogContent
        className="max-w-md"
        closeLabel={t("common.close")}
        // 点击遮罩或按 Esc 都不能直接消失：前者是误触，后者下面单独映射成取消。
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          cancelAlert();
        }}
      >
        <DialogTitle className="flex items-start gap-2 pr-8 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
          <span className="block whitespace-pre-wrap break-words">
            {alert.title || t("extUi.untitled")}
          </span>
        </DialogTitle>
        <DialogDescription className="mt-1 pl-6 text-2xs">
          {t("extUi.alertFromExtension")}
        </DialogDescription>

        {alert.message ? (
          <p className="selectable mt-3 max-h-60 overflow-y-auto whitespace-pre-wrap break-words pl-6 text-xs text-muted-foreground">
            {alert.message}
          </p>
        ) : null}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button type="button" onClick={cancelAlert} className={SECONDARY_BUTTON}>
            {t("common.cancel")}
          </button>
          <button type="button" onClick={() => respondAlert(true)} className={PRIMARY_BUTTON}>
            {t("extUi.confirm")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
