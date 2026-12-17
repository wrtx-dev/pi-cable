/**
 * 重命名当前会话的小弹窗（AGENTS.md §7.1、§7.7）。
 *
 * 为什么单独成组件：斜杠面板的「重命名会话」动作需要一个入口，
 * 而侧边栏的对话框是内嵌在 Sidebar 里的（只在会话条目上触发）。
 * 提到这里之后两处可以共用同一套文案与校验。
 */

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import { useSettings } from "@renderer/hooks/useSettings";

/**
 * 重命名对话框。
 *
 * @param props.open 是否打开。
 * @param props.initial 当前会话名（作为初值）。
 * @param props.onOpenChange 开关变化。
 * @param props.onSubmit 提交新名称。
 */
export function RenameSessionDialog({
  open,
  initial,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  initial: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string) => Promise<boolean>;
}): JSX.Element {
  const { t } = useSettings();
  const [draft, setDraft] = useState(initial);

  // 每次打开都用最新的会话名做初值，避免显示上一轮的旧值。
  useEffect(() => {
    if (open) setDraft(initial);
  }, [initial, open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("common.close")}>
        <DialogTitle>{t("sidebar.renameTitle")}</DialogTitle>
        <DialogDescription>{t("sidebar.renameDesc")}</DialogDescription>

        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            const name = draft.trim();
            if (name === "") return;
            // 只有成功才关闭：失败时保留输入，配合错误横幅让用户重试。
            void onSubmit(name).then((ok) => {
              if (ok) onOpenChange(false);
            });
          }}
        >
          <Input
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t("sidebar.renamePlaceholder")}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-md border border-border px-3 py-1.5 text-xs transition-colors hover:bg-accent"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={draft.trim() === ""}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              {t("common.save")}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
