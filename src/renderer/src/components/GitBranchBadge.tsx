/**
 * 当前 workspace 的 Git 分支胶囊（AGENTS.md §7.1、§7.5）。
 *
 * 位置：输入框右上方（与左侧的工作指示同一行）。此前放在主区顶行中间不够显眼，
 * 移到用户视线落点（输入框）旁；无仓库 / 欢迎页时不渲染。
 */

import { GitBranch as GitBranchIcon, GitCommitHorizontal } from "lucide-react";
import { useSettings } from "@renderer/hooks/useSettings";
import type { GitBranchInfo } from "@shared/types";

/**
 * Git 分支胶囊。
 *
 * @param props.branch 分支信息；null 表示无仓库 / 探测失败（不渲染）。
 */
export function GitBranchBadge({ branch }: { branch: GitBranchInfo | null }): JSX.Element | null {
  const { t } = useSettings();
  if (!branch) return null;
  const title = branch.detached
    ? t("composer.detachedHead", { name: branch.name })
    : t("composer.gitBranch", { name: branch.name });

  return (
    <span
      role="img"
      aria-label={title}
      title={title}
      data-git-branch=""
      data-git-detached={branch.detached ? "" : undefined}
      className="flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-full bg-muted/60 px-2.5 text-2xs text-muted-foreground"
    >
      {branch.detached ? (
        <GitCommitHorizontal className="size-3 shrink-0 opacity-70" aria-hidden />
      ) : (
        <GitBranchIcon className="size-3 shrink-0 opacity-70" aria-hidden />
      )}
      <span className="min-w-0 truncate font-mono">{branch.name}</span>
    </span>
  );
}
