/**
 * 新建工作区对话框（AGENTS.md §7.7、§7.10）。
 *
 * 侧边栏顶部的「新建工作区」入口：用户选一个目录（或手输路径），不存在则由主进程
 * 创建，然后在这个目录里**开一个新会话**（等价于 `pi --mode rpc` 以该目录为 cwd 启动）。
 *
 * 为什么不直接开会话：Pi 的会话归属于工作目录，而工作目录在子进程启动时确定
 * （§7.10），所以「换一个项目」必然是一次新的运行时启动 —— 这里把这一步明确讲出来。
 */

import { FolderOpen, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import { useSettings } from "@renderer/hooks/useSettings";
import { readableIpcError } from "@renderer/lib/pi-errors";

/** 创建结果：成功关闭对话框，失败就地显示原因。 */
export type CreateWorkspaceResult = { ok: true } | { ok: false; error: string };

/**
 * 新建工作区对话框。
 *
 * @param props.open 是否打开。
 * @param props.onOpenChange 开关变化。
 * @param props.busy 主进程正在切换 / 启动运行时（禁用提交）。
 * @param props.onCreate 创建并切换（由 `App` 实现：校验路径 → ensure → 新会话）。
 * @param props.initialPath 打开时预填的路径（取设置页的后端「工作目录」；
 *   留空则清空）。设置项不再参与启动自动开会话（§7.10.1），预填是它仍然可见的方式之一。
 */
export function NewWorkspaceDialog({
  open,
  onOpenChange,
  busy,
  onCreate,
  initialPath = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onCreate: (path: string) => Promise<CreateWorkspaceResult>;
  initialPath?: string;
}): JSX.Element {
  const { t } = useSettings();
  /** 用户输入 / 选择器返回的路径。 */
  const [path, setPath] = useState("");
  /** 就地显示的失败原因。 */
  const [error, setError] = useState<string | null>(null);
  /**
   * 创建请求在途。
   *
   * 用引用计数而不是布尔：关闭对话框会重置布尔，而旧请求仍在飞，
   * 它的 finally 会把新请求的「进行中」清掉（与 `useRuntimes.switchingRef` 同一个坑）。
   */
  const creatingRef = useRef(0);
  const [creating, setCreating] = useState(false);

  // 每次打开都重置为预填值（默认空）：上一次手输的路径不该悄悄沿用到下一次。
  // 注意不要重置 `creating` —— 在途请求仍要占用状态（见 creatingRef 的注释）。
  const wasOpenRef = useRef(false);
  useEffect(() => {
    // 只在「打开」的那一次重置：`initialPath` 会随 `config:changed` 变化（改主题也会广播），
    // 若把它放进依赖，用户正输入的路径会被悄悄清掉。
    if (open && !wasOpenRef.current) {
      setPath(initialPath);
      setError(null);
    }
    wasOpenRef.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 见上：只在 open 翻转时取一次
  }, [open]);

  /**
   * 打开系统目录选择器（含「新建文件夹」，§7.10 的逃生口：Wayland 下可能不可用）。
   */
  const pickDirectory = async (): Promise<void> => {
    setError(null);
    try {
      const picked = await window.workspaceApi.pick();
      if (picked) setPath(picked);
    } catch (cause) {
      // IPC 失败（没有显示服务等）不能静默：否则点了「选择文件夹…」什么都没发生。
      setError(readableIpcError(cause));
    }
  };

  /**
   * 提交创建。
   */
  const submit = async (): Promise<void> => {
    const value = path.trim();
    if (value === "" || creatingRef.current > 0 || busy) return;

    creatingRef.current += 1;
    setCreating(true);
    setError(null);
    try {
      const result = await onCreate(value);
      if (result.ok) onOpenChange(false);
      else setError(result.error);
    } catch (cause) {
      // IPC 本身失败（主进程没起来 / 通道异常）：给出可读原因，不让按钮「点了没反应」。
      setError(readableIpcError(cause));
    } finally {
      creatingRef.current -= 1;
      if (creatingRef.current === 0) setCreating(false);
    }
  };

  /** 提交按钮禁用；转圈只在「本次创建」在途时出现（`busy` 代表别的切换）。 */
  const disabled = creating || busy;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("common.close")} className="max-w-md" data-new-workspace="">
        <DialogTitle className="text-sm">{t("sidebar.newWorkspaceTitle")}</DialogTitle>
        <DialogDescription className="mt-1 text-2xs leading-relaxed">
          {t("sidebar.newWorkspaceDesc")}
        </DialogDescription>

        <div className="mt-3 space-y-2">
          <Input
            autoFocus
            value={path}
            onChange={(event) => {
              setPath(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void submit();
              }
            }}
            placeholder={t("sidebar.newWorkspacePlaceholder")}
            aria-label={t("sidebar.newWorkspaceTitle")}
            spellCheck={false}
            className="font-mono text-xs"
          />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void pickDirectory()}
              disabled={disabled}
            >
              <FolderOpen className="size-3.5" />
              {t("sidebar.newWorkspacePick")}
            </Button>
            <span className="text-2xs text-muted-foreground">
              {t("sidebar.newWorkspaceHint")}
            </span>
          </div>

          {error ? (
            <p className="break-all text-2xs leading-relaxed text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void submit()}
            disabled={disabled || path.trim() === ""}
          >
            {creating ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {t("sidebar.newWorkspaceCreate")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
