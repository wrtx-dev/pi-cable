/**
 * Workspace chip 与它的快捷菜单（AGENTS.md §7.8）。
 *
 * chip 显示 workspace 末段目录名，悬停给出完整路径；
 * 菜单提供「打开终端 / 打开文件夹 / 复制路径」。
 *
 * 注意：打开终端与文件夹的**路径由主进程解析**，这里不传任何路径参数，
 * 因此渲染层无法借这个入口执行任意程序（§10）。
 */

import { ChevronDown, Copy, FolderOpen, FolderTree, Terminal } from "lucide-react";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import { useSettings } from "@renderer/hooks/useSettings";
import { baseName, cn } from "@renderer/lib/utils";

/**
 * workspace 展示名：优先取末段目录名，根路径显示 `/`。
 *
 * @param path 绝对路径。
 * @returns 单段名称。
 */
function workspaceLabel(path: string): string {
  const name = baseName(path);
  return name === "" ? path : name;
}

/**
 * Workspace chip 与快捷菜单。
 *
 * @param props.workspace workspace 绝对路径。
 * @param props.onOpenTerminal 打开终端（主进程解析路径）。
 * @param props.onOpenFolder 打开文件夹。
 */
export function WorkspaceMenu({
  workspace,
  onOpenTerminal,
  onOpenFolder,
}: {
  workspace: string;
  onOpenTerminal: () => void;
  onOpenFolder: () => void;
}): JSX.Element {
  const { t } = useSettings();
  /** 复制成功的短暂反馈。 */
  const [copied, setCopied] = useState(false);
  /** 主进程返回的错误信息（例如找不到终端）。 */
  const [error, setError] = useState<string | null>(null);

  /**
   * 把 workspace 路径写入剪贴板。
   */
  const copyPath = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(workspace);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 剪贴板被拒绝时静默失败：用户仍可手动复制完整路径提示。
    }
  };

  /**
   * 执行一个由主进程完成的动作，并展示其错误。
   *
   * @param action 返回错误文本（成功为 null）的调用。
   */
  const runAction = async (action: () => Promise<string | null>): Promise<void> => {
    const message = await action();
    setError(message);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "no-drag flex min-w-0 shrink items-center gap-1 rounded-md px-1.5 py-0.5",
          "text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
          "data-[state=open]:bg-accent data-[state=open]:text-foreground",
        )}
        title={workspace}
      >
        <FolderTree className="size-3 shrink-0" />
        <span className="max-w-[10rem] truncate">{workspaceLabel(workspace)}</span>
        <ChevronDown className="size-3 shrink-0 opacity-60" />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" className="w-72">
        {/* 完整路径单独占一行：经常需要核对自己在哪个项目里。 */}
        <DropdownMenuLabel className="break-all font-mono text-[0.625rem] leading-relaxed">
          {workspace}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        <DropdownMenuItem onSelect={() => void runAction(() => window.systemApi.openTerminal())}>
          <Terminal className="size-3.5 shrink-0" />
          {t("workspace.openTerminal")}
        </DropdownMenuItem>

        <DropdownMenuItem onSelect={() => void runAction(() => window.systemApi.openFolder())}>
          <FolderOpen className="size-3.5 shrink-0" />
          {t("workspace.openFolder")}
        </DropdownMenuItem>

        <DropdownMenuItem onSelect={() => void copyPath()}>
          <Copy className="size-3.5 shrink-0" />
          {copied ? t("workspace.copiedPath") : t("workspace.copyPath")}
        </DropdownMenuItem>

        {/* 失败原因就地展示，不静默。 */}
        {error ? (
          <>
            <DropdownMenuSeparator />
            <div className="px-2 py-1.5 text-[0.6875rem] leading-relaxed text-destructive">
              {error}
            </div>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
