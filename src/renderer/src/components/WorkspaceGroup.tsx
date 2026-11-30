/**
 * 一个 workspace 的折叠分组（AGENTS.md §7.7）。
 *
 * 组标题承载：目录名、会话数、折叠箭头、以及当前 workspace 的强调态。
 * 点击标题只切换折叠，不切换会话 —— 用户点标题多半是想收起这一组。
 */

import { ChevronRight, Folder } from "lucide-react";
import { SessionItem } from "@renderer/components/SessionItem";
import { useSettings } from "@renderer/hooks/useSettings";
import { UNKNOWN_WORKSPACE } from "@renderer/lib/session-groups";
import { cn } from "@renderer/lib/utils";
import type { WorkspaceGroup as WorkspaceGroupModel } from "@renderer/lib/session-groups";

/**
 * Workspace 分组。
 *
 * @param props.group 分组数据。
 * @param props.open 是否展开。
 * @param props.currentSessionFile 当前会话文件路径，用于组内高亮。
 * @param props.onToggle 切换折叠。
 * @param props.onSelectSession 选中会话。
 * @param props.onRenameCurrent 重命名当前会话（只有当前会话可改名）。
 * @param props.onCopyPath 复制会话文件路径。
 */
export function WorkspaceGroup({
  group,
  open,
  currentSessionFile,
  onToggle,
  onSelectSession,
  onRenameCurrent,
  onCopyPath,
  running,
  onCloseRuntime,
}: {
  group: WorkspaceGroupModel;
  open: boolean;
  currentSessionFile: string | undefined;
  onToggle: () => void;
  onSelectSession: (path: string) => void;
  onRenameCurrent: () => void;
  onCopyPath: (path: string) => void;
  /** 正在运行的会话文件集合。 */
  running: Set<string>;
  /** 结束某个会话的运行。 */
  onCloseRuntime: (path: string) => void;
}): JSX.Element {
  const { t } = useSettings();
  return (
    <div
      className={cn(
        "rounded-md",
        // 组之间一条极细分隔线：列表再长也能一眼看出「换项目了」。
        "border-t border-border/60 first:border-t-0 pt-1 first:pt-0",
        group.isCurrent && "bg-accent/30",
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        title={group.fullPath || undefined}
        aria-expanded={open}
        className="group flex w-full items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-accent/50"
      >
        <ChevronRight
          className={cn(
            "size-3 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
        />
        <Folder className="size-3 shrink-0 text-muted-foreground" />

        {/* 当前 workspace 用更实的字重强调，但不改色，保持克制。 */}
        <span
          className={cn(
            "t-label min-w-0 flex-1 truncate text-xs tracking-wide",
            group.isCurrent ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {group.label === UNKNOWN_WORKSPACE ? t("sidebar.unknownWorkspace") : group.label}
        </span>

        <span className="shrink-0 rounded border border-border/70 px-1 font-mono text-2xs text-muted-foreground">
          {group.sessions.length}
        </span>
      </button>

      {open ? (
        <div className="pb-1">
          {group.sessions.map((session) => (
            <SessionItem
              key={session.path}
              session={session}
              active={session.path === currentSessionFile}
              onSelect={() => onSelectSession(session.path)}
              // 只有当前会话能被 Pi 重命名（set_session_name 作用于已加载会话）。
              onRename={session.path === currentSessionFile ? onRenameCurrent : undefined}
              onCopyPath={() => onCopyPath(session.path)}
              running={running.has(session.path.slice(session.path.lastIndexOf("/") + 1))}
              onCloseRuntime={() => onCloseRuntime(session.path)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
