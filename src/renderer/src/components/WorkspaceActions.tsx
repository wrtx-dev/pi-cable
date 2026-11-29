/**
 * 标题栏的 workspace 区域：目录名 chip + 三个快捷动作图标（AGENTS.md §7.8）。
 *
 * 为什么不再用下拉菜单：
 * - 三个动作都是「一眼就想点」的高频操作，藏进菜单后用户根本发现不了；
 * - 菜单里已经展示了完整路径，本身就不是菜单该干的事。
 * 现在 chip 只负责「我在哪个项目」，动作各自有图标 + tooltip。
 *
 * 安全约束不变：打开终端与文件夹的**路径由主进程解析**，渲染层不传任何路径，
 * 因此这个入口无法被用来执行任意程序（§10）。
 */

import { Check, Copy, FolderOpen, FolderTree, Terminal } from "lucide-react";
import { useState } from "react";
import { Tooltip } from "@renderer/components/ui/tooltip";
import { useSettings } from "@renderer/hooks/useSettings";
import { baseName, cn } from "@renderer/lib/utils";

/** 图标按钮的统一样式：与标题栏其他按钮同高、同悬停反馈。 */
const ACTION_CLASS = cn(
  "no-drag flex size-6 items-center justify-center rounded-md",
  "text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
);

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
 * workspace chip 与三个快捷动作。
 *
 * @param props.workspace workspace 绝对路径。
 * @param props.onOpenTerminal 打开终端（主进程解析路径与终端程序）。
 * @param props.onOpenFolder 在文件管理器中打开。
 */
export function WorkspaceActions({
  workspace,
  onOpenTerminal,
  onOpenFolder,
}: {
  workspace: string;
  onOpenTerminal: () => void;
  onOpenFolder: () => void;
}): JSX.Element {
  const { t } = useSettings();
  /** 复制成功的短暂反馈：图标变对勾、tooltip 换文案。 */
  const [copied, setCopied] = useState(false);

  /**
   * 把 workspace 路径写入剪贴板。
   *
   * 剪贴板被拒绝时没有可展示的失败语义（用户仍可手动选中路径），
   * 因此保持静默，只在不成功时不做反馈。
   */
  const copyPath = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(workspace);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 忽略：没有权限时用户会看到没有任何反馈，这比弹一个无法处理的错误更克制。
    }
  };

  return (
    <>
      {/* chip：只展示「我在哪个项目」，完整路径走 tooltip，不占标题栏宽度。 */}
      <Tooltip label={workspace} wrap className="min-w-0 shrink">
        <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
          <FolderTree className="size-3 shrink-0" />
          <span className="max-w-[10rem] truncate">{workspaceLabel(workspace)}</span>
        </span>
      </Tooltip>

      <span className="flex shrink-0 items-center gap-0.5">
        <Tooltip label={t("workspace.openTerminal")}>
          <button
            type="button"
            onClick={onOpenTerminal}
            className={ACTION_CLASS}
            aria-label={t("workspace.openTerminal")}
          >
            <Terminal className="size-3.5" />
          </button>
        </Tooltip>

        <Tooltip label={t("workspace.openFolder")}>
          <button
            type="button"
            onClick={onOpenFolder}
            className={ACTION_CLASS}
            aria-label={t("workspace.openFolder")}
          >
            <FolderOpen className="size-3.5" />
          </button>
        </Tooltip>

        <Tooltip label={copied ? t("workspace.copiedPath") : t("workspace.copyPath")}>
          <button
            type="button"
            onClick={() => void copyPath()}
            className={ACTION_CLASS}
            aria-label={t("workspace.copyPath")}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          </button>
        </Tooltip>
      </span>
    </>
  );
}
