/**
 * 远程新建工作区（AGENTS.md §4.2、§7.10）。
 *
 * 本机的目录选择器只认本地文件系统，远端只能**手输路径**，因此这里刻意做成
 * 一个简单的输入框：预填该主机最近用过的 workspace（没有就是 `~`），
 * 提交后由主进程 `ssh mkdir -p` + `cd … && pwd -P` 落定真实路径。
 */

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Button } from "@renderer/components/ui/button";
import { Input } from "@renderer/components/ui/input";
import { useSettings } from "@renderer/hooks/useSettings";

/**
 * 远程工作区对话框。
 *
 * @param props.host 目标主机（显示在标题里，避免在多台机器间搞混）。
 * @param props.open 是否打开。
 * @param props.initialPath 预填路径（该主机上次使用的 workspace）。
 * @param props.onOpenChange 开关变化。
 * @param props.onSubmit 提交路径；返回错误文案表示失败，`null` 表示成功。
 */
export function RemoteWorkspaceDialog({
  host,
  open,
  initialPath,
  onOpenChange,
  onSubmit,
}: {
  host: string;
  open: boolean;
  initialPath: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (path: string) => Promise<string | null>;
}): JSX.Element {
  const { t } = useSettings();
  const [draft, setDraft] = useState(initialPath);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 每次打开都重置：上一次的路径与错误不应悄悄沿用（与压缩确认框同一规则）。
  useEffect(() => {
    if (!open) return;
    setDraft(initialPath);
    setError(null);
    setBusy(false);
  }, [initialPath, open]);

  /**
   * 提交：失败时保持对话框打开并就地显示原因，用户可以直接改一版再试。
   */
  const submit = async (): Promise<void> => {
    const path = draft.trim();
    if (path === "" || busy) return;
    setBusy(true);
    setError(null);
    try {
      const message = await onSubmit(path);
      if (message === null) {
        onOpenChange(false);
      } else {
        setError(message);
      }
    } catch (error: unknown) {
      // IPC handler 抛错会 reject：不接住的话对话框既不关闭也没有原因。
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogTitle>{t("remoteWorkspace.title", { host })}</DialogTitle>
        <DialogDescription>{t("remoteWorkspace.hint")}</DialogDescription>

        <form
          className="mt-3 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Input
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t("remoteWorkspace.placeholder")}
            spellCheck={false}
            className="font-mono text-xs"
          />
          <p className="text-2xs leading-relaxed text-muted-foreground">
            {t("remoteWorkspace.createHint")}
          </p>
          {error ? (
            <p className="text-2xs leading-relaxed text-destructive selectable">{error}</p>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={busy || draft.trim() === ""}>
              {busy ? t("remoteWorkspace.creating") : t("remoteWorkspace.create")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
